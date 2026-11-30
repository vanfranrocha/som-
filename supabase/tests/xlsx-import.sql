-- Run in disposable PostgreSQL only. xlsx_batch is generated from a synthetic workbook.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values ('c0000000-0000-4000-8000-000000000001','xlsx-one@example.test',now(),'{}'),
       ('c0000000-0000-4000-8000-000000000002','xlsx-two@example.test',now(),'{}');
set local role authenticated;
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000001',true);
select public.create_household('Importação XLSX sintética') as household \gset
select public.create_household_invitation(:'household','xlsx-two@example.test') as invitation \gset
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000002',true);
select public.accept_household_invitation(:'invitation');
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000001',true);
insert into public.financial_history_issues(household_id,scope,year,month_number,source,reason)
values (:'household','personal',2015,8,'Contas 2015!A5','Divergência sintética');
select set_config('test.household',:'household',true), set_config('test.xlsx',:'xlsx_batch',true) is not null;
do $$
declare h uuid:=current_setting('test.household')::uuid; batch jsonb:=current_setting('test.xlsx')::jsonb; first jsonb; second jsonb;
begin
  first:=public.import_financial_history(h,batch);
  second:=public.import_financial_history(h,batch);
  if first->>'imported'<>'5' or second->>'skipped'<>'5' or first->>'closings_imported'<>'1' or second->>'closings_skipped'<>'1' then
    raise exception 'Importação XLSX não foi idempotente.';
  end if;
  if not exists(select 1 from public.financial_history_closings where household_id=h and
    month='2015-08-01' and reported_balance=345000 and owner_id=auth.uid()) then
    raise exception 'Fechamento histórico não foi preservado.';
  end if;
  if not exists(select 1 from public.financial_entries where household_id=h and legacy_ref='controle-contas:contas-2015:A4'
    and amount=10000 and split_cents=5000 and note like '%B4 =100/2%' and payer_id is null
    and due='2015-08-10' and rule_id is null and owner_id=auth.uid()) then
    raise exception 'Rateio, vencimento, proveniência ou escopo incompatíveis.';
  end if;
  if not exists(select 1 from public.financial_entries where household_id=h and legacy_ref='controle-contas:contas-2015:A5'
    and amount=8000 and category='Sem categoria' and not review and installments=3 and paid_installments=1 and note like '%21000 centavos%') then
    raise exception 'O valor histórico do contrato ou as parcelas foram perdidos.';
  end if;
end$$;
insert into public.financial_investments(household_id,scope,cdi,emergency,house)
values (:'household','personal',13.65,700000,120147);
select public.save_financial_reserve(:'household','house',id,revision,'shared','Nossa casa',house,13.65)
from public.financial_investments where household_id=:'household' and scope='personal';
do $$
begin
  if not exists(select 1 from public.financial_investments where household_id=current_setting('test.household')::uuid
    and scope='personal' and emergency=700000 and house=0) then
    raise exception 'Compartilhar alterou a reserva de emergência ou duplicou a casa.';
  end if;
end
$$;
select set_config('test.selection',jsonb_agg(jsonb_build_object('id',id,'revision',revision))::text,true)
from public.financial_entries where household_id=:'household' and category='Sem categoria';
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000002',true);
do $$begin
  if exists(select 1 from public.financial_entries where household_id=current_setting('test.household')::uuid) then
    raise exception 'O histórico individual ficou visível a outro integrante.';
  end if;
  if exists(select 1 from public.financial_history_closings where household_id=current_setting('test.household')::uuid) then
    raise exception 'O fechamento individual ficou visível a outro integrante.';
  end if;
  if exists(select 1 from public.financial_investments where household_id=current_setting('test.household')::uuid and scope='personal')
    or not exists(select 1 from public.financial_investments where household_id=current_setting('test.household')::uuid
      and scope='shared' and house_name='Nossa casa' and house=120147 and house_cdi=13.65) then
    raise exception 'Visibilidade da reserva incompatível para o segundo perfil.';
  end if;
  begin
    perform public.save_financial_reserve(household_id,'house',id,revision,'personal','Nossa casa',house,house_cdi)
      from public.financial_investments where household_id=current_setting('test.household')::uuid and scope='shared';
    raise exception 'Outro integrante privatizou a reserva compartilhada.';
  exception when insufficient_privilege then
    null;
  end;
  if public.classify_financial_entries(current_setting('test.household')::uuid,
      current_setting('test.selection')::jsonb,'Moradia',false)<>0 then
    raise exception 'Outro integrante editou lançamentos privados.';
  end if;
end$$;
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000001',true);
do $$
declare h uuid:=current_setting('test.household')::uuid; selected jsonb:=current_setting('test.selection')::jsonb;
begin
  if public.classify_financial_entries(h,selected,'Moradia',false)<>1 then
    raise exception 'A edição em lote não atualizou o lançamento próprio.';
  end if;
  if public.classify_financial_entries(h,selected,'Outros',false)<>0 then
    raise exception 'A edição em lote aceitou revisão desatualizada.';
  end if;
  if not exists(select 1 from public.financial_entries where household_id=h and category='Moradia' and amount=8000 and installments=3) then
    raise exception 'Edição em lote alterou atributos financeiros.';
  end if;
end$$;
do $$
declare
  h uuid:=current_setting('test.household')::uuid;
  original public.financial_entries;
  payload jsonb;
begin
  select * into strict original from public.financial_entries
    where household_id=h and legacy_ref='controle-contas:contas-2015:A4';
  payload:=jsonb_build_object('entries',jsonb_build_array(jsonb_build_object(
    'scope',original.scope,'legacy_ref','copy:entry:'||original.id||':2015-09',
    'name',original.name,'kind',original.kind,'category',original.category,'amount',original.amount,
    'split_mode',original.split_mode,'split_cents',original.split_cents,'split_participant_id',original.split_participant_id,
    'month','2015-09-01','due','2015-09-10','status','Pendente','review',false,'note','',
    'responsible_id',original.responsible_id)));
  if public.import_financial_backup(h,payload)->>'imported'<>'1' then
    raise exception 'A cópia mensal sintética não foi criada.';
  end if;
  if public.import_financial_backup(h,payload)->>'skipped'<>'1' then
    raise exception 'A cópia mensal não foi idempotente.';
  end if;
  if not exists(select 1 from public.financial_entries
    where id=original.id and month=original.month and status=original.status and revision=original.revision) then
    raise exception 'A cópia alterou o original.';
  end if;
end
$$;
rollback;
