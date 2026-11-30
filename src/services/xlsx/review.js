import { categories, uncategorized, monthValid, normalize, parseAmount } from '../../utils/finance.js'
import { emptyState } from '../storage.js'
import { reconcile } from './reconcile.js'

export function baseEdit(row) {
  return {include:!row.duplicate&&row.amount!=null&&!!row.month,type:row.type,category:row.category,scope:'',
    responsibleId:'',participantId:'',rateio:row.division?'as-recorded':'',resolved:false,month:row.month,amountText:''}
}

const expenseCategories=[
  [/^(energia|agua|internet|gas)(?:$|[ -])/, 'Serviços da casa'],
  [/^(condominio|aluguel|iptu)(?:$|[ -])/, 'Moradia'],
  [/^(plano de saude|farmacia)(?:$|[ -])/, 'Saúde'],
  [/^(volei|academia)(?:$|[ -])/, 'Esporte'],
  [/^(cartao(?: de credito)?|fatura do cartao)(?:$|[ -])/, 'Cartão'],
  [/^(estacionamento|combustivel|gasolina|uber|ipva|seguro (?:do )?carro)(?:$|[ -])/, 'Transporte'],
  [/^(supermercado|mercado|feira)(?:$|[ -])/, 'Mercado'],
  [/^(restaurante|almoco|jantar|ifood|lanche)(?:$|[ -])/, 'Alimentação'],
  [/^(escola|faculdade|curso|material escolar)(?:$|[ -])/, 'Educação'],
  [/^(cinema|teatro|streaming)(?:$|[ -])/, 'Lazer'],
]

const categoryKey=(row,type=row.type)=>type+'|'+normalize(row.name)

export function knownWorkbookCategories(rules,entries){
  const known=new Map()
  for(const row of [...rules,...entries]){
    if(!categories.includes(row.category)||[uncategorized,'Outros'].includes(row.category))continue
    const key=categoryKey(row)
    if(!known.has(key))known.set(key,row.category)
    else if(known.get(key)!==row.category)known.set(key,'')
  }
  return known
}

export function suggestedCategory(row,type=row.type,known) {
  const existing=known?.get(categoryKey(row,type))
  if(existing)return existing
  if(type==='Receita'&&row.type==='Receita')return 'Renda'
  if(type==='Transferência'&&row.type==='Transferência')return 'Reservas e transferências'
  if(type!=='Despesa')return ''
  const name=normalize(row.name)
  return expenseCategories.find(([pattern])=>pattern.test(name))?.[1]||''
}

export function needsFinancialReview(row,block,type=row.type){
  return row.duplicate||!!row.amountMismatch||
    block.flags.includes('Competência difere do ano da aba')||
    (type==='Transferência'&&row.type==='Transferência')
}

function exclusionReason(row){
  if(row.amount==null)return 'Valor unitário ausente ou inválido'
  if(!row.month)return 'Competência ausente ou ambígua'
  if(row.flags.includes('Possível duplicidade na competência'))return 'Possível duplicidade com os mesmos campos financeiros'
  if(row.duplicate)return 'Competência repetida em outro bloco'
  return 'Excluído da seleção'
}

function provenance(row,block,settings) {
  const items=[]
  if(row.movementRole)items.push('Classificação sugerida pela descrição: '+row.movementRole+'.')
  if(row.contractTotal!=null) items.push('Valor total histórico: '+row.contractTotal+' centavos.')
  if(row.splitCandidate)items.push(`Possível rateio na origem: total ${row.splitCandidate.gross}, parte registrada ${row.splitCandidate.personal} centavos. Decisão: ${settings.rateio}.`)
  if(row.components?.length)items.push('Componentes da receita, em centavos: '+row.components.map(term=>`${term.expression} → ${term.cents}`).join('; ')+'.')
  if(row.evidence.length)items.push('Fórmulas originais: '+row.evidence.map(cell=>`${cell.address} =${cell.formula} (cache: ${cell.value??'ausente'})`).join('; ')+'.')
  if(row.sourceDetails?.status)items.push('Status na origem: '+row.sourceDetails.status+'.')
  if(row.sourceDetails?.due&&!row.due)items.push('Vencimento na origem: '+row.sourceDetails.due+'.')
  if(row.sourceDetails?.installments&&row.installments==null)items.push('Total de parcelas na origem: '+row.sourceDetails.installments+'.')
  if(row.sourceDetails?.paid&&row.paidInstallments==null)items.push('Parcelas pagas na origem: '+row.sourceDetails.paid+'.')
  if(row.sourceDetails?.total&&row.contractTotal==null)items.push('Valor total na origem: '+row.sourceDetails.total+'.')
  if(settings.month!==row.month)items.push('Competência original: '+(row.month||'não identificada')+'.')
  if(settings.amountText.trim())items.push('Valor unitário original em centavos: '+(row.amount??'não identificado')+'.')
  if(settings.type!==row.type)items.push('Natureza revisada: '+row.type+' → '+settings.type+'.')
  if(row.flags.length)items.push('Conferência: '+row.flags.join('; ')+'.')
  if(block.formulas.length)items.push('Competência na origem: '+block.sheet+' · linha '+block.header+'.')
  return [row.note,...items].filter(Boolean).join('\n')
}

export function prepareReviewedWorkbook(analysis,edits,defaults,members,existing=[],known) {
  const actorIds=new Set(members.map(member=>typeof member==='string'?member:member.user_id))
  const entries=[], issues=[], closings=[], scopes=new Map(), pending=[], omitted=[], duplicates=[]
  const exclusionReasons=new Map()
  const sources=new Set(), legacy=new Set()
  for(const row of existing){
    if(row.source)sources.add(normalize(row.source.replaceAll("'","")))
    if(row.legacyRef)legacy.add(row.legacyRef)
    if(row.id)legacy.add(row.id)
  }
  for(const block of analysis.blocks){
    for(const row of block.records){
      const settings={...baseEdit(row),...edits[row.id]}
      if(!settings.include){
        omitted.push(row.id)
        const reason=exclusionReason(row)
        exclusionReasons.set(reason,(exclusionReasons.get(reason)||0)+1)
        continue
      }
      if(sources.has(normalize(row.source))||legacy.has(row.id)){duplicates.push(row.id);continue}
      if(row.division&&!settings.rateio)settings.rateio='as-recorded'
      const local=[]
      const scope=settings.scope||defaults.scope
      const owner=settings.responsibleId||defaults.responsibleId
      const category=settings.category||suggestedCategory(row,settings.type,known)||uncategorized
      const amount=settings.amountText.trim()?parseAmount(settings.amountText):row.amount
      if(!['personal','shared'].includes(scope))local.push('Escopo não confirmado')
      if(!actorIds.has(owner))local.push('Responsável não confirmado')
      if(!categories.includes(category))local.push('Categoria não confirmada')
      if(!['Receita','Despesa','Transferência'].includes(settings.type))local.push('Natureza inválida')
      if(!monthValid(settings.month))local.push('Competência inválida')
      if(!Number.isSafeInteger(amount))local.push('Valor inválido')
      if(settings.rateio==='confirm'&&(!row.splitCandidate||settings.type!=='Despesa'||amount!==row.amount))local.push('Confirmação exige a despesa e a parte originais')
      if(settings.rateio==='confirm'&&(!actorIds.has(settings.participantId)||settings.participantId===owner))local.push('Confirme a outra pessoa do rateio')
      const note=provenance(row,block,settings)
      if(note.length>5000)local.push('Evidência excede o limite de observação do banco')
      if(row.name.length>150)local.push('Descrição excede o limite do banco')
      if(local.length){pending.push({id:row.id,source:row.source,reason:local.join(' · ')});continue}
      const split=settings.rateio==='confirm'
        ? {mode:'fixed',cents:row.splitCandidate.gross-amount}:undefined
      const review=!settings.resolved&&needsFinancialReview(row,block,settings.type)
      entries.push({id:row.id,source:row.source,name:row.name,type:settings.type,category,amount:split?row.splitCandidate.gross:amount,
        month:settings.month,due:row.due,status:row.status,note,review,scope,responsibleId:owner,
        installments:row.installments??null,paidInstallments:row.paidInstallments??null,split,splitParticipantId:split?settings.participantId:null})
      scopes.set('entries:'+row.id,{scope,responsibleId:owner})
    }
    if(monthValid(block.month)&&Number.isSafeInteger(block.sourceBalance)){
      const source=`${block.sheet}!Linha ${block.header}`
      closings.push({legacyRef:`controle-contas:fechamento:${normalize(block.sheet)}:${block.header}`,
        month:block.month,source,reportedBalance:block.sourceBalance})
    }
    if(defaults.includeIssues&&monthValid(block.month)&&block.flags.length){
      const [year,month]=block.month.split('-').map(Number)
      issues.push([year,month,`${block.sheet}!Linha ${block.header}`,block.flags.join('; ')])
    }
  }
  return {
    data:{...emptyState(),entries,issues,closings},
    mapping:{requireEntries:true,scope:'preserve',responsible:'preserve',participant:'preserve',payer:'',includeIssues:defaults.includeIssues,
      overrides:Object.fromEntries(scopes)},
    pending,omitted,duplicates,exclusions:[...exclusionReasons]
  }
}

const columns=[
  ['records','Registros'],['income','Receitas (centavos)'],['expenses','Despesas (centavos)'],
  ['transfers','Transferências e aportes sugeridos (centavos)'],['contributions','Aportes sugeridos incluídos nas transferências (centavos)'],['outflows','Saídas da planilha apuradas (centavos)'],
  ['balance','Saldo calculado (centavos)'],['sourceIncome','Receita na planilha (centavos)'],
  ['sourceExpense','Total de saídas na planilha (centavos)'],['sourceBalance','Saldo na planilha (centavos)'],
  ['incomeDifference','Diferença receitas (centavos)'],['expenseDifference','Diferença saídas (centavos)'],
  ['balanceDifference','Diferença saldo (centavos)'],['ambiguous','Registros a revisar'],['duplicates','Possíveis duplicidades'],
  ['uninterpreted','Fórmulas não interpretadas']
]
export function reconciliationRows(analysis,edits){
  return analysis.blocks.map(block=>({block,...reconcile(block,edits)}))
}
const csvCell=value=>{
  const text=String(value??'')
  const safe=typeof value==='string'&&/^\s*[=+\-@\t\r]/.test(text)?"'"+text:text
  return '"'+safe.replaceAll('"','""')+'"'
}
export function workbookReportCsv(analysis,edits){
  const rows=reconciliationRows(analysis,edits)
  const byYear=new Map()
  for(const row of rows){
    const year=row.block.year
    const list=byYear.get(year)||[]
    list.push(row);byYear.set(year,list)
  }
  const summary=[['Ano da aba','Competência','Aba','Linha do cabeçalho',...columns.map(([,title])=>title),'Observações']]
  for(const [year,group] of byYear){
    for(const row of group){
      const {block}=row
      summary.push([block.year,block.month,block.sheet,block.header,...columns.map(([key])=>row[key]),block.flags.join(' · ')])
    }
    const totals=columns.map(([key])=>group.some(row=>row[key]==null)?null:group.reduce((sum,row)=>sum+row[key],0))
    summary.push([year,'Subtotal anual','',null,...totals,'Soma dos blocos, incluindo competências repetidas para revisão.'])
  }
  return '\uFEFF'+summary.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n'
}
