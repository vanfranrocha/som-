import { dateFor, monthValid, normalize, parseAmount, validSplit } from '../utils/finance.js'
import { encode } from './financeRepository.js'

const recurrenceName=row=>JSON.stringify([row.scope,row.type,normalize(row.name)])
const contractKey=row=>JSON.stringify([row.scope,row.responsibleId,row.type,normalize(row.name),row.installments])
const sourceRef=row=>/^copy:entry:([^:]+):\d{4}-\d{2}$/.exec(row.legacyRef||'')?.[1]||row.id
const provenanceLine=/^(Classificação sugerida pela descrição:|Valor total histórico:|Possível rateio na origem:|Componentes da receita, em centavos:|Fórmulas originais:|Status na origem:|Vencimento na origem:|Total de parcelas na origem:|Parcelas pagas na origem:|Valor total na origem:|Competência original:|Valor unitário original em centavos:|Natureza revisada:|Conferência:|Competência na origem:)/
const copyNote=row=>(row.note||'').split('\n').filter(line=>!row.source||!provenanceLine.test(line)).join('\n').trim()

export function planMonthCopy(entries,rules,origin,target,amounts={}) {
  if(!monthValid(origin)||!monthValid(target)||origin===target)return []
  const existing=entries.filter(row=>row.month===target)
  const persistedRefs=new Set(existing.flatMap(row=>row.legacyRef?[row.legacyRef]:[]))
  const contracts=new Set(existing.filter(row=>row.installments>1).map(contractKey))
  const recurrenceByName=new Map(rules.map(rule=>[recurrenceName(rule),rule]))
  const existingRules=new Set(existing.flatMap(row=>{
    const ruleId=row.ruleId||recurrenceByName.get(recurrenceName(row))?.id
    return ruleId?[ruleId]:[]
  }))

  return entries.filter(row=>row.month===origin).map(source=>{
    const ruleId=source.ruleId||recurrenceByName.get(recurrenceName(source))?.id||null
    const installment=source.installments>1
    const contract=installment?contractKey(source):null
    const legacyRef=installment?`copy:installment:${target}:${contract}`:`copy:entry:${sourceRef(source)}:${target}`
    const amount=Object.hasOwn(amounts,source.id)?parseAmount(amounts[source.id]):source.amount
    const row={...source,amount,month:target,due:source.due?dateFor(target,Number(source.due.slice(-2))):'',
      status:'Pendente',paidOn:'',payerId:null,source:null,note:copyNote(source),ruleId,legacyRef}
    let reason=''
    if(installment&&target<origin)reason='Parcelas só avançam para meses posteriores'
    else if(installment&&source.paidInstallments==null)reason='Número da parcela não informado'
    else if(installment&&source.paidInstallments>=source.installments)reason='Parcelamento quitado'
    else if(persistedRefs.has(legacyRef)||ruleId&&existingRules.has(ruleId)||installment&&contracts.has(contract))reason='Já existe no destino'
    if(installment&&source.paidInstallments!=null)row.paidInstallments=Math.min(source.installments,source.paidInstallments+1)
    const invalidAmount=!Number.isSafeInteger(amount)||!validSplit(row,false)
    return {source,row,reason,invalidAmount}
  })
}

export function prepareMonthCopy(items,selectedIds) {
  const seen=new Set()
  const entries=[]
  let skipped=0,invalid=0
  for(const {source,row,reason,invalidAmount} of items){
    if(!selectedIds.has(source.id))continue
    if(reason||seen.has(row.legacyRef)||row.ruleId&&seen.has(row.ruleId)){skipped++;continue}
    if(invalidAmount){invalid++;continue}
    seen.add(row.legacyRef)
    if(row.ruleId)seen.add(row.ruleId)
    const {id,...copy}=row
    entries.push({...encode('entry',copy),legacy_ref:row.legacyRef})
  }
  return {entries,skipped,invalid}
}
