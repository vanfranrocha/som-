<script setup>
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { useFinanceStore } from '../stores/finance.js'
import { brl, categories, dateLabel, monthLabel, types } from '../utils/finance.js'
import { baseEdit, knownWorkbookCategories, prepareReviewedWorkbook, reconciliationRows, suggestedCategory, workbookReportCsv } from '../services/xlsx/review.js'
import { readLocalWorkbook } from '../services/xlsx/localReader.js'
import PanelHead from './PanelHead.vue'

const store=useFinanceStore()
const modal=ref(null), step=ref(1), authorized=ref(false), filename=ref(''), details=ref(false)
const upload=ref(null), exportLink=ref(null), analysis=shallowRef(null)
const busy=ref(false), error=ref(''), report=ref(null), selected=ref('')
const edits=reactive({})
const defaults=reactive({scope:'personal',responsibleId:'',includeIssues:false})
let controller
const recordCount=computed(()=>analysis.value?.blocks.reduce((count,block)=>count+block.records.length,0)||0)
const period=computed(()=>{
  const months=analysis.value?.blocks.map(block=>block.month).filter(Boolean).sort()||[]
  if(!months.length)return 'Competência não identificada'
  return months[0]===months.at(-1)?monthLabel(months[0]):monthLabel(months[0])+' a '+monthLabel(months.at(-1))
})
const blockKey=block=>block.sheet+':'+block.header
const block=computed(()=>analysis.value?.blocks.find(item=>blockKey(item)===selected.value))
const reports=computed(()=>analysis.value?reconciliationRows(analysis.value,edits):[])
const knownCategories=computed(()=>knownWorkbookCategories(store.data.rules,store.data.entries))
const prepared=computed(()=>analysis.value?prepareReviewedWorkbook(analysis.value,edits,defaults,store.members,store.importSources,knownCategories.value):null)
const preview=computed(()=>prepared.value?store.inspectImport(prepared.value.data,prepared.value.mapping):null)
const entryCount=computed(()=>preview.value?.batch.entries.length||0)
const issueCount=computed(()=>preview.value?.batch.issues.length||0)
const reviewingCount=computed(()=>preview.value?.batch.entries.filter(row=>row.review).length||0)
const fileInconsistencies=computed(()=>reviewingCount.value+(prepared.value?.omitted.length||0)+(prepared.value?.pending.length||0))
const closingCount=computed(()=>preview.value?.batch.closings?.length||0)
const canReview=computed(()=>entryCount.value>0||closingCount.value>0&&prepared.value?.duplicates.length>0&&
  store.members.some(member=>member.user_id===defaults.responsibleId))
const hasPending=computed(()=>prepared.value?.pending.length||0)
function clear(){
  step.value=1
  authorized.value=false
  details.value=false
  filename.value=''
  controller?.abort()
  controller=null
  analysis.value=null
  busy.value=false
  report.value=null
  error.value=''
  selected.value=''
  for(const key of Object.keys(edits))delete edits[key]
  Object.assign(defaults,{scope:'personal',responsibleId:store.userId||'',includeIssues:false})
}
watch(()=>store.household,()=>{
  clear()
  modal.value?.close()
},{flush:'sync'})
function close(){
  if(store.updating)return
  clear()
  modal.value?.close()
}
onBeforeUnmount(()=>controller?.abort())
async function load(event){
  const file=event.target.files?.[0]
  event.target.value=''
  if(!file)return
  clear()
  const request=new AbortController()
  controller=request
  busy.value=true
  try{
    const result=await readLocalWorkbook(file,request.signal)
    if(controller!==request)return
    for(const item of result.blocks)for(const row of item.records)edits[row.id]=baseEdit(row)
    analysis.value=result
    filename.value=file.name
    if(!result.blocks.length){
      error.value='Nenhum bloco mensal reconhecido no arquivo.'
      return
    }
    selected.value=blockKey(result.blocks[0])
    step.value=2
  }catch(issue){
    if(controller===request&&issue.name!=='AbortError')error.value='Não foi possível analisar o XLSX. Confira o formato ou o tamanho do arquivo.'
  }finally{if(controller===request){controller=null;busy.value=false}}
}
function csv(){
  const file=new Blob([workbookReportCsv(analysis.value,edits)],{type:'text/csv;charset=utf-8'})
  const url=URL.createObjectURL(file)
  exportLink.value.href=url
  exportLink.value.click()
  setTimeout(()=>URL.revokeObjectURL(url),3000)
}
async function send(){
  if(step.value!==3||!authorized.value||!canReview.value||store.updating)return
  const snapshot=prepared.value
  const family=store.household
  error.value=''
  const skipped=preview.value.counts.skipped+snapshot.duplicates.length
  const pending=snapshot.pending.length
  const locallyRejected=preview.value.counts.rejected
  const result=await store.importBackup(snapshot.data,snapshot.mapping)
  if(family!==store.household)return
  if(result.ok){
    report.value={imported:result.result.imported,skipped:result.result.skipped+skipped,rejected:result.result.rejected+locallyRejected,pending,excluded:snapshot.omitted.length,visible:result.visibleEntries,closings:result.result.closings_imported||0,review:result.reviewEntries,month:result.importedMonth}
    step.value=4
  }else error.value=result.error
}
const showCents=value=>value==null?'—':brl(value)
</script>

<template>
  <section class="box">
    <PanelHead title="Importar Controle de Contas" subtitle="Planilha XLSX · revisão antes do envio"/>
    <div class="body-copy">
      <p>Revise as competências e os lançamentos da planilha antes de importar.</p>
      <button type="button" class="primary" @click="modal.showModal()">Importar XLSX</button>
    </div>
    <Teleport to="body">
      <dialog ref="modal" class="xlsx-modal" aria-labelledby="xlsx-title" @cancel.prevent="close">
        <header class="sheet-head">
          <div><small>Etapa {{ step }} de 4</small><h2 id="xlsx-title">{{ ['Selecionar planilha', 'Revisar lançamentos', 'Confirmar envio', 'Resultado'][step-1] }}</h2></div>
          <button type="button" class="icon" aria-label="Fechar importação" :disabled="store.updating" @click="close">×</button>
        </header>
        <div class="xlsx-modal-body">
          <input ref="upload" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden @change="load">
          <a ref="exportLink" download="controle-de-contas-reconciliacao.csv" hidden></a>
          <p v-if="error" class="danger" role="alert">{{ error }}</p>
          <template v-if="step===1">
            <p>O arquivo é analisado neste navegador. As abas complementares aparecem no inventário.</p>
            <button type="button" class="primary" :disabled="busy||store.updating" @click="upload.click()">Selecionar XLSX</button>
            <p v-if="busy" role="status">Analisando as abas localmente…</p>
          </template>
          <div v-else-if="step===2 && analysis" class="xlsx-preview">
            <dl>
              <dt>Arquivo</dt><dd>{{ filename }}</dd>
              <dt>Período histórico</dt><dd>{{ period }}</dd>
              <dt>Lançamentos encontrados</dt><dd>{{ recordCount }}</dd>
            </dl>
            <div class="filters mapping-table">
              <label>Responsável padrão<select v-model="defaults.responsibleId">
                <option value="">Selecionar responsável</option>
                <option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name || 'Integrante' }}{{ member.user_id===store.userId?' (você)':'' }}</option>
              </select></label>
              <label>Visibilidade padrão<select v-model="defaults.scope">
                <option value="personal">Individual, só eu</option>
                <option value="shared">Compartilhada com a família</option>
              </select></label>
            </div>
            <p role="status">{{ entryCount-reviewingCount }} válidos para os totais · {{ fileInconsistencies }} a conferir ou fora da seleção<span v-if="prepared.duplicates.length"> · {{ prepared.duplicates.length }} já importados</span></p>
            <button type="button" :aria-expanded="details" @click="details=!details">{{ details?'Ocultar revisão detalhada':'Ver revisão detalhada' }}</button>
            <div v-if="details" class="xlsx-details">
              <p>As categorias são sugeridas pela descrição. Onde não há correspondência, será usada a categoria Sem categoria. As divisões conservam o valor registrado.</p>
              <ul v-if="prepared.exclusions.length">
                <li v-for="[reason,count] in prepared.exclusions" :key="reason">{{ count }} · {{ reason }}</li>
              </ul>
              <button type="button" @click="csv">Baixar relatório por ano e mês</button>
              <label class="check"><input v-model="defaults.includeIssues" type="checkbox"> Enviar também as ocorrências de origem</label>
        <details>
          <summary>Inventário de abas</summary>
          <div class="table-scroll"><table><thead><tr><th>Aba</th><th>Linhas</th><th>Fórmulas</th><th>Sem cache</th><th>Erros</th><th>Tratamento</th></tr></thead>
            <tbody><tr v-for="sheet in analysis.sheets" :key="sheet.name"><td>{{ sheet.name }}</td><td>{{ sheet.rows }}</td><td>{{ sheet.formulas }}</td><td>{{ sheet.cacheMissing }}</td><td>{{ sheet.errors }}</td><td>{{ sheet.assessment }}</td></tr></tbody>
          </table></div>
        </details>
        <details>
          <summary>Conciliação por ano e competência</summary>
          <p>As saídas comparadas incluem despesas e transferências. O relatório conserva o valor unitário registrado, inclusive quando a conta já estava dividida. Blocos repetidos aparecem separadamente.</p>
          <div class="table-scroll"><table>
            <thead><tr><th>Competência</th><th>Registros</th><th>Receitas</th><th>Receitas na planilha</th><th>Despesas</th><th>Transferências</th><th>Saídas na planilha</th><th>Saldo calculado</th><th>Saldo registrado</th><th>Diferença saldo</th><th>Revisão</th><th>Duplicidades</th><th>Fórmulas pendentes</th></tr></thead>
            <tbody><tr v-for="item in reports" :key="blockKey(item.block)">
              <td>{{ item.block.month ? monthLabel(item.block.month) : 'Competência indefinida' }}<small>{{ item.block.sheet }} · linha {{ item.block.header }}</small></td>
              <td>{{ item.records }}</td><td>{{ showCents(item.income) }}</td><td>{{ showCents(item.sourceIncome) }}</td><td>{{ showCents(item.expenses) }}</td>
              <td>{{ showCents(item.transfers) }}</td><td>{{ showCents(item.sourceExpense) }}</td><td>{{ showCents(item.balance) }}</td>
              <td>{{ showCents(item.sourceBalance) }}</td><td>{{ showCents(item.balanceDifference) }}</td>
              <td>{{ item.ambiguous }}</td><td>{{ item.duplicates }}</td><td>{{ item.uninterpreted }}</td>
            </tr></tbody>
          </table></div>
        </details>

        <div class="filters mapping-table">
          <label>Competência para revisar<select v-model="selected">
            <option v-for="item in analysis.blocks" :key="blockKey(item)" :value="blockKey(item)">{{ item.month ? monthLabel(item.month) : 'Competência indefinida' }} · {{ item.sheet }} · linha {{ item.header }}</option>
          </select></label>
        </div>
        <template v-if="block">
          <ul v-if="block.flags.length" class="xlsx-flags"><li v-for="flag in block.flags" :key="flag">{{ flag }}</li></ul>
          <div class="table-scroll xlsx-review"><table>
            <thead><tr><th>Incluir</th><th>Lançamento na origem</th><th>Unidade e revisão</th><th>Tipo e categoria</th><th>Escopo e responsável</th><th>Rateio</th></tr></thead>
            <tbody><tr v-for="row in block.records" :key="row.id">
              <td><input v-model="edits[row.id].include" type="checkbox" :aria-label="'Incluir '+row.source"></td>
              <td><strong>{{ row.name }}</strong><small v-if="row.movementRole">{{ row.movementRole }}</small><small>{{ row.source }} · {{ row.status }} · {{ dateLabel(row.due) }}</small>
                <small v-if="row.note">{{ row.note }}</small>
                <details v-if="row.evidence.length||row.contractTotal!=null" class="xlsx-evidence">
                  <summary>Evidência original</summary><p v-if="row.contractTotal!=null">Valor total histórico {{ showCents(row.contractTotal) }} · {{ row.paidInstallments??'—' }}/{{ row.installments??'—' }} parcelas</p>
                  <ul><li v-for="cell in row.evidence" :key="cell.address">{{ cell.address }} ={{ cell.formula }}</li></ul>
                  <ul v-if="row.components?.length"><li v-for="(term,index) in row.components" :key="index">{{ term.expression }} · {{ showCents(term.cents) }}</li></ul>
                </details>
              </td>
              <td><strong>{{ showCents(row.amount) }}</strong>
                <label v-if="row.amount==null">Valor confirmado (R$)<input v-model="edits[row.id].amountText" inputmode="decimal" :aria-label="'Valor confirmado '+row.source"></label>
                <label v-if="!row.month">Competência confirmada<input v-model="edits[row.id].month" type="month"></label>
                <ul v-if="row.flags.length" class="xlsx-flags"><li v-for="flag in row.flags" :key="flag">{{ flag }}</li></ul>
                <label v-if="row.flags.length" class="check"><input v-model="edits[row.id].resolved" type="checkbox"> Revisado</label>
              </td>
              <td><label>Natureza<select v-model="edits[row.id].type"><option v-for="type in types" :key="type">{{ type }}</option></select></label>
                <label>Categoria<select v-model="edits[row.id].category"><option value="">Automática · {{ suggestedCategory(row,edits[row.id].type,knownCategories) || "Sem categoria" }}</option><option v-for="item in categories" :key="item">{{ item }}</option></select></label></td>
              <td><label>Escopo<select v-model="edits[row.id].scope"><option value="">Usar padrão confirmado</option><option value="personal">Individual</option><option value="shared">Compartilhado</option></select></label>
                <label>Responsável<select v-model="edits[row.id].responsibleId"><option value="">Usar padrão confirmado</option><option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name }}</option></select></label></td>
              <td v-if="row.division"><small v-if="row.splitCandidate">Total {{ showCents(row.splitCandidate.gross) }} · parte {{ showCents(row.splitCandidate.personal) }}</small>
                <label>Divisão da fórmula<select v-model="edits[row.id].rateio"><option value="as-recorded">Manter como registrado</option><option v-if="row.splitCandidate" value="confirm">Confirmar rateio</option></select></label>
                <label v-if="edits[row.id].rateio==='confirm'">Outra pessoa<select v-model="edits[row.id].participantId"><option value="">Confirmar</option><option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name }}</option></select></label>
              </td><td v-else>—</td>
            </tr></tbody>
          </table></div>
        </template>
        <p>{{ entryCount }} lançamentos elegíveis · {{ issueCount }} ocorrências complementares · {{ prepared.duplicates.length+preview.counts.skipped }} já encontrados · {{ prepared.omitted.length }} excluídos da seleção · {{ hasPending+preview.counts.rejected }} pendentes</p>
        <p v-if="!canReview" class="notice warn" role="status">Nenhum lançamento pronto. Confira o responsável e a seleção no detalhamento.</p>
        <details v-if="hasPending"><summary>Pendências da seleção</summary><ul class="xlsx-flags"><li v-for="item in prepared.pending" :key="item.id">{{ item.source }} · {{ item.reason }}</li></ul></details>
            </div>
          </div>
          <template v-else-if="step===3">
            <p><strong>{{ entryCount }} lançamentos e {{ issueCount }} ocorrências</strong> serão enviados à família atual.</p>
            <p v-if="closingCount">{{ closingCount }} fechamentos informados serão guardados como individuais, com os valores originais.</p>
            <p v-if="preview.batch.entries.some(row=>row.review)">Lançamentos em revisão ficam na listagem e entram nos totais após a conferência.</p>
            <p>{{ prepared.duplicates.length+preview.counts.skipped }} já encontrados · {{ prepared.omitted.length }} excluídos · {{ hasPending+preview.counts.rejected }} pendentes</p>
            <p>Responsável padrão: {{ store.memberName(defaults.responsibleId) || 'Integrante' }} · {{ defaults.scope==='personal'?'Individual':'Compartilhada com a família' }}</p>
            <label class="check"><input v-model="authorized" type="checkbox" :disabled="store.updating"> Confirmo o responsável, a visibilidade e o envio dos lançamentos selecionados.</label>
          </template>
          <div v-else-if="report" class="notice" role="status">
            <p v-if="report.visible===null">O servidor respondeu ao envio. A consulta de confirmação falhou. Atualize os dados antes de tentar novamente.</p>
            <p v-else-if="!report.visible && !report.closings">Nenhum lançamento deste envio foi encontrado na consulta da família.</p>
            <p v-else-if="report.visible">{{ report.visible }} lançamentos consultáveis na família · competência selecionada {{ monthLabel(report.month) }}</p>
            <p v-if="report.closings">{{ report.closings }} fechamentos históricos preservados.</p>
            <p v-if="report.review">{{ report.review }} lançamentos em revisão, fora dos totais até a conferência.</p>
            <p>{{ report.imported }} gravados no total, incluindo ocorrências · {{ report.skipped }} ignorados · {{ report.excluded }} fora da seleção · {{ report.rejected }} rejeitados · {{ report.pending }} pendentes de revisão</p>
            <div v-if="report.visible || report.closings" class="cluster">
              <RouterLink :to="{name:'transactions',query:{period:'all'}}" @click="close">Ver lançamentos</RouterLink>
              <RouterLink :to="{name:'dashboard'}" @click="close">Abrir painel</RouterLink>
            </div>
          </div>
        </div>
        <footer v-if="step>1" class="sheet-foot">
          <template v-if="step===2">
            <button type="button" @click="clear">Trocar arquivo</button>
            <button type="button" class="primary" :disabled="!canReview||store.updating" @click="authorized=false;step=3">Revisar e confirmar importação</button>
          </template>
          <template v-else-if="step===3">
            <button type="button" :disabled="store.updating" @click="step=2">Voltar</button>
            <button type="button" class="primary" :disabled="!authorized||!canReview||store.updating" @click="send">{{ store.updating ? 'Enviando…' : 'Confirmar importação' }}</button>
          </template>
          <button v-else type="button" class="primary" @click="close">Concluir</button>
        </footer>
      </dialog>
    </Teleport>
  </section>
</template>
