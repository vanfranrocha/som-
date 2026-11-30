import test from 'node:test'
import assert from 'node:assert/strict'
import { planMonthCopy, prepareMonthCopy } from '../src/services/copyMonth.js'

const origin='2026-01', target='2026-02'
const bill={id:'power',month:origin,name:'Energia',type:'Despesa',category:'Serviços da casa',
  scope:'shared',responsibleId:'owner',splitParticipantId:'partner',split:{mode:'fixed',cents:3000},
  amount:8000,due:'2026-01-31',status:'Pago',paidOn:'2026-01-30',payerId:'owner',
  source:'origem sintética',note:'Observação útil\nFórmulas originais: A1 =10+20',review:false}

test('copia informações financeiras, ajusta o vencimento e limpa a baixa e a origem',()=>{
  const selection=new Set([bill.id])
  const plan=planMonthCopy([bill],[],origin,target,{[bill.id]:'95,00'})
  const {entries}=prepareMonthCopy(plan,selection)
  assert.equal(entries.length,1)
  const [copy]=entries
  assert.equal(copy.amount,9500)
  assert.equal(copy.month,'2026-02-01')
  assert.equal(copy.due,'2026-02-28')
  assert.equal(copy.status,'Pendente')
  assert.equal(copy.paid_on,null)
  assert.equal(copy.payer_id,null)
  assert.equal(copy.source,null)
  assert.equal(copy.note,'Observação útil')
  assert.equal(copy.scope,'shared')
  assert.equal(copy.responsible_id,'owner')
  assert.equal(copy.split_participant_id,'partner')
  assert.equal(copy.split_cents,3000)
  assert.equal(bill.amount,8000)
  assert.equal(bill.status,'Pago')
  assert.equal(prepareMonthCopy(planMonthCopy([bill],[],origin,target,{[bill.id]:'20,00'}),selection).invalid,1)
})

test('avança parcelas, impede quitadas e detecta cópias e recorrências já presentes',()=>{
  const financed={...bill,id:'one',name:'Financiamento',installments:5,paidInstallments:4,split:undefined}
  const settled={...financed,id:'settled',name:'Quitado',paidInstallments:5}
  const rule={...bill,id:'energy-rule'}
  const destination={...bill,id:'matching',month:target,ruleId:rule.id}
  const [installment,closed,recurring]=planMonthCopy([financed,settled,bill,destination],[rule],origin,target)
  assert.equal(installment.row.paidInstallments,5)
  assert.equal(closed.reason,'Parcelamento quitado')
  assert.equal(recurring.reason,'Já existe no destino')
  const already={...financed,id:'already',month:target,paidInstallments:5}
  assert.equal(planMonthCopy([financed,already],[],origin,target)[0].reason,'Já existe no destino')
  const copied={...bill,id:'new',month:target,legacyRef:'copy:entry:power:2026-02'}
  assert.equal(planMonthCopy([bill,copied],[],origin,target)[0].reason,'Já existe no destino')
  assert.equal(planMonthCopy([copied],[],target,'2026-03')[0].row.legacyRef,'copy:entry:power:2026-03')
})

test('deduplica um mesmo contrato na seleção e mantém a cópia comum para meses anteriores',()=>{
  const financed={...bill,id:'one',installments:4,paidInstallments:2}
  const second={...financed,id:'two'}
  const plan=planMonthCopy([financed,second],[],origin,target)
  const batch=prepareMonthCopy(plan,new Set(['one','two']))
  assert.equal(batch.entries.length,1)
  assert.equal(batch.skipped,1)
  assert.equal(planMonthCopy([financed],[],origin,'2025-12')[0].reason,'Parcelas só avançam para meses posteriores')
  assert.equal(planMonthCopy([bill],[],origin,'2025-12')[0].row.month,'2025-12')
})
