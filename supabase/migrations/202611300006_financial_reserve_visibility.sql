alter table public.financial_investments
  add column emergency_name text check(length(trim(emergency_name)) between 1 and 80),
  add column house_name text check(length(trim(house_name)) between 1 and 80),
  add column emergency_cdi numeric(5,2) check(emergency_cdi between 0 and 100),
  add column house_cdi numeric(5,2) check(house_cdi between 0 and 100);

grant insert(emergency_name,house_name,emergency_cdi,house_cdi),
      update(emergency_name,house_name,emergency_cdi,house_cdi)
on public.financial_investments to authenticated;

create function public.save_financial_reserve(
  p_household uuid, p_key text, p_source uuid, p_revision bigint,
  p_scope public.finance_scope, p_name text, p_amount bigint, p_cdi numeric
) returns void
language plpgsql security invoker set search_path='' as $$
declare
  origin public.financial_investments;
  target public.financial_investments;
begin
  if not private.member(p_household) then
    raise exception 'Família indisponível.' using errcode='42501';
  end if;
  if p_key is null or p_key not in ('emergency','house') or p_scope is null or p_name is null
     or length(trim(p_name)) not between 1 and 80 or p_amount is null or p_cdi is null then
    raise exception 'Confira os dados da reserva.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_household::text,60906));
  if p_source is not null then
    select * into origin from public.financial_investments
    where household_id=p_household and id=p_source for update;
    if not found or origin.revision is distinct from p_revision then
      raise exception 'A reserva mudou. Abra a versão atualizada.' using errcode='40001';
    end if;
    if origin.scope='shared' and p_scope='personal' and origin.created_by<>auth.uid() then
      raise exception 'Somente quem criou a carteira compartilhada pode tornar esta reserva individual.' using errcode='42501';
    end if;
  end if;

  if origin.id is not null and (origin.scope=p_scope) then
    target:=origin;
  else
    insert into public.financial_investments(household_id,scope,cdi,emergency,house)
    values(p_household,p_scope,p_cdi,0,0) on conflict(household_id,scope,owner_key) do nothing;
    select * into strict target from public.financial_investments
    where household_id=p_household and scope=p_scope and (scope='shared' or owner_id=auth.uid()) for update;
    if (p_key='emergency' and (target.emergency<>0 or target.emergency_name is not null))
       or (p_key='house' and (target.house<>0 or target.house_name is not null)) then
      raise exception 'Já existe uma reserva desse tipo com a visibilidade escolhida.' using errcode='23505';
    end if;
  end if;

  if p_key='emergency' then
    update public.financial_investments set emergency=p_amount,emergency_name=trim(p_name),emergency_cdi=p_cdi where id=target.id;
    if origin.id<>target.id then
      update public.financial_investments set emergency=0,emergency_name=null,emergency_cdi=null where id=origin.id;
    end if;
  else
    update public.financial_investments set house=p_amount,house_name=trim(p_name),house_cdi=p_cdi where id=target.id;
    if origin.id<>target.id then
      update public.financial_investments set house=0,house_name=null,house_cdi=null where id=origin.id;
    end if;
  end if;
end
$$;

revoke all on function public.save_financial_reserve(uuid,text,uuid,bigint,public.finance_scope,text,bigint,numeric) from public,anon,authenticated;
grant execute on function public.save_financial_reserve(uuid,text,uuid,bigint,public.finance_scope,text,bigint,numeric) to authenticated;

create or replace function public.import_financial_backup(p_household uuid,p_batch jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare item jsonb; r public.financial_rules; e public.financial_entries; i public.financial_investments; h public.financial_history_issues;
  resolved uuid; affected integer; imported integer:=0; skipped integer:=0; rejected integer:=0;
begin
  if not private.member(p_household) then raise exception 'Família indisponível.' using errcode='42501'; end if;
  if octet_length(p_batch::text)>12000000 then raise exception 'O backup excede o tamanho permitido.'; end if;
  for item in select value from jsonb_array_elements(coalesce(p_batch->'rules','[]'::jsonb)) loop
    r:=jsonb_populate_record(null::public.financial_rules,item);
    if r.legacy_ref is null then raise exception 'Identificador legado obrigatório.'; end if;
    insert into public.financial_rules(household_id,scope,legacy_ref,name,kind,category,amount,split_mode,split_cents,day,starts_on,ends_on,active,note,responsible_id,split_participant_id)
      values (p_household,r.scope,r.legacy_ref,r.name,r.kind,r.category,r.amount,r.split_mode,r.split_cents,r.day,r.starts_on,r.ends_on,r.active,r.note,r.responsible_id,r.split_participant_id) on conflict do nothing;

    get diagnostics affected=row_count;
    imported:=imported+affected; skipped:=skipped+1-affected;
  end loop;
  for item in select value from jsonb_array_elements(coalesce(p_batch->'entries','[]'::jsonb)) loop
    e:=jsonb_populate_record(null::public.financial_entries,item);
    if e.legacy_ref is null then raise exception 'Identificador legado obrigatório.'; end if;
    resolved:=e.rule_id;
    if nullif(item->>'rule_legacy_ref','') is not null then
      select rr.id into resolved from public.financial_rules rr
      where rr.household_id=p_household and rr.scope=e.scope
        and (rr.scope='shared' or rr.owner_id=auth.uid())
        and rr.legacy_ref=item->>'rule_legacy_ref';
      if resolved is null then rejected:=rejected+1; continue; end if;
    end if;
    insert into public.financial_entries(household_id,scope,legacy_ref,name,kind,category,amount,split_mode,split_cents,month,due,paid_on,status,review,source,note,installments,paid_installments,responsible_id,payer_id,split_participant_id,rule_id)
      values (p_household,e.scope,e.legacy_ref,e.name,e.kind,e.category,e.amount,e.split_mode,e.split_cents,e.month,e.due,e.paid_on,e.status,e.review,e.source,e.note,e.installments,e.paid_installments,e.responsible_id,e.payer_id,e.split_participant_id,resolved) on conflict do nothing;

    get diagnostics affected=row_count;
    imported:=imported+affected; skipped:=skipped+1-affected;
  end loop;
  for item in select value from jsonb_array_elements(coalesce(p_batch->'investments','[]'::jsonb)) loop
    i:=jsonb_populate_record(null::public.financial_investments,item);
    insert into public.financial_investments(household_id,scope,legacy_ref,cdi,emergency,house,emergency_name,house_name,emergency_cdi,house_cdi)
      values (p_household,i.scope,i.legacy_ref,i.cdi,i.emergency,i.house,i.emergency_name,i.house_name,i.emergency_cdi,i.house_cdi) on conflict do nothing;

    get diagnostics affected=row_count;
    imported:=imported+affected; skipped:=skipped+1-affected;
  end loop;
  for item in select value from jsonb_array_elements(coalesce(p_batch->'issues','[]'::jsonb)) loop
    h:=jsonb_populate_record(null::public.financial_history_issues,item);
    insert into public.financial_history_issues(household_id,scope,legacy_ref,year,month_number,source,reason)
      values (p_household,'personal',h.legacy_ref,h.year,h.month_number,h.source,h.reason) on conflict do nothing;

    get diagnostics affected=row_count;
    imported:=imported+affected; skipped:=skipped+1-affected;
  end loop;
  return jsonb_build_object('imported',imported,'skipped',skipped,'rejected',rejected);
end
$$;
