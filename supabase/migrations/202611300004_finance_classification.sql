alter type public.finance_category add value if not exists 'Sem categoria';

create function public.classify_financial_entries(
  p_household uuid, p_entries jsonb, p_category public.finance_category, p_clear_review boolean
) returns integer
language plpgsql security invoker set search_path='' as $$
declare
  affected integer;
begin
  if not private.member(p_household) then
    raise exception 'Família indisponível.' using errcode='42501';
  end if;
  if p_category is null and not coalesce(p_clear_review,false) then return 0; end if;

  with requested as (
    select id, min(revision) as revision
    from jsonb_to_recordset(p_entries) as selected(id uuid, revision bigint)
    group by id
  )
  update public.financial_entries e
    set category=coalesce(p_category,e.category),
        review=case when p_clear_review then false else e.review end
  from requested r
  where e.household_id=p_household and e.id=r.id and e.revision=r.revision
    and ((p_category is not null and e.category is distinct from p_category) or (p_clear_review and e.review));
  get diagnostics affected=row_count;
  return affected;
end
$$;

revoke all on function public.classify_financial_entries(uuid,jsonb,public.finance_category,boolean)
  from public,anon,authenticated;
grant execute on function public.classify_financial_entries(uuid,jsonb,public.finance_category,boolean)
  to authenticated;
