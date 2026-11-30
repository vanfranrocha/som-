import { read, utils } from 'xlsx'
import { inspectFormula, additionTerms } from './formulas.js'
import { monthValid, dayValid } from '../../utils/finance.js'

const normalize = value => String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ')
const noValue = value => value==null || /^[\s–—-]*$/.test(String(value))
const money = value => {
  if(!Number.isFinite(value))return null
  const scaled=Math.abs(value)*100
  const cents=Math.round(scaled+Number.EPSILON*scaled)*Math.sign(value)
  return Number.isSafeInteger(cents)?cents: null
}
const months=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro']
const aliases = {
  name:['empresa ou pessoa','descricao','conta'],
  unit:['valor unit.','valor unit','valor unitario'],
  installments:['total parcelas','total de parcelas'],
  paid:['parcelas pagas'],
  total:['valor total'],
  due:['vencimento'],
  status:['status','situacao'],
  note:['obs','obs.','observacoes']
}
const subtotal = label => /^(total|subtotais|subtotal|total\s+(de\s+)?(despesas|gastos|saidas))$/.test(label)
const incomeLabels = new Set(['salario','outras receitas'])
const statuses = new Map([['pago','Pago'],['paga','Pago'],['recebido','Recebido'],['pendente','Pendente'],['nao pago','Pendente'],['nao paga','Pendente'],['em aberto','Pendente'],['sem registro','Sem registro']])

const complement = new Map([
  ['respostas ao formulario 1','Respostas de formulário. Fonte complementar, excluída da importação.'],
  ['controle academia','Registro de treinos e acompanhamento. Excluído da importação.'],
  ['poupanca','Acompanhamento de depósitos e saldos. Os aportes podem coincidir com os registros anuais.'],
  ['ape vida mar','Financiamento, gastos e projeções do imóvel. Pode referenciar as abas anuais.'],
  ['valor repassado carro','Repasses, gastos e simulações de compra. A classificação exige conciliação separada.'],
  ['planejamento viagem','Estimativas e planejamento de viagem.'],
  ['volei gyn','Controle de jogos e resultados.'],
  ['tabela valores','Tabela de custos e referências de preço.'],
  ['pagina26','Referência de valores de diárias.']
])
const pad = n=>String(n).padStart(2,'0')
export function excelDate(cell,date1904) {
  if (!cell||cell.t==='e'||noValue(cell.v))return ''
  if (typeof cell.v==='number') {
    if (!Number.isFinite(cell.v)||cell.v<(date1904?0:60)||cell.v>110000)return ''
    const base=Date.UTC(date1904?1904:1899,date1904?0:11,date1904?1:30)
    return new Date(base+Math.floor(cell.v)*86400000).toISOString().slice(0,10)
  }
  const text=String(cell.v).trim()
  const br=text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
  if(br){
    const date=`${br[3]}-${pad(br[2])}-${pad(br[1])}`
    return dayValid(date)?date:''
  }
  return dayValid(text)?text:''
}
function competence(cell,date1904,year) {
  const date=excelDate(cell,date1904)
  if(date)return date.slice(0,7)
  const text=normalize(cell?.v)
  const short=text.match(/(?:^|\b)(0?[1-9]|1[0-2])\s*\/\s*((?:19|20|21)\d{2})$/)
  if(short)return `${short[2]}-${pad(short[1])}`
  const month=months.findIndex(item=>text===item||new RegExp(`^${item} (?:de )?${year}$`).test(text))
  return month===-1?'':`${year}-${pad(month+1)}`
}
function parsedNumber(cell){
  if(!cell||cell.t==='e'||noValue(cell.v))return null
  if(typeof cell.v==='number')return Number.isFinite(cell.v)?cell.v:null
  const text=String(cell.v).trim().replace(/^R\$\s*/,'')
  if(!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(text))return null
  const value=Number(text.replace(/\./g,'').replace(',','.'))
  return Number.isFinite(value)?value:null
}
const cellMoney=cell=>parsedNumber(cell)==null?null:money(parsedNumber(cell))
function rowMap(sheet){
  const rows=new Map()
  for(const address of Object.keys(sheet)){
    if(!/^[A-Z]{1,3}\d+$/.test(address))continue
    const cell=sheet[address]
    if(cell?.v==null&&!cell?.f)continue
    const {r,c}=utils.decode_cell(address)
    let row=rows.get(r)
    if(!row){row=new Map();rows.set(r,row)}
    row.set(c,{...cell,address})
  }
  return [...rows].sort((a,b)=>a[0]-b[0])
}
function labeled(row, predicate) {
  return [...(row||[])].find(([,cell])=>predicate(normalize(cell.v)))
}
const valueAfter=(row, predicate)=> {
  const match=labeled(row,predicate)
  return match?row.get(match[0]+1):undefined
}
function header(row) {
  const columns={}
  for(const [col,cell] of row){
    for(const [field,known] of Object.entries(aliases))if(known.includes(normalize(cell.v)))columns[field]=col
  }
  return columns.name!=null&&columns.unit!=null?columns:null
}
function formulaNote(cell,sheet,flags) {
  if(!cell)return null
  if(cell.t==='e'){flags.push('Célula com erro na planilha');return null}
  if(!cell.f)return null
  const tree=inspectFormula(cell.f,key=>sheet[key])
  if(!tree)flags.push('Fórmula não interpretada: '+cell.address)
  else if(cell.t==='n'&&money(tree.value)!==cellMoney(cell))flags.push('Fórmula diverge do cache: '+cell.address)
  if(cell.v==null)flags.push('Fórmula sem valor em cache: '+cell.address)
  return tree
}
const evidenceOf = cells => cells.filter(cell=>cell?.f).map(cell=>({address:cell.address,formula:cell.f,value:cell.v??null}))
function classify(name) {
  const label=normalize(name)
  if (/^(poupanca|investimento pessoal|aporte(?: .+)?)$/.test(label))return {type:'Transferência',movementRole:'Possível aporte ou reserva',hint:'Descrição sugere aporte ou reserva. Confirme a natureza.'}
  if(label==='resgate de investimento')return {type:'Transferência',movementRole:'Possível resgate',hint:'Descrição sugere resgate. Confirme a natureza.'}
  if (/^(conta conjunta|transferencia(?: .+)?)$/.test(label))return {type:'Transferência',hint:'Descrição sugere transferência. Confirme a natureza.'}
  return {type:'Despesa'}
}
function incomeRecord(label,cell,block,sheet) {
  if(!cell||(!cell.f&&cell.t!=='e'&&noValue(cell.v)))return null
  const flags=[]
  const tree=formulaNote(cell,sheet,flags)
  const amount=cellMoney(cell)
  if(amount==null)flags.push('Receita sem valor numérico')
  if(amount===0&&!flags.length&&!cell.f)return null
  const terms=additionTerms(tree)
  const componentList=terms.length>1?terms.map(term=>({expression:term.text,cents:money(term.value)})):[]
  return {id:sourceKey(block.sheet,cell.address),source:`${block.sheet}!${cell.address}`,name:label,type:'Receita',
    category:'Renda',amount,amountMismatch:!!tree&&cell.t==='n'&&money(tree.value)!==amount,month:block.month,due:'',status:'Sem registro',note:'',flags,
    evidence:evidenceOf([cell]),components:componentList}
}
function expenseRecord(row,cols,block,sheet,date1904) {
  const cells=Object.fromEntries(Object.entries(cols).map(([field,col])=>[field,row.get(col)]))
  const rawName=cells.name?.v
  const label=normalize(rawName)
  if(!label||subtotal(label)||incomeLabels.has(label)||/^saldo\b/.test(label))return null
  const relevant=[cells.unit,cells.total,cells.installments,cells.paid,cells.due,cells.status,cells.note]
  if(!relevant.some(cell=>cell&&(cell.f||cell.t==='e'||!noValue(cell.v))))return null
  const flags=[]
  const trees=new Map(relevant.filter(Boolean).map(cell=>[cell,formulaNote(cell,sheet,flags)]))
  const amount=cellMoney(cells.unit), contractTotal=cellMoney(cells.total)
  if(amount==null)flags.push('Valor unitário ausente ou inválido')
  const installments=parsedNumber(cells.installments),paidInstallments=parsedNumber(cells.paid)
  for(const [cell,value] of [[cells.installments,installments],[cells.paid,paidInstallments]]){
    if(cell&&!noValue(cell.v)&&(!Number.isInteger(value)||value<0||value>2147483647))flags.push('Parcelas inválidas: '+cell.address)
  }
  if(Number.isInteger(installments)&&installments>0&&Number.isInteger(paidInstallments)&&paidInstallments>installments)flags.push('Parcelas pagas excedem o total')
  // The installment amount and the historical contract total serve different purposes.
  if(amount!=null&&contractTotal!=null&&Number.isInteger(installments)&&installments>1&&Math.abs(money(parsedNumber(cells.unit)*installments)-contractTotal)>1)
    flags.push('Valor total histórico difere do valor unitário × parcelas')
  const due=excelDate(cells.due,date1904)
  if(!due&&!noValue(cells.due?.v))flags.push('Vencimento não interpretado')
  if(due&&block.month&&!due.startsWith(block.month+'-'))flags.push('Vencimento fora da competência')
  const statusText=normalize(cells.status?.v), status=statuses.get(statusText)||'Sem registro'
  if(statusText&&!noValue(statusText)&&!statuses.has(statusText))flags.push('Status não identificado')
  const {type,hint,movementRole}=classify(rawName)
  if(hint)flags.push(hint)
  const formula=trees.get(cells.unit)
  const candidate=formula?.op==='/'&&formula.right.value===2&&formula.left.value>0&&money(formula.value)===amount
    ? {gross:money(formula.left.value),personal:amount}:null
  const division=!!cells.unit?.f?.includes('/')
  if(division)flags.push(candidate?'Possível rateio por dois':'Divisão sem rateio verificável')
  const display=cell=>cell?.v==null?'':String(cell.t==='n'?(cell.w||cell.v):cell.v)
  return {id:sourceKey(block.sheet,cells.name.address),source:`${block.sheet}!${cells.name.address}`,name:String(rawName).trim(),
    type,category:'',amount,amountMismatch:!!formula&&cells.unit.t==='n'&&money(formula.value)!==amount,month:block.month,due,status,note:display(cells.note),flags,
    installments:Number.isInteger(installments)&&installments>=0&&installments<=2147483647?installments:null,
    paidInstallments:Number.isInteger(paidInstallments)&&paidInstallments>=0&&paidInstallments<=2147483647?paidInstallments:null,
    contractTotal,movementRole,splitCandidate:candidate?.gross>amount?candidate:null,division,
    sourceDetails:{status:display(cells.status),due:display(cells.due),total:display(cells.total),installments:display(cells.installments),paid:display(cells.paid)},
    evidence:evidenceOf([cells.name,...relevant])}
}
export const sourceKey=(sheet,address)=>`controle-contas:${normalize(sheet).replace(/\s/g,'-')}:${address}`
function readAnnual(name,sheet,rows,date1904,year) {
  const blocks=[]
  const headers=rows.map(([r,row],index)=>({r,index,cols:header(row)})).filter(item=>item.cols)
  for (const [j,h] of headers.entries()){
    const previous=rows.slice(Math.max(0,h.index-6),h.index)
    const income=previous.findLast(([,row])=>labeled(row,label=>incomeLabels.has(label)))
    const markers=previous.filter(([r])=>r>(income?.[0]??h.r-3))
      .flatMap(([,row])=>[...row.values()].map(cell=>competence(cell,date1904,year)).filter(monthValid))
    const month=[...new Set(markers)].length===1?markers[0]:''
    const block={sheet:name,year,month,header:h.r+1,records:[],flags:[],sourceIncome:null,sourceExpense:null,sourceBalance:null,formulas:[]}
    if(!month)block.flags.push('Competência ausente ou ambígua')
    else if(!month.startsWith(String(year)+'-'))block.flags.push('Competência difere do ano da aba')
    if(income){
      const [,row]=income
      for(const [key,label] of [['salario','Salário'],['outras receitas','Outras receitas']]){
        const record=incomeRecord(label,valueAfter(row,text=>text===key),block,sheet)
        if(record)block.records.push(record)
      }
      const total=valueAfter(row,text=>subtotal(text)||text==='total de receitas'||text==='total receitas')
      block.sourceIncome=cellMoney(total)
      formulaNote(total,sheet,block.flags)
      block.formulas.push(...evidenceOf([total]))
    } else block.flags.push('Bloco de receitas não reconhecido')
    const end=headers[j+1]?.index??rows.length
    let summary=false
    for(let index=h.index+1;index<end;index++){
      const [,row]=rows[index]
      const label=normalize(row.get(h.cols.name)?.v)
      if(incomeLabels.has(label)||[...row.values()].some(cell=>normalize(cell.v)==='outras receitas'))break
      if(subtotal(label)){
        const expense=row.get(h.cols.unit)
        const balance=valueAfter(row,text=>text==='saldo')
        block.sourceExpense=cellMoney(expense)
        block.sourceBalance=cellMoney(balance)
        for(const cell of [expense,balance])formulaNote(cell,sheet,block.flags)
        block.formulas.push(...evidenceOf([expense,balance]))
        summary=true
        break
      }
      const record=expenseRecord(row,h.cols,block,sheet,date1904)
      if(record)block.records.push(record)
    }
    if(!summary)block.flags.push('Fechamento mensal não encontrado')
    blocks.push(block)
  }
  return blocks
}
export function analyzeWorkbook(buffer) {
  const bytes=new Uint8Array(buffer,0,Math.min(4,buffer.byteLength))
  if(bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4)throw Error('Selecione um arquivo XLSX válido.')
  const workbook=read(buffer,{type:'array',cellFormula:true,cellDates:false,cellText:true,cellHTML:false,bookVBA:false})
  if(workbook.SheetNames.length>100)throw Error('O arquivo contém abas demais para análise.')
  const date1904=workbook.Workbook?.WBProps?.date1904===true
  const sheets=[], blocks=[]
  let cellCount=0
  for(const name of workbook.SheetNames){
    const sheet=workbook.Sheets[name]
    if(!sheet)continue
    const rows=rowMap(sheet), year=normalize(name).match(/^contas (\d{4})$/)?.[1]
    const cells=rows.flatMap(([,row])=>[...row.values()])
    cellCount+=cells.length
    if(cellCount>350000)throw Error('A planilha excede o limite de células do importador.')
    const formulas=cells.filter(cell=>cell.f)
    const annual=year?readAnnual(name,sheet,rows,date1904,year):[]
    blocks.push(...annual)
    sheets.push({name,annual:!!year,rows:rows.length,blocks:annual.length,formulas:formulas.length,
      cacheMissing:formulas.filter(cell=>cell.v==null).length,errors:cells.filter(cell=>cell.t==='e').length,
      assessment:year?'Blocos mensais elegíveis para revisão.':complement.get(normalize(name))||'Aba complementar. Importação automática desabilitada.'})
  }
  if(!blocks.length)throw Error('Nenhum bloco mensal reconhecido nas abas anuais.')
  const periods=new Map()
  for(const block of blocks){
    if(!block.month)continue
    const matches=periods.get(block.month)||[]
    matches.push(block)
    periods.set(block.month,matches)
  }
  for(const groups of periods.values()){
    const seen=new Map()
    for(const block of groups)for(const row of block.records){
      const key=JSON.stringify([normalize(row.name),row.amount,row.type,row.due,row.installments,row.paidInstallments])
      const matches=seen.get(key)||[]
      matches.push(row)
      seen.set(key,matches)
    }
    for(const group of seen.values())if(group.length>1)for(const row of group){row.duplicate=true;row.flags.push('Possível duplicidade na competência')}
    if(groups.length>1)for(const block of groups){
      block.flags.push('Competência aparece em mais de um bloco')
      for(const row of block.records)if(!row.duplicate){row.duplicate=true;row.flags.push('Competência repetida em outro bloco')}
    }
  }
  blocks.sort((a,b)=>(a.month||String(a.year)).localeCompare(b.month||String(b.year))||a.header-b.header)
  return {sheets,blocks}
}
