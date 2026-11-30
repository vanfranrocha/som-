create table public.financial_history_closings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  scope public.finance_scope not null default 'personal' check(scope='personal'),
  owner_id uuid not null,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision bigint not null default 1 check(revision>0),
  legacy_ref text not null check(length(legacy_ref) between 1 and 512),
  month public.finance_month not null,
  source text not null check(length(source) between 1 and 1000),
  reported_balance bigint not null check(reported_balance between -9007199254740991 and 9007199254740991),
  foreign key(household_id,owner_id) references public.household_members(household_id,user_id),
  foreign key(household_id,created_by) references public.household_members(household_id,user_id),
  foreign key(household_id,updated_by) references public.household_members(household_id,user_id),
  unique(household_id,owner_id,legacy_ref)
);

alter table public.financial_history_closings enable row level security;
revoke all on public.financial_history_closings from public,anon,authenticated;
grant select on public.financial_history_closings to authenticated;
grant insert(household_id,legacy_ref,month,source,reported_balance) on public.financial_history_closings to authenticated;
create trigger stamp_financial_history_closings before insert on public.financial_history_closings
for each row execute function private.finance_stamp();
create policy financial_history_closings_select on public.financial_history_closings for select to authenticated
using(private.finance_access(household_id,scope,owner_id));
create policy financial_history_closings_insert on public.financial_history_closings for insert to authenticated
with check(private.finance_access(household_id,scope,owner_id));

create function public.import_financial_history(p_household uuid,p_batch jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  report jsonb;
  affected integer;
  closing_count integer;
begin
  report:=public.import_financial_backup(p_household,p_batch);
  closing_count:=jsonb_array_length(coalesce(p_batch->'closings','[]'::jsonb));
  insert into public.financial_history_closings(household_id,legacy_ref,month,source,reported_balance)
  select p_household,c.legacy_ref,c.month,c.source,c.reported_balance
  from jsonb_to_recordset(coalesce(p_batch->'closings','[]'::jsonb))
    as c(legacy_ref text,month public.finance_month,source text,reported_balance bigint)
  on conflict (household_id,owner_id,legacy_ref) do nothing;
  get diagnostics affected=row_count;
  return report || jsonb_build_object('closings_imported',affected,'closings_skipped',closing_count-affected);
end
$$;
revoke all on function public.import_financial_history(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.import_financial_history(uuid,jsonb) to authenticated;
