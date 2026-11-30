\set ON_ERROR_STOP on
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values ('b0000000-0000-4000-8000-000000000001','concurrency-a@example.test',now(),'{}'),
       ('b0000000-0000-4000-8000-000000000002','concurrency-b@example.test',now(),'{}');
set role authenticated;
select set_config('request.jwt.claim.sub','b0000000-0000-4000-8000-000000000001',false);
select public.create_household('Concorrência sintética') as household \gset
select public.create_household_invitation(:'household','concurrency-b@example.test') as invitation \gset
insert into public.financial_rules(household_id,scope,name,kind,category,amount,starts_on,active,responsible_id,day)
values (:'household','shared','Regra concorrente','Despesa','Outros',1000,'2032-01-01',true,auth.uid(),31);
select set_config('request.jwt.claim.sub','b0000000-0000-4000-8000-000000000002',false);
select public.accept_household_invitation(:'invitation');
