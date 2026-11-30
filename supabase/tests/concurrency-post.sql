\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub',:'identity',true);
select public.post_financial_occurrences(household_id,'2032-02-01',array[id]) as inserted
  from public.financial_rules where name='Regra concorrente';
select pg_sleep(:delay);
commit;
