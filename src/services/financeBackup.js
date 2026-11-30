import { validBackup, normalize, investmentValid, monthValid } from '../utils/finance.js'
import { encode } from './financeRepository.js'
import { emptyState } from './storage.js'

const legalScope=scope=>scope==='personal'||scope==='shared'

const oldClosingDifference='Totais calculados divergem do fechamento registrado'
export function historicalReviewReason(reason){
  return reason.split('; ').filter(item=>item!==oldClosingDifference).join('; ')
}
const reviewIssueKey=issue=>JSON.stringify([...issue.slice(0,3),historicalReviewReason(issue[3])])

export function exportState(state) {
  const clean=row=>{
    const {ownerId,revision,legacyRef,createdAt,createdBy,updatedAt,updatedBy,...record}=row
    return {...record,id:legacyRef||row.id}
  }
  const refs=new Map(state.rules.map(row=>[row.id,row.legacyRef||row.id]))
  const investmentScopes=state.investmentRows.map(row=>clean(row))
  return {...emptyState(),
    entries:state.entries.map(row=>({...clean(row),ruleId:refs.get(row.ruleId)})),
    rules:state.rules.map(clean),
    issues:state.issueRows.map(row=>row.issue),
    investmentScopes,
    closings:(state.closingRows||[]).map(({legacyRef,month,source,reportedBalance})=>({legacyRef,month,source,reportedBalance})),
    investments:investmentScopes.length===1?investmentScopes[0]:emptyState().investments,
    investmentsConfigured:investmentScopes.length===1
  }
}

export function prepareImport(incoming, current, mapping, authorizedIds) {
  if(!validBackup(incoming))throw new Error('Backup inválido.')
  const member=new Set(authorizedIds)
  const batch={entries:[],rules:[],issues:[],investments:[]}
  const counts={planned:0,skipped:0,rejected:0}
  const ambiguity=[]
  const keys=new Map()
  const displayedRules=new Map(current.rules.map(row=>[row.scope+'|'+row.type+'|'+normalize(row.name),row]))
  const known=new Set()
  const occupiedInvestments=new Set(current.investmentRows.map(row=>row.scope))
  for(const [group,rows] of [['rules',current.rules],['entries',current.entries]]) {
    for(const row of rows){known.add(group+'|'+row.scope+'|'+row.id);if(row.legacyRef)known.add(group+'|'+row.scope+'|'+row.legacyRef)}
  }
  function classify(row,group) {
    const override=mapping.overrides?.[group+':'+row.id]
    const scope=override?.scope||(mapping.scope==='preserve'?row.scope:mapping.scope)
    const responsibleId=override?.responsibleId||(mapping.responsible==='preserve'?row.responsibleId:mapping.responsible)
    if(!legalScope(scope)||!member.has(responsibleId)){
      ambiguity.push({group,id:row.id,name:row.name,reason:!legalScope(scope)?'Escopo por confirmar':'Responsável por associar'})
      return null
    }
    const splitParticipantId=override?.participantId??(mapping.participant==='preserve'?row.splitParticipantId:mapping.participant)
    const payerId=group==='entries'&&(['Pago','Recebido'].includes(row.status)||row.paidOn)
      ? override?.payerId??(mapping.payer==='preserve'?row.payerId:mapping.payer) : null
    if(splitParticipantId&&row.split&&(!member.has(splitParticipantId)||splitParticipantId===responsibleId)||payerId&&!member.has(payerId)){
      ambiguity.push({group,id:row.id,name:row.name,reason:'Participante ou pagador por associar'})
      return null
    }
    return {...row,scope,responsibleId,splitParticipantId:row.split?splitParticipantId||null:null,payerId:payerId||null}
  }
  for(const row of incoming.rules) {
    const mapped=classify(row,'rules')
    if(!mapped)continue
    const nameKey=mapped.scope+'|'+row.type+'|'+normalize(row.name)
    const match=current.rules.find(item=>item.scope===mapped.scope&&(item.id===row.id||item.legacyRef===row.id))||displayedRules.get(nameKey)
    if(match) {
      keys.set(row.id,{scope:mapped.scope,...(match.legacyRef?{rule_legacy_ref:match.legacyRef}:{rule_id:match.id})})
      counts.skipped++
      continue
    }
    keys.set(row.id,{scope:mapped.scope,rule_legacy_ref:row.id})
    displayedRules.set(nameKey,{...mapped,legacyRef:row.id})
    batch.rules.push({...encode('rule',mapped),legacy_ref:row.id})
  }
  for(const row of incoming.entries) {
    const mapped=classify(row,'entries')
    if(!mapped)continue
    if(known.has('entries|'+mapped.scope+'|'+row.id)){counts.skipped++;continue}
    const link=row.ruleId?keys.get(row.ruleId):null
    if(row.ruleId&&(!link||link.scope!==mapped.scope)){
      ambiguity.push({group:'entries',id:row.id,name:row.name,reason:'Recorrência ausente ou com escopo diferente'})
      continue
    }
    const payload=encode('entry',{...mapped,ruleId:null})
    const {scope,...relations}=link||{}
    batch.entries.push({...payload,...relations,legacy_ref:row.id})
  }
  const investmentRows=Array.isArray(incoming.investmentScopes)&&incoming.investmentScopes.length
    ? incoming.investmentScopes : incoming.investmentsConfigured!==false&&incoming.investments?[incoming.investments]:[]
  for(const row of investmentRows) {
    const scope=mapping.scope==='preserve'?row.scope:mapping.scope
    if(!investmentValid(row)||!legalScope(scope)){counts.rejected++;continue}
    if(occupiedInvestments.has(scope)){counts.skipped++;continue}
    occupiedInvestments.add(scope)
    batch.investments.push(encode('investment',{...row,scope}))
  }
  if(mapping.includeIssues) {
    const issueKeys=new Set(current.issueRows.filter(row=>row.scope==='personal').map(row=>reviewIssueKey(row.issue)))
    for(const issue of incoming.issues||[]) {
      if(issueKeys.has(reviewIssueKey(issue))){counts.skipped++;continue}
      batch.issues.push(encode('issue',{scope:'personal',issue}))
    }
  } else counts.skipped+=(incoming.issues||[]).length
  if(Array.isArray(incoming.closings)&&incoming.closings.length){
    const closings=[]
    const knownClosings=new Set((current.closingRows||[]).map(row=>row.legacyRef))
    for(const row of incoming.closings){
      if(!row||typeof row.legacyRef!=='string'||!row.legacyRef.length||row.legacyRef.length>512||
        !monthValid(row.month)||typeof row.source!=='string'||!row.source.length||row.source.length>1000||
        !Number.isSafeInteger(row.reportedBalance)){counts.rejected++;continue}
      if(knownClosings.has(row.legacyRef)){counts.skipped++;continue}
      knownClosings.add(row.legacyRef)
      closings.push({legacy_ref:row.legacyRef,month:row.month+'-01',source:row.source,reported_balance:row.reportedBalance})
    }
    if(closings.length)batch.closings=closings
  }
  counts.planned=Object.values(batch).reduce((sum,group)=>sum+group.length,0)
  counts.rejected+=ambiguity.length
  return {batch,counts,ambiguity}
}
