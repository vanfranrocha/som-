import test from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { createFinanceStore } from '../src/stores/finance.js'
import { authDestination, createAuthStore } from '../src/stores/auth.js'
import { validPublicConfig } from '../src/services/supabase.js'
import { prepareImport, exportState } from '../src/services/financeBackup.js'
import { createFinanceRepository, encode } from '../src/services/financeRepository.js'
import { emptyState, parseImport, loadLegacy, backupFile, legacyKey } from '../src/services/storage.js'
import { dateFor, parseAmount, personalAmount, projectInvestments, scheduled, summarize } from '../src/utils/finance.js'

const electricity={id:'synthetic-1',name:'Energia de teste',month:'2030-02',type:'Despesa',category:'Serviços da casa',amount:10101,status:'Pendente',review:false,split:{mode:'half'}}
const rule={id:'synthetic-rule',name:'Mensalidade de teste',type:'Despesa',category:'Outros',amount:10000,day:31,start:'2030-01',end:'2030-03',active:true}
const syntheticBackup={...emptyState(),entries:[electricity],rules:[rule],investments:{cdi:10,emergency:500000,house:200000},investmentsConfigured:true}
function memory() {
  const data=new Map()
  return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}
}
const ana='synthetic-user-a', bia='synthetic-user-b'
const families='synthetic-family'
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function fakeRepository(initial={}) {
  const data={...emptyState(),investmentRows:[],issueRows:[],...structuredClone(initial)}
  let sequence=0
  return {
    data,
    async read(){return structuredClone(data)},
    async change(_,kind,row){
      encode(kind,row)
      const records=data[kind==='entry'?'entries':'rules']
      const index=records.findIndex(existing=>existing.id===row.id)
      if(row.id&&(index<0||records[index].revision!==row.revision))throw Error('Versão desatualizada')
      const updated={...row,id:row.id||'test-row-'+(++sequence),revision:(row.revision||0)+1}
      if(index<0)records.unshift(updated)
      else records[index]=updated
      return updated
    },
    async remove(_,kind,row){
      const index=data.entries.findIndex(item=>item.id===row.id&&item.revision===row.revision)
      if(index<0)throw Error('Versão desatualizada')
      data.entries.splice(index,1)
    },
    async post(_,month,ids){
      let count=0
      for(const id of ids){
        const item=data.rules.find(row=>row.id===id)
        if(data.entries.some(row=>row.ruleId===id&&row.month===month))continue
        data.entries.unshift({...item,id:'posted-'+id,ruleId:id,month,due:dateFor(month,item.day),status:'Pendente',review:false})
        count++
      }
      return count
    }
  }
}
async function openStore(repository=fakeRepository()){
  setActivePinia(createPinia())
  const store=createFinanceStore(repository)()
  store.bind(families,ana)
  store.members=[{user_id:ana},{user_id:bia}]
  await tick()
  store.month='2030-02'
  return store
}

test('centavos, rateio, receitas, transferências e revisão',()=>{
  assert.equal(parseAmount('1.234,56'),123456)
  assert.equal(personalAmount(electricity),5051)
  assert.deepEqual(summarize([
    electricity,{type:'Receita',amount:20000},
    {type:'Transferência',amount:1000},
    {...electricity,review:true}
  ]),{income:20000,expense:5051,transfer:1000,result:13949})
})

test('previsões respeitam vigência, vencimento e duplicidade',()=>{
  assert.equal(dateFor('2030-02',31),'2030-02-28')
  assert.equal(dateFor('2032-02',31),'2032-02-29')
  assert.equal(scheduled('2030-04',[],[rule]).length,0)
  assert.equal(scheduled('2030-02',[{...electricity,ruleId:rule.id}],[rule]).length,0)
  assert.deepEqual(scheduled('2030-02',[],[rule]),[rule])
})

test('CDI composto aplica o teto conjunto e reparte o arredondamento',()=>{
  const settings={cdi:10,emergency:800000,house:500000}
  const rate=Math.expm1(Math.log1p(.1)/252)
  const gains=projectInvestments(settings,1)
  assert.equal(gains.total,Math.round(rate*(1000000*1.2+300000)))
  assert.equal(gains.emergency+gains.house,gains.total)
  assert.equal(projectInvestments({...settings,cdi:0},252).total,0)
})

test('backup compatível, idempotente e sem sobrescrever a chave legada',async()=>{
  const storage=memory()
  const original={version:1,entries:[electricity],rules:[rule],investments:syntheticBackup.investments}
  const raw=JSON.stringify(original)
  storage.setItem(legacyKey,raw)
  const parsed=parseImport(await backupFile(original).text())
  assert.deepEqual(parsed.data,loadLegacy(storage))
  const first=prepareImport(parsed.data,fakeRepository().data,{scope:'personal',responsible:ana},[ana])
  assert.equal(first.counts.planned,3)
  const installed=fakeRepository({
    entries:[{...electricity,scope:'personal',note:'Edição local'}],
    rules:[{...rule,scope:'personal'}],
    investmentRows:[{...syntheticBackup.investments,scope:'personal'}]
  }).data
  const repeated=prepareImport(parsed.data,installed,{scope:'personal',responsible:ana},[ana])
  assert.equal(repeated.counts.planned,0)
  assert.equal(installed.entries[0].note,'Edição local')
  assert.equal(storage.getItem(legacyKey),raw)
  assert.equal(parseImport('window.FINANCAS_BASE = '+JSON.stringify({entries:[electricity],issues:[]})+';').historyOnly,true)
  assert.throws(()=>parseImport('window.FINANCAS_BASE = alert(1);'))
})

test('Pinia cadastra, edita, baixa e exclui com persistência por reconsulta',async()=>{
  const repo=fakeRepository(), store=await openStore(repo)
  try{
    const form={name:'Conta de teste',type:'Despesa',category:'Outros',amount:'200,00',note:'',splitMode:'fixed',spouse:'50,00',month:'2030-02',due:'2030-02-18',paidOn:'',status:'Pendente',review:false,scope:'personal',responsibleId:ana,payerId:''}
    store.openEditor('entry')
    assert.equal(await store.saveEditor(form),'')
    const first=store.entries[0]
    assert.equal(personalAmount(first),15000)
    store.openEditor('entry',first)
    assert.match(await store.saveEditor({...form,spouse:'250,00'}),/contribuição/)
    assert.equal(await store.saveEditor({...form,amount:'220,00'}),'')
    await store.settle(store.entries[0])
    const reopened=await openStore(repo)
    try {
      assert.equal(reopened.entries[0].id,first.id)
      assert.equal(reopened.entries[0].status,'Pago')
      assert.equal(reopened.entries[0].payerId,ana)
      assert.equal(personalAmount(reopened.entries[0]),17000)
      await reopened.deleteEntry(reopened.entries[0])
      assert.equal(repo.data.entries.length,0)
    } finally {reopened.detach()}
  } finally {store.detach()}
})

test('agenda em lote pula cartão a definir e não cria duplicatas',async()=>{
  const store=await openStore(fakeRepository({entries:[{...electricity,scope:'personal'}],rules:[
    {...rule,scope:'personal'},{...rule,id:'synthetic-card',name:'Fatura de teste',category:'Cartão',split:{mode:'custom'},scope:'shared'}
  ]}))
  try {
    await store.postAgenda()
    await store.postAgenda()
    assert.equal(store.entries.length,2)
    assert.equal(store.entries[0].due,'2030-02-28')
    assert.equal(store.agenda.length,1)
    store.previewRule(store.agenda[0])
    assert.equal(store.editor.item.split.mode,'custom')
    assert.equal(store.editor.item.scope,'shared')
  } finally {store.detach()}
})

test('guard bloqueia rotas sem sessão, recuperação e família ausente',()=>{
  assert.deepEqual(authDestination({configured:false},'dashboard'),{name:'login'})
  assert.deepEqual(authDestination({configured:true,user:null},'transactions'),{name:'login'})
  assert.deepEqual(authDestination({configured:true,user:{},recovery:true,household:'h'},'dashboard'),{name:'reset'})
  assert.deepEqual(authDestination({configured:true,user:{}},'transactions'),{name:'family'})
  assert.equal(authDestination({configured:true,user:{},household:'h'},'dashboard'),true)
  assert.equal(validPublicConfig('https://example.test','sb_secret_test'),false)
  assert.equal(validPublicConfig('https://example.test','sb_publishable_test'),true)
})

test('contexto e exportação respeitam o recorte; logout limpa estado e requisição',async()=>{
  const repo=fakeRepository({entries:[{...electricity,scope:'personal'},{...electricity,id:'shared',scope:'shared'}]})
  const store=await openStore(repo)
  assert.equal(store.entries.length,2)
  store.setContext('shared')
  assert.deepEqual(store.exportBackup().entries.map(row=>row.id),['shared'])
  store.setContext('personal')
  assert.equal(store.exportBackup().entries.length,1)
  let resolve
  repo.read=()=>new Promise(done=>resolve=done)
  const refresh=store.refresh()
  store.detach()
  resolve(repo.data)
  await refresh
  assert.equal(store.entries.length,0)
  assert.equal(store.loaded,false)
  assert.equal(store.editor,null)
})

test('importação exige classificação e mapeamento explícitos e reconhece duplicata',()=>{
  const current=fakeRepository().data
  const undecided=prepareImport(syntheticBackup,current,{scope:'',responsible:''},[ana,bia])
  assert.equal(undecided.counts.planned,0)
  assert.equal(undecided.ambiguity.length,2)
  const policy={scope:'personal',responsible:ana,participant:bia,payer:'',includeIssues:true}
  const first=prepareImport(syntheticBackup,current,policy,[ana,bia])
  assert.equal(first.counts.planned,3)
  assert.equal(first.batch.entries[0].split_participant_id,bia)
  assert.equal(first.batch.entries[0].scope,'personal')
  const installed={
    ...current,
    entries:[{...electricity,id:'db-e',legacyRef:electricity.id,scope:'personal'}],
    rules:[{...rule,id:'db-r',legacyRef:rule.id,scope:'personal'}],
    investmentRows:[{...syntheticBackup.investments,scope:'personal'}]
  }
  assert.equal(prepareImport(syntheticBackup,installed,policy,[ana,bia]).counts.planned,0)
  assert.equal(exportState(installed).entries[0].id,electricity.id)
})

test('conflito mantém a versão gravada pela outra sessão',async()=>{
  const repo=fakeRepository({entries:[{...electricity,scope:'shared',revision:1,responsibleId:ana}]})
  const store=await openStore(repo)
  try{
    store.openEditor('entry',store.entries[0])
    repo.data.entries[0].revision=2
    repo.data.entries[0].amount=20000
    const result=await store.saveEditor({name:electricity.name,type:electricity.type,category:electricity.category,amount:'180,00',
      note:'',scope:'shared',responsibleId:ana,splitMode:'half',month:electricity.month,due:'',paidOn:'',status:'Pendente',review:false})
    assert.match(result,/desatualizada/)
    assert.equal(store.entries[0].amount,20000)
  } finally {store.detach()}
})

test('o store encaminha o backup à RPC pelo método do repositório',async()=>{
  const calls=[]
  const repo=createFinanceRepository({async rpc(name,args){
    calls.push({name,args})
    return {data:{imported:1,skipped:0,rejected:0},error:null}
  }})
  const store=await openStore({...fakeRepository(),importBackup:repo.importBackup})
  try {
    const data={...emptyState(),entries:[{...electricity,split:undefined}]}
    const result=await store.importBackup(data,{scope:'personal',responsible:ana})
    assert.equal(result.ok,true)
    assert.equal(result.result.imported,1)
    assert.equal(calls.length,1)
    assert.equal(calls[0].name,'import_financial_backup')
    assert.equal(calls[0].args.p_household,families)
    assert.equal(calls[0].args.p_batch.entries.length,1)
  } finally { store.detach() }
})

test('recarregar Histórico aguarda a família mesmo com eventos de sessão sobrepostos',async()=>{
  const identity={id:ana,email_confirmed_at:'2030-02-01'}
  let notify, releaseProfile, profileStarted
  const profilePending=new Promise(resolve=>{releaseProfile=resolve})
  const waitingForProfile=new Promise(resolve=>{profileStarted=resolve})
  const client={
    auth:{
      onAuthStateChange(callback){notify=callback},
      async getUser(){return {data:{user:identity}}},
    },
    async rpc(){profileStarted();await profilePending;return {data:null}},
    from(){
      return {select(){return this},eq(field){
        return field==='household_id'?Promise.resolve({data:[]}):this
      },async order(){return {data:[{households:{id:families},role:'owner'}]}}}
    },
  }
  const auth=createAuthStore(client)(createPinia())
  const navigation=auth.initialize().then(()=>authDestination(auth,'backup'))
  notify('INITIAL_SESSION',{user:identity})
  await waitingForProfile
  assert.equal(auth.user.id,ana)
  assert.equal(auth.household,null)
  assert.equal(authDestination(auth,'backup'),true)
  notify('SIGNED_IN',{user:identity})
  releaseProfile()
  assert.equal(await navigation,true)
  assert.equal(auth.household,families)
  assert.equal(auth.checking,false)
  assert.equal(authDestination(auth,'family'),true)
})

test('XLSX impede lote só de ocorrências e abre a competência confirmada pela consulta',async()=>{
  const repo=fakeRepository()
  let calls=0
  repo.importBackup=async(_,batch)=>{
    calls++
    for(const entry of batch.entries)repo.data.entries.push({
      ...entry,id:'db-'+entry.legacy_ref,legacyRef:entry.legacy_ref,month:entry.month.slice(0,7),type:entry.kind
    })
    return {imported:batch.entries.length+batch.issues.length,skipped:0,rejected:0}
  }
  const store=await openStore(repo)
  const mapping={scope:'personal',responsible:ana,includeIssues:true,requireEntries:true}
  const data={...emptyState(),issues:[[2015,8,'Origem sintética','Divergência sintética']]}
  try {
    assert.equal((await store.importBackup(data,mapping)).ok,false)
    assert.equal(calls,0)
    store.setContext('shared')
    const entry={...electricity,month:'2015-08',split:undefined}
    const result=await store.importBackup({...data,entries:[entry]},mapping)
    assert.equal(result.ok,true)
    assert.equal(result.visibleEntries,1)
    assert.equal(store.context,'all')
    assert.equal(store.month,'2015-08')
    assert.equal(store.entries.length,1)
    assert.equal(summarize(store.entries).expense,entry.amount)
  } finally {store.detach()}
})

test('cada perfil contabiliza sua parte de uma conta e a visão da família soma o total uma vez',async()=>{
  const bill={...electricity,scope:'shared',responsibleId:ana,splitParticipantId:bia,split:{mode:'half'}}
  const unassigned={...bill,id:'another-bill',split:undefined,splitParticipantId:null}
  const store=await openStore(fakeRepository({entries:[bill,unassigned]}))
  try {
    assert.equal(store.amountFor(bill),5051)
    store.userId=bia
    assert.equal(store.amountFor(bill),5050)
    assert.equal(store.amountFor(unassigned),0)
    assert.equal(store.canJoinExpense(bill),false)
    assert.equal(store.canJoinExpense(unassigned),true)
    store.joinExpense(unassigned)
    assert.equal(store.editor.item.splitParticipantId,bia)
    assert.equal(store.editor.item.responsibleId,ana)
    assert.equal(store.data.entries.find(row=>row.id===unassigned.id).splitParticipantId,null)
    store.setContext('shared')
    assert.equal(store.amountFor(bill),bill.amount)
  } finally {store.detach()}
})

test('copiar mês grava somente novas entradas e atualiza o destino pela reconsulta',async()=>{
  const original={...electricity,split:undefined,status:'Pago',due:'2030-02-28',paidOn:'2030-02-27',
    responsibleId:ana,scope:'personal',review:false}
  const repo=fakeRepository({entries:[original]})
  repo.importBackup=async(household,batch)=>{
    assert.equal(household,families)
    assert.deepEqual(Object.keys(batch),['entries'])
    const [copy]=batch.entries
    assert.equal(copy.status,'Pendente')
    repo.data.entries.push({...copy,id:'copied',legacyRef:copy.legacy_ref,month:copy.month.slice(0,7),type:copy.kind})
    return {imported:1,skipped:0,rejected:0}
  }
  const store=await openStore(repo)
  try {
    const result=await store.copyMonth('2030-02','2030-03',new Set([original.id]),{})
    assert.equal(result.ok,true)
    assert.equal(store.month,'2030-03')
    assert.equal(store.entries[0].status,'Pendente')
    assert.equal(store.data.entries.find(row=>row.id===original.id).status,'Pago')
    assert.equal((await store.copyMonth('2030-02','2030-03',new Set([original.id]),{})).ok,false)
  } finally {store.detach()}
})
