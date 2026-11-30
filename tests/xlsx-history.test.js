import test from 'node:test'
import assert from 'node:assert/strict'
import { syntheticWorkbook } from './xlsx-fixture.js'
import { analyzeWorkbook, excelDate, sourceKey } from '../src/services/xlsx/analyze.js'
import { inspectFormula } from '../src/services/xlsx/formulas.js'
import { baseEdit, knownWorkbookCategories, prepareReviewedWorkbook, workbookReportCsv } from '../src/services/xlsx/review.js'
import { reconcile } from '../src/services/xlsx/reconcile.js'
import { prepareImport } from '../src/services/financeBackup.js'
import { personalAmount } from '../src/utils/finance.js'

const person='c0000000-0000-4000-8000-000000000001', participant='c0000000-0000-4000-8000-000000000002'
const emptyRemote={entries:[],rules:[],investmentRows:[],issueRows:[]}
const defaults={scope:'personal',responsibleId:person,includeIssues:false}
const people=[person,participant]
test('detecta competências, lê fórmulas e caches e compara totais sem importar fechamento ou complemento',()=>{
  const result=analyzeWorkbook(syntheticWorkbook())
  assert.equal(result.sheets.length,2)
  assert.equal(result.sheets[1].annual,false)
  const block=result.blocks[0]
  assert.equal(block.month,'2015-08')
  assert.deepEqual(block.records.map(row=>row.name),['Salário','Outras receitas','Energia','Financiamento de teste','Aporte'])
  assert.deepEqual(block.records[1].components.map(x=>x.cents),[10000,50000])
  assert.deepEqual(block.records[2].splitCandidate,{gross:10000,personal:5000})
  assert.equal(block.records[2].due,'2015-08-10')
  assert.equal(block.records[2].note,'Observação sintética')
  assert.equal(block.records[3].contractTotal,21000)
  assert.equal(block.records[3].status,'Pendente')
  assert.equal(block.records[4].type,'Transferência')
  const report=reconcile(block)
  assert.equal(report.balance,345000)
  assert.equal(report.expenses,13000)
  assert.equal(report.transfers,2000)
  assert.equal(report.balanceDifference,0)
  assert.equal(report.uninterpreted,0)
  assert.match(workbookReportCsv(result),/Subtotal anual/)
})
test('datas UTC, cache de erros e fórmulas fora da gramática',()=>{
  assert.equal(excelDate({v:1,t:'n'},true),'1904-01-02')
  assert.equal(excelDate({v:43831.99,t:'n'},false),'2020-01-01')
  assert.equal(excelDate({v:'31/02/2026',t:'s'},false),'')
  assert.equal(inspectFormula("WEBSERVICE(\"https://invalid.test\")",()=>null),null)
  assert.equal(inspectFormula('SUM(A1:A3)',key=>key==='A1'?{t:'n',v:2}:{t:'s',v:'—'}).value,2)
  assert.equal(inspectFormula('A1/0',()=>({t:'n',v:2})),null)
  assert.throws(()=>analyzeWorkbook(new Uint8Array([1,2,3,4])),/XLSX/)
})
test('competências repetidas exigem seleção explícita e preservam referências distintas',()=>{
  const result=analyzeWorkbook(syntheticWorkbook(true))
  assert.equal(result.blocks.length,2)
  assert.ok(result.blocks.every(block=>block.flags.includes('Competência aparece em mais de um bloco')))
  assert.ok(result.blocks.flatMap(block=>block.records).every(row=>row.duplicate&&!baseEdit(row).include))
  assert.notEqual(result.blocks[0].records[2].id,result.blocks[1].records[2].id)
})
test('prévia exige responsável e confirma participante apenas para rateio escolhido',()=>{
  const result=analyzeWorkbook(syntheticWorkbook()), row=result.blocks[0].records[2]
  const noSelections=prepareReviewedWorkbook(result,{},{},people)
  assert.equal(noSelections.data.entries.length,0)
  assert.ok(noSelections.pending.some(record=>record.reason.includes('Escopo não confirmado')))
  const selected={[row.id]:{rateio:'confirm'}}
  assert.ok(prepareReviewedWorkbook(result,selected,defaults,people).pending.some(item=>item.source===row.source))
  selected[row.id].participantId=participant
  const ready=prepareReviewedWorkbook(result,selected,defaults,people)
  const entry=ready.data.entries.find(item=>item.id===row.id)
  assert.equal(entry.amount,10000)
  assert.equal(personalAmount(entry),5000)
  assert.equal(entry.splitParticipantId,participant)
  assert.match(entry.note,/B4 =100\/2/)
  const plan=prepareImport(ready.data,emptyRemote,ready.mapping,people)
  const payload=plan.batch.entries.find(item=>item.legacy_ref===sourceKey('Contas 2015','A4'))
  assert.equal(payload.amount,10000)
  assert.equal(payload.split_cents,5000)
  assert.equal(payload.scope,'personal')
  assert.equal(payload.payer_id,null)
  assert.equal(payload.rule_id,null)
  const repeated=prepareReviewedWorkbook(result,selected,defaults,people,[{legacyRef:row.id,source:row.source}])
  assert.ok(repeated.duplicates.includes(row.id))
  assert.ok(!repeated.data.entries.some(item=>item.id===row.id))
})

test('importa automaticamente categorias conhecidas e conserva o valor em itens de divisão e sem categoria',()=>{
  const workbook=analyzeWorkbook(syntheticWorkbook())
  const {data,mapping,pending}=prepareReviewedWorkbook(workbook,{},defaults,people)
  assert.equal(pending.length,0)
  assert.deepEqual(data.entries.map(row=>row.category),['Renda','Renda','Serviços da casa','Sem categoria','Reservas e transferências'])
  const [, , energia, financiamento, aporte]=data.entries
  assert.equal(energia.amount,5000)
  assert.equal(energia.split,undefined)
  assert.equal(energia.splitParticipantId,null)
  assert.equal(energia.review,false)
  assert.equal(financiamento.review,false)
  assert.equal(aporte.review,true)
  const occurrence={scope:'personal',issue:[2015,8,energia.source,'Ocorrência da mesma origem']}
  const plan=prepareImport(data,{...emptyRemote,issueRows:[occurrence]},mapping,people)
  assert.equal(plan.batch.entries.length,5)
  assert.equal(plan.batch.entries.find(row=>row.legacy_ref===financiamento.id).category,'Sem categoria')
})

test('reaproveita categorias da família apenas quando as classificações conhecidas concordam',()=>{
  const workbook=analyzeWorkbook(syntheticWorkbook())
  const row=workbook.blocks[0].records[3]
  const recurring={name:row.name,type:row.type,category:'Moradia'}
  const categorize=known=>prepareReviewedWorkbook(workbook,{},defaults,people,[],known).data.entries.find(entry=>entry.id===row.id).category
  assert.equal(categorize(knownWorkbookCategories([recurring],[])),'Moradia')
  assert.equal(categorize(knownWorkbookCategories([recurring],[{...recurring,category:'Cartão'}])),'Sem categoria')
})

test('fechamento manual fica separado do saldo calculado e de ocorrências de revisão',()=>{
  const workbook=analyzeWorkbook(syntheticWorkbook())
  const block=workbook.blocks[0]
  block.sourceBalance=-200
  const {data,mapping}=prepareReviewedWorkbook(workbook,{}, {...defaults,includeIssues:true},people)
  assert.equal(data.entries.length,5)
  assert.equal(data.entries.find(row=>row.name==='Energia').review,false)
  assert.equal(reconcile(block).balanceDifference,345200)
  assert.equal(data.issues.length,0)
  assert.equal(data.closings[0].reportedBalance,-200)
  const plan=prepareImport(data,emptyRemote,mapping,people)
  assert.equal(plan.batch.closings[0].reported_balance,-200)
  assert.equal(plan.batch.entries.length,5)
  const repeat=prepareImport(data,{...emptyRemote,closingRows:data.closings},mapping,people)
  assert.equal(repeat.batch.closings,undefined)
  assert.equal(repeat.counts.skipped,1)
})
