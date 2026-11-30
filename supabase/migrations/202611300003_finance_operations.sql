create function public.post_financial_occurrences(p_household uuid,p_month public.finance_month,p_rule_ids uuid[])
returns integer language plpgsql security invoker set search_path='' as $$
declare rule public.financial_rules%rowtype; count_inserted integer:=0; affected integer;
begin
  if not private.member(p_household) then raise exception 'Família indisponível.' using errcode='42501'; end if;
  for rule in select * from public.financial_rules r
    where r.household_id=p_household and r.id=any(p_rule_ids) and r.active
      and r.amount>0 and r.split_mode is distinct from 'custom'
      and r.starts_on<=p_month and (r.ends_on is null or r.ends_on>=p_month)
    order by r.id
  loop
    if exists(select 1 from public.financial_entries e where e.household_id=p_household
      and e.scope=rule.scope and e.owner_key=rule.owner_key and e.month=p_month and not e.review
      and (e.rule_id=rule.id or (e.kind=rule.kind and lower(trim(e.name))=lower(trim(rule.name))))) then continue; end if;
    insert into public.financial_entries(household_id,scope,name,kind,category,amount,split_mode,split_cents,month,due,status,responsible_id,split_participant_id,rule_id,note)
      values (p_household,rule.scope,rule.name,rule.kind,rule.category,rule.amount,rule.split_mode,rule.split_cents,p_month,
        case when rule.day is not null then least(p_month+rule.day-1,(p_month+interval '1 month - 1 day')::date) end,
        'Pendente',rule.responsible_id,rule.split_participant_id,rule.id,'Gerado pela agenda de recorrências.')
      on conflict(rule_id,month) do nothing;
    get diagnostics affected=row_count;
    count_inserted:=count_inserted+affected;
  end loop;
  return count_inserted;
end
$$;

create function public.import_financial_backup(p_household uuid,p_batch jsonb) returns jsonb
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
    insert into public.financial_investments(household_id,scope,legacy_ref,cdi,emergency,house)
      values (p_household,i.scope,i.legacy_ref,i.cdi,i.emergency,i.house) on conflict do nothing;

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
revoke all on function public.import_financial_backup(uuid,jsonb),public.post_financial_occurrences(uuid,public.finance_month,uuid[])
  from public,anon,authenticated;
grant execute on function public.import_financial_backup(uuid,jsonb),public.post_financial_occurrences(uuid,public.finance_month,uuid[]) to authenticated;
