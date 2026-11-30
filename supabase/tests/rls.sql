-- Synthetic SQL identities. Run only in a disposable database as migration owner.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('a0000000-0000-4000-8000-000000000001','ana@example.test',now(),'{"display_name":"Pessoa A"}'),
('a0000000-0000-4000-8000-000000000002','bia@example.test',now(),'{"display_name":"Pessoa B"}'),
('a0000000-0000-4000-8000-000000000003','caio@example.test',now(),'{"display_name":"Pessoa C"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
select public.create_household('Família sintética A') as household \gset
select public.create_household_invitation(:'household','bia@example.test') as invitation \gset
select set_config('test.household',:'household',true),set_config('test.invitation',:'invitation',true);
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
do $$begin
  begin
    perform public.accept_household_invitation(current_setting('test.invitation')::uuid);
    raise exception 'Convite aceito por destinatário incorreto';
  exception when insufficient_privilege then null; end;
end$$;
select public.create_household('Família sintética C') as other \gset
select set_config('test.other',:'other',true);
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
select public.accept_household_invitation(:'invitation');
do $$begin
  begin
    perform public.accept_household_invitation(current_setting('test.invitation')::uuid);
    raise exception 'Reutilização de convite';
  exception when insufficient_privilege then null; end;
  begin
    perform public.create_household_invitation(current_setting('test.household')::uuid,'other@example.test');
    raise exception 'Integrante comum conseguiu convidar';
  exception when insufficient_privilege then null; end;
  begin
    update public.household_members set role='owner' where user_id=auth.uid();
    raise exception 'Integrante alterou sua função';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
insert into public.financial_entries(household_id,scope,name,kind,category,amount,month,responsible_id)
  values (:'household','personal','Privado A','Despesa','Outros',5000,'2031-01-01',auth.uid()),
         (:'household','shared','Compartilhado A','Despesa','Outros',10000,'2031-01-01',auth.uid());
do $$begin
  if not exists(select 1 from public.financial_entries where name='Privado A' and owner_id=auth.uid() and created_by=auth.uid() and revision=1)
    then raise exception 'Propriedade ou auditoria incorreta'; end if;
  update public.financial_entries set amount=5100 where name='Privado A' and revision=1;
  if not found then raise exception 'Edição individual indisponível'; end if;
  begin
    update public.financial_entries set owner_id='a0000000-0000-4000-8000-000000000002' where name='Privado A';
    raise exception 'Proprietário mutável';
  exception when insufficient_privilege then null; end;
  begin
    update public.financial_entries set household_id=current_setting('test.other')::uuid where name='Privado A';
    raise exception 'Família mutável';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.financial_entries(household_id,scope,name,kind,category,amount,month,responsible_id)
     values(current_setting('test.other')::uuid,'personal','Tentativa','Despesa','Outros',100,'2031-01-01',auth.uid());
    raise exception 'Gravação em outra família';
  exception when insufficient_privilege then null; end;
end$$;
insert into public.financial_rules(household_id,scope,name,kind,category,amount,starts_on,active,responsible_id,day)
  values (:'household','personal','Regra privada','Despesa','Outros',2020,'2031-01-01',true,auth.uid(),31)
  returning id as private_rule \gset
select set_config('test.private_rule',:'private_rule',true);
do $$begin
  begin
    insert into public.financial_entries(household_id,scope,name,kind,category,amount,month,responsible_id,rule_id)
     values(current_setting('test.household')::uuid,'shared','Vínculo inválido','Despesa','Outros',100,'2031-01-01',auth.uid(),current_setting('test.private_rule')::uuid);
    raise exception 'Compartilhado referenciou regra privada';
  exception when foreign_key_violation then null; end;
  if public.post_financial_occurrences(current_setting('test.household')::uuid,'2031-02-01',array[current_setting('test.private_rule')::uuid])<>1
    or public.post_financial_occurrences(current_setting('test.household')::uuid,'2031-02-01',array[current_setting('test.private_rule')::uuid])<>0 then
    raise exception 'Ocorrência não idempotente';
  end if;
  if not exists(select 1 from public.financial_entries where due='2031-02-28' and rule_id=current_setting('test.private_rule')::uuid)
    then raise exception 'Vencimento incorreto no fim do mês'; end if;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
do $$
declare batch jsonb; first jsonb; second jsonb;
begin
  if (select coalesce(sum(amount),0) from public.financial_entries)<>10000 then raise exception 'Agregado vazou dados privados'; end if;
  update public.financial_entries set amount=11000 where name='Compartilhado A' and revision=1;
  if not found then raise exception 'Compartilhado não editável'; end if;
  update public.financial_entries set amount=12000 where name='Compartilhado A' and revision=1;
  if found then raise exception 'Versão desatualizada editou registro'; end if;
  begin
    update public.financial_entries set scope='personal' where name='Compartilhado A';
    raise exception 'Outro membro privatizou o compartilhado';
  exception when insufficient_privilege then null; end;
  delete from public.financial_entries where name='Privado A';
  if found then raise exception 'Privado excluído por outro membro'; end if;
  delete from public.financial_entries where name='Compartilhado A';
  if not found then raise exception 'Compartilhado não excluível'; end if;
  batch:=jsonb_build_object('entries',jsonb_build_array(jsonb_build_object('legacy_ref','synthetic-1','scope','personal','name','Importado B',
    'kind','Receita','category','Renda','amount',500,'month','2031-01-01','status','Recebido','review',false,'note','','responsible_id',auth.uid())));
  first:=public.import_financial_backup(current_setting('test.household')::uuid,batch);
  second:=public.import_financial_backup(current_setting('test.household')::uuid,batch);
  if first->>'imported'<>'1' or second->>'skipped'<>'1' then raise exception 'Importação repetida não idempotente'; end if;
  delete from public.financial_entries where name='Importado B';
  if not found then raise exception 'Privado não excluível pelo titular'; end if;
end$$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
do $$begin
  if exists(select 1 from public.financial_entries) or exists(select 1 from public.financial_rules)
    or exists(select 1 from public.households where id=current_setting('test.household')::uuid)
    then raise exception 'Isolamento entre famílias falhou'; end if;
end$$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$begin
  begin
    perform 1 from public.financial_entries;
    raise exception 'Acesso anônimo concedido';
  exception when insufficient_privilege then null; end;
end$$;
rollback;
