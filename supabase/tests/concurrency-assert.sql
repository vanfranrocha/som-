\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','b0000000-0000-4000-8000-000000000002',true);
do $$begin
  if (select count(*) from public.financial_entries where name='Regra concorrente' and due='2032-02-29')<>1 then
    raise exception 'Duas sessões produziram mais de uma ocorrência ou falharam ao produzi-la.';
  end if;
end$$;
rollback;
