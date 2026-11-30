create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 100),
  created_at timestamptz not null default now()
);
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(trim(name)) between 1 and 100),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create table public.household_members (
  household_id uuid references public.households(id) on delete cascade,
  user_id uuid references public.profiles(id),
  role text not null check(role in ('owner','member')),
  created_at timestamptz not null default now(),
  primary key(household_id,user_id)
);
create unique index one_household_owner on public.household_members(household_id) where role='owner';
create index household_members_by_user on public.household_members(user_id,household_id);
create table public.household_invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  email text not null check(length(email) between 3 and 320),
  token_hash bytea not null unique,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_by uuid references public.profiles(id),
  accepted_at timestamptz,
  revoked_at timestamptz,
  check ((accepted_by is null) = (accepted_at is null))
);
create index invitations_for_household on public.household_invitations(household_id,created_at desc);

-- Run as migration owner. These helpers bypass recursive membership policies only.
create function private.member(h uuid, u uuid default auth.uid()) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists (
    select 1 from public.household_members m where m.household_id=h and m.user_id=u
  ) and (u=auth.uid() or exists (
    select 1 from public.household_members m where m.household_id=h and m.user_id=auth.uid()
  ))
$$;
create function private.owner(h uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.household_members m where m.household_id=h and m.user_id=auth.uid() and m.role='owner')
$$;
create function private.peer(u uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select u=auth.uid() or exists (
    select 1 from public.household_members a join public.household_members b using(household_id)
     where a.user_id=auth.uid() and b.user_id=u
  )
$$;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.member(uuid,uuid),private.owner(uuid),private.peer(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invitations enable row level security;
revoke all on public.profiles,public.households,public.household_members,public.household_invitations from public, anon, authenticated;
grant select on public.profiles,public.households,public.household_members to authenticated;
grant update(display_name) on public.profiles to authenticated;
grant select(id,household_id,email,created_at,expires_at,accepted_at,revoked_at) on public.household_invitations to authenticated;
create policy profile_read on public.profiles for select to authenticated using(private.peer(id));
create policy profile_edit on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy household_read on public.households for select to authenticated using(private.member(id));
create policy members_read on public.household_members for select to authenticated using(private.member(household_id));
create policy invitations_read on public.household_invitations for select to authenticated using(private.owner(household_id));

create function private.ensure_profile() returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null)
    then raise exception 'Confirme seu e-mail.' using errcode='42501'; end if;
  insert into public.profiles(id,display_name)
  select u, coalesce(nullif(left(trim(raw_user_meta_data->>'display_name'),100),''),'Pessoa da família') from auth.users where id=u
  on conflict(id) do nothing;
  return u;
end
$$;
revoke all on function private.ensure_profile() from public,anon,authenticated;

create function public.ensure_profile() returns uuid
language sql security definer set search_path='' as $$select private.ensure_profile()$$;

create function public.create_household(p_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.ensure_profile(); h uuid;
begin
  insert into public.households(name,created_by) values(trim(p_name),u) returning id into h;
  insert into public.household_members values(h,u,'owner',now());
  return h;
end
$$;

create function public.create_household_invitation(p_household uuid,p_email text) returns uuid
language plpgsql security definer set search_path='' as $$
declare token uuid:=gen_random_uuid(); target text:=lower(trim(p_email));
begin
  if not private.owner(p_household) then raise exception 'Somente a pessoa responsável pode convidar.' using errcode='42501'; end if;
  if target is null or target !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(target)>320 then raise exception 'E-mail inválido.'; end if;
  perform 1 from public.households where id=p_household for no key update;
  if exists(select 1 from public.household_members m join auth.users u on u.id=m.user_id where m.household_id=p_household and lower(u.email)=target)
    then raise exception 'Esta pessoa já participa da família.'; end if;
  update public.household_invitations set revoked_at=now()
    where household_id=p_household and email=target and accepted_at is null and revoked_at is null;
  insert into public.household_invitations(household_id,email,token_hash,created_by,expires_at)
    values(p_household,target,sha256(convert_to(token::text,'UTF8')),auth.uid(),now()+interval '2 days');
  return token;
end
$$;

create function public.accept_household_invitation(p_token uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=private.ensure_profile(); mail text; invite public.household_invitations%rowtype;
begin
  select lower(email) into mail from auth.users where id=u and email_confirmed_at is not null;
  select * into invite from public.household_invitations where token_hash=sha256(convert_to(p_token::text,'UTF8')) for update;
  if not found or mail is null or invite.email<>mail or invite.revoked_at is not null
    or invite.accepted_at is not null or invite.expires_at<=clock_timestamp()
    then raise exception 'Convite inválido, expirado ou destinado a outro e-mail.' using errcode='42501'; end if;
  insert into public.household_members(household_id,user_id,role) values(invite.household_id,u,'member') on conflict do nothing;
  update public.household_invitations set accepted_at=now(),accepted_by=u where id=invite.id;
  return invite.household_id;
end
$$;

create function public.revoke_household_invitation(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.household_invitations set revoked_at=now()
  where id=p_id and accepted_at is null and revoked_at is null and private.owner(household_id);
  return found;
end
$$;
revoke all on function public.ensure_profile(),public.create_household(text),
  public.create_household_invitation(uuid,text),public.accept_household_invitation(uuid),public.revoke_household_invitation(uuid)
  from public,anon,authenticated;
grant execute on function public.ensure_profile(),public.create_household(text),
  public.create_household_invitation(uuid,text),public.accept_household_invitation(uuid),public.revoke_household_invitation(uuid)
  to authenticated;
