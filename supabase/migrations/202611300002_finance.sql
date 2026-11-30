create type public.finance_scope as enum ('personal','shared');
create type public.finance_kind as enum ('Despesa','Receita','Transferência');
create type public.finance_status as enum ('Pendente','Pago','Recebido','Sem registro');
create type public.finance_split as enum ('half','fixed','full','custom');
create type public.finance_category as enum ('Moradia','Serviços da casa','Transporte','Saúde','Esporte','Cartão','Alimentação','Mercado','Lazer','Educação','Renda','Reservas e transferências','Outros');
create domain public.finance_month as date
  check (extract(day from value)=1 and value between date '1900-01-01' and date '2199-12-01');

create function private.finance_access(h uuid,s public.finance_scope,o uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select private.member(h) and (s='shared' or o=auth.uid())
$$;
revoke all on function private.finance_access(uuid,public.finance_scope,uuid) from public,anon,authenticated;
grant execute on function private.finance_access(uuid,public.finance_scope,uuid) to authenticated;

create function private.finance_stamp() returns trigger
language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
  if tg_op='INSERT' then
    new.created_by:=u;
    new.created_at:=clock_timestamp();
    new.revision:=1;
  else
    if new.id is distinct from old.id or new.household_id is distinct from old.household_id
      or new.legacy_ref is distinct from old.legacy_ref then
      raise exception 'Identidade financeira imutável.' using errcode='42501';
    end if;
    if new.scope is distinct from old.scope then
      -- Shared financial editing does not authorize making another creator's record private.
      if old.scope='shared' and old.created_by<>u then
        raise exception 'Somente quem criou o registro compartilhado pode torná-lo individual.' using errcode='42501';
      end if;
    elsif new.owner_id is distinct from old.owner_id then
      raise exception 'O proprietário não pode ser transferido.' using errcode='42501';
    end if;
    new.created_by:=old.created_by;
    new.created_at:=old.created_at;
    new.revision:=old.revision+1;
  end if;
  new.owner_id:=case when new.scope='personal' then u else null end;
  new.updated_by:=u;
  new.updated_at:=clock_timestamp();
  return new;
end
$$;
revoke all on function private.finance_stamp() from public,anon,authenticated;

create table public.financial_rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  scope public.finance_scope not null default 'personal',
  owner_id uuid,
  owner_key uuid generated always as (coalesce(owner_id,'00000000-0000-0000-0000-000000000000'::uuid)) stored,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check(revision>0),
  legacy_ref text check(length(legacy_ref) between 1 and 512),
  check ((scope='personal')=(owner_id is not null)),
  unique(household_id,scope,owner_key,legacy_ref),
  foreign key(household_id,owner_id) references public.household_members(household_id,user_id),
  foreign key(household_id,created_by) references public.household_members(household_id,user_id),
  foreign key(household_id,updated_by) references public.household_members(household_id,user_id),
  name text not null check(length(trim(name)) between 1 and 150),
  kind public.finance_kind not null,
  category public.finance_category not null,
  amount bigint not null check(amount between 0 and 9007199254740991),
  split_mode public.finance_split,
  split_cents bigint,
  day smallint check(day between 1 and 31),
  starts_on public.finance_month not null,
  ends_on public.finance_month,
  active boolean not null default true,
  note text not null default '' check(length(note)<=5000),
  responsible_id uuid not null,
  split_participant_id uuid,
  check(ends_on is null or ends_on>=starts_on),
  check(kind='Despesa' or split_mode is null),
  check((split_mode is not distinct from 'fixed' and split_cents is not null and split_cents between 0 and amount)
     or (split_mode is distinct from 'fixed' and split_cents is null)),
  check(split_mode is not null or split_participant_id is null),
  check(split_participant_id is null or split_participant_id<>responsible_id),
  foreign key(household_id,responsible_id) references public.household_members(household_id,user_id),
  foreign key(household_id,split_participant_id) references public.household_members(household_id,user_id),
  unique(household_id,scope,owner_key,id)
);
alter table public.financial_rules enable row level security;
revoke all on public.financial_rules from public,anon,authenticated;
grant select,delete on public.financial_rules to authenticated;
grant insert(household_id,scope,legacy_ref,name,kind,category,amount,split_mode,split_cents,day,starts_on,ends_on,active,note,responsible_id,split_participant_id) on public.financial_rules to authenticated;
grant update(scope,name,kind,category,amount,split_mode,split_cents,day,starts_on,ends_on,active,note,responsible_id,split_participant_id) on public.financial_rules to authenticated;
create trigger stamp_financial_rules before insert or update on public.financial_rules
for each row execute function private.finance_stamp();
create policy financial_rules_select on public.financial_rules for select to authenticated using(private.finance_access(household_id,scope,owner_id));
create policy financial_rules_insert on public.financial_rules for insert to authenticated with check(private.finance_access(household_id,scope,owner_id));
create policy financial_rules_update on public.financial_rules for update to authenticated using(private.finance_access(household_id,scope,owner_id)) with check(private.finance_access(household_id,scope,owner_id));
create policy financial_rules_delete on public.financial_rules for delete to authenticated using(private.finance_access(household_id,scope,owner_id));
create index financial_rules_tenant on public.financial_rules(household_id,scope,owner_key,id);

create table public.financial_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  scope public.finance_scope not null default 'personal',
  owner_id uuid,
  owner_key uuid generated always as (coalesce(owner_id,'00000000-0000-0000-0000-000000000000'::uuid)) stored,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check(revision>0),
  legacy_ref text check(length(legacy_ref) between 1 and 512),
  check ((scope='personal')=(owner_id is not null)),
  unique(household_id,scope,owner_key,legacy_ref),
  foreign key(household_id,owner_id) references public.household_members(household_id,user_id),
  foreign key(household_id,created_by) references public.household_members(household_id,user_id),
  foreign key(household_id,updated_by) references public.household_members(household_id,user_id),
  name text not null check(length(trim(name)) between 1 and 150),
  kind public.finance_kind not null,
  category public.finance_category not null,
  amount bigint not null check(amount between -9007199254740991 and 9007199254740991),
  split_mode public.finance_split,
  split_cents bigint,
  month public.finance_month not null,
  due date,
  paid_on date,
  status public.finance_status not null default 'Pendente',
  review boolean not null default false,
  source text check(length(source)<=1000),
  note text not null default '' check(length(note)<=5000),
  installments integer check(installments>=0),
  paid_installments integer check(paid_installments>=0),
  responsible_id uuid not null,
  payer_id uuid,
  split_participant_id uuid,
  rule_id uuid,
  check(split_mode is null or (kind='Despesa' and amount>=0 and split_mode<>'custom')),
  check((split_mode is not distinct from 'fixed' and split_cents is not null and split_cents between 0 and amount)
     or (split_mode is distinct from 'fixed' and split_cents is null)),
  check(split_mode is not null or split_participant_id is null),
  check(split_participant_id is null or split_participant_id<>responsible_id),
  foreign key(household_id,responsible_id) references public.household_members(household_id,user_id),
  foreign key(household_id,payer_id) references public.household_members(household_id,user_id),
  foreign key(household_id,split_participant_id) references public.household_members(household_id,user_id),
  foreign key(household_id,scope,owner_key,rule_id) references public.financial_rules(household_id,scope,owner_key,id) on delete restrict,
  unique(rule_id,month)
);
alter table public.financial_entries enable row level security;
revoke all on public.financial_entries from public,anon,authenticated;
grant select,delete on public.financial_entries to authenticated;
grant insert(household_id,scope,legacy_ref,name,kind,category,amount,split_mode,split_cents,month,due,paid_on,status,review,source,note,installments,paid_installments,responsible_id,payer_id,split_participant_id,rule_id) on public.financial_entries to authenticated;
grant update(scope,name,kind,category,amount,split_mode,split_cents,month,due,paid_on,status,review,source,note,installments,paid_installments,responsible_id,payer_id,split_participant_id,rule_id) on public.financial_entries to authenticated;
create trigger stamp_financial_entries before insert or update on public.financial_entries
for each row execute function private.finance_stamp();
create policy financial_entries_select on public.financial_entries for select to authenticated using(private.finance_access(household_id,scope,owner_id));
create policy financial_entries_insert on public.financial_entries for insert to authenticated with check(private.finance_access(household_id,scope,owner_id));
create policy financial_entries_update on public.financial_entries for update to authenticated using(private.finance_access(household_id,scope,owner_id)) with check(private.finance_access(household_id,scope,owner_id));
create policy financial_entries_delete on public.financial_entries for delete to authenticated using(private.finance_access(household_id,scope,owner_id));
create index financial_entries_tenant on public.financial_entries(household_id,scope,owner_key,id);

create table public.financial_investments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  scope public.finance_scope not null default 'personal',
  owner_id uuid,
  owner_key uuid generated always as (coalesce(owner_id,'00000000-0000-0000-0000-000000000000'::uuid)) stored,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check(revision>0),
  legacy_ref text check(length(legacy_ref) between 1 and 512),
  check ((scope='personal')=(owner_id is not null)),
  unique(household_id,scope,owner_key,legacy_ref),
  foreign key(household_id,owner_id) references public.household_members(household_id,user_id),
  foreign key(household_id,created_by) references public.household_members(household_id,user_id),
  foreign key(household_id,updated_by) references public.household_members(household_id,user_id),
  cdi numeric(5,2) not null check(cdi between 0 and 100),
  emergency bigint not null check(emergency between 0 and 9007199254740991),
  house bigint not null check(house between 0 and 9007199254740991),
  unique(household_id,scope,owner_key)
);
alter table public.financial_investments enable row level security;
revoke all on public.financial_investments from public,anon,authenticated;
grant select,delete on public.financial_investments to authenticated;
grant insert(household_id,scope,legacy_ref,cdi,emergency,house) on public.financial_investments to authenticated;
grant update(scope,cdi,emergency,house) on public.financial_investments to authenticated;
create trigger stamp_financial_investments before insert or update on public.financial_investments
for each row execute function private.finance_stamp();
create policy financial_investments_select on public.financial_investments for select to authenticated using(private.finance_access(household_id,scope,owner_id));
create policy financial_investments_insert on public.financial_investments for insert to authenticated with check(private.finance_access(household_id,scope,owner_id));
create policy financial_investments_update on public.financial_investments for update to authenticated using(private.finance_access(household_id,scope,owner_id)) with check(private.finance_access(household_id,scope,owner_id));
create policy financial_investments_delete on public.financial_investments for delete to authenticated using(private.finance_access(household_id,scope,owner_id));
create index financial_investments_tenant on public.financial_investments(household_id,scope,owner_key,id);

create table public.financial_history_issues (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  scope public.finance_scope not null default 'personal',
  owner_id uuid,
  owner_key uuid generated always as (coalesce(owner_id,'00000000-0000-0000-0000-000000000000'::uuid)) stored,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check(revision>0),
  legacy_ref text check(length(legacy_ref) between 1 and 512),
  check ((scope='personal')=(owner_id is not null)),
  unique(household_id,scope,owner_key,legacy_ref),
  foreign key(household_id,owner_id) references public.household_members(household_id,user_id),
  foreign key(household_id,created_by) references public.household_members(household_id,user_id),
  foreign key(household_id,updated_by) references public.household_members(household_id,user_id),
  year integer not null check(year between 1900 and 2199),
  month_number integer not null check(month_number between 1 and 12),
  source text not null check(length(source) between 1 and 1000),
  reason text not null check(length(reason) between 1 and 1000),
  unique(household_id,scope,owner_key,year,month_number,source,reason)
);
alter table public.financial_history_issues enable row level security;
revoke all on public.financial_history_issues from public,anon,authenticated;
grant select,delete on public.financial_history_issues to authenticated;
grant insert(household_id,scope,legacy_ref,year,month_number,source,reason) on public.financial_history_issues to authenticated;
grant update(scope,year,month_number,source,reason) on public.financial_history_issues to authenticated;
create trigger stamp_financial_history_issues before insert or update on public.financial_history_issues
for each row execute function private.finance_stamp();
create policy financial_history_issues_select on public.financial_history_issues for select to authenticated using(private.finance_access(household_id,scope,owner_id));
create policy financial_history_issues_insert on public.financial_history_issues for insert to authenticated with check(private.finance_access(household_id,scope,owner_id));
create policy financial_history_issues_update on public.financial_history_issues for update to authenticated using(private.finance_access(household_id,scope,owner_id)) with check(private.finance_access(household_id,scope,owner_id));
create policy financial_history_issues_delete on public.financial_history_issues for delete to authenticated using(private.finance_access(household_id,scope,owner_id));
create index financial_history_issues_tenant on public.financial_history_issues(household_id,scope,owner_key,id);


create index entries_month on public.financial_entries(household_id,month,id);
create index entries_due on public.financial_entries(household_id,due) where due is not null;
create index rules_vigency on public.financial_rules(household_id,starts_on,ends_on) where active;
create unique index rules_name_per_scope on public.financial_rules(household_id,scope,owner_key,kind,lower(trim(name)));
