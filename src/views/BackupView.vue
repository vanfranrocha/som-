<script setup>
import { computed, ref, reactive } from 'vue'
import { useFinanceStore } from '../stores/finance.js'
import { availableLegacy, loadLegacy, parseImport, backupFile } from '../services/storage.js'
import { brl, monthLabel, summarize, today } from '../utils/finance.js'
import { historicalReviewReason } from '../services/financeBackup.js'
import PanelHead from '../components/PanelHead.vue'
import XlsxHistoryImport from '../components/XlsxHistoryImport.vue'
const store=useFinanceStore(), picker=ref(null), pending=ref(null), error=ref(''), exportLink=ref(null), report=ref(null)
const mapping=reactive({scope:'',responsible:'',participant:'',payer:'',includeIssues:true,overrides:{}})
let legacy=false
try { legacy=availableLegacy() } catch { /* Browser storage may be unavailable. */ }
const preview=computed(()=>pending.value&&store.inspectImport(pending.value.data,mapping))
const closingHistory=computed(()=>{
  const grouped=new Map()
  for(const entry of store.data.entries){
    const rows=grouped.get(entry.month)||[]
    rows.push(entry)
    grouped.set(entry.month,rows)
  }
  return [...store.data.closingRows].sort((a,b)=>b.month.localeCompare(a.month)||a.source.localeCompare(b.source)).map(row=>{
    const entries=grouped.get(row.month)||[]
    return {...row,calculated:entries.some(entry=>!entry.review)?summarize(entries,store.amountFor).result:null}
  })
})
const reviewIssues=computed(()=>store.data.issues.flatMap(([year,month,source,reason])=>{
  const review=historicalReviewReason(reason)
  return review?[[year,month,source,review]]:[]
}))
const reviewed=computed(()=>store.data.entries.filter(row=>row.review).length)
function resetPreview(){
  pending.value=null
  report.value=null
  error.value=''
  Object.assign(mapping,{scope:'',responsible:'',participant:'',payer:'',includeIssues:true,overrides:{}})
}
async function selectFile(event) {
  const file=event.target.files?.[0]
  event.target.value=''
  if(!file)return
  resetPreview()
  try {
    if(file.size>12_000_000)throw new Error('Arquivo acima de 12 MB.')
    pending.value=parseImport(await file.text())
  } catch { error.value='Selecione um backup JSON válido ou o arquivo original dados.js com até 12 MB.' }
}
function selectLegacy() {
  resetPreview()
  try { pending.value={data:loadLegacy(),historyOnly:false} }
  catch { error.value='O armazenamento antigo está indisponível ou inválido. Use um backup exportado pela versão original.' }
}
const candidates=computed(()=>pending.value?[
  ...pending.value.data.entries.map(row=>({...row,group:'entries'})),
  ...pending.value.data.rules.map(row=>({...row,group:'rules'}))
]:[])
const choices=ref('')
const chosen=computed(()=>candidates.value.find(row=>row.group+':'+row.id===choices.value))
function override(field,value){
  if(!chosen.value)return
  const id=chosen.value.group+':'+chosen.value.id
  const row={...mapping.overrides[id]}
  if(value)row[field]=value
  else delete row[field]
  mapping.overrides[id]=row
}
async function confirmImport() {
  if(!pending.value||!preview.value?.counts.planned)return
  if(!window.confirm('Gravar apenas os registros elegíveis no ambiente atual? Registros já existentes serão preservados.'))return
  const counts=preview.value.counts
  const result=await store.importBackup(pending.value.data,mapping)
  if(result.ok){
    report.value={imported:result.result.imported,skipped:result.result.skipped+counts.skipped,rejected:result.result.rejected+counts.rejected}
    pending.value=null
  } else error.value=result.error
}
function download() {
  const blob=backupFile(store.exportBackup())
  const url=URL.createObjectURL(blob)
  exportLink.value.href=url
  exportLink.value.click()
  setTimeout(()=>URL.revokeObjectURL(url),3000)
}
</script>
<template>
  <div class="page-stack">
    <XlsxHistoryImport/>
    <section class="box">
      <PanelHead title="Backup dos seus dados"/>
      <div class="body-copy">
        <p>A exportação respeita a família e o contexto selecionados. A importação adiciona registros ausentes sem substituir os que já estão no banco.</p>
        <div class="cluster">
          <button class="primary" type="button" @click="download">Exportar backup</button><button type="button" @click="picker.click()">Importar arquivo</button>
          <button v-if="legacy" type="button" @click="selectLegacy">Ler armazenamento original</button>
        </div>
        <input ref="picker" type="file" accept=".json,.js,application/json" hidden @change="selectFile">
        <a ref="exportLink" hidden :download="'minha-gestao-backup-'+today()+'.json'"></a>
        <p v-if="error" class="danger" role="alert">{{ error }}</p>
        <p v-if="report" class="notice" role="status">{{ report.imported }} importados · {{ report.skipped }} ignorados · {{ report.rejected }} rejeitados</p>
        <div v-if="preview" class="import-preview">
          <h3>Prévia da importação</h3>
          <p>Defina o escopo e associe as pessoas antes de enviar o arquivo ao banco. Use as exceções para registros com outra classificação.</p>
          <p v-if="pending.historyOnly">O arquivo original fornece o histórico e as ocorrências. O backup JSON é necessário para trazer regras e saldos já atualizados.</p>
          <div class="filters mapping-table">
            <label>Escopo padrão<select v-model="mapping.scope"><option value="">Selecionar</option><option value="personal">Individual, só eu</option><option value="shared">Compartilhado com a família</option><option value="preserve">Manter o escopo do backup</option></select></label>
            <label>Responsável histórico<select v-model="mapping.responsible"><option value="">Associar</option><option value="preserve">Manter usuário do backup</option><option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name }}</option></select></label>
            <label>Outra pessoa nos rateios<select v-model="mapping.participant"><option value="">Deixar indeterminado</option><option value="preserve">Manter usuário do backup</option><option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name }}</option></select></label>
            <label>Pagamentos históricos<select v-model="mapping.payer"><option value="">Deixar indeterminado</option><option value="preserve">Manter usuário do backup</option><option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name }}</option></select></label>
            <label class="check"><input v-model="mapping.includeIssues" type="checkbox"> Importar ocorrências de origem como individuais</label>
          </div>
          <div v-if="candidates.length" class="filters mapping-table">
            <label>Exceção por registro<select v-model="choices"><option value="">Escolha uma conta</option><option v-for="row in candidates" :key="row.group+':'+row.id" :value="row.group+':'+row.id">{{ row.name }} · {{ row.month||'Recorrência' }} · {{ row.id }}</option></select></label>
            <template v-if="chosen">
              <label>Escopo da exceção<select :value="mapping.overrides[choices]?.scope||''" @change="override('scope',$event.target.value)"><option value="">Usar padrão</option><option value="personal">Individual</option><option value="shared">Compartilhado</option></select></label>
              <label v-for="[field,label] in [['responsibleId','Responsável'],['participantId','Participante'],['payerId','Pagador']]" :key="field">{{ label }}<select :value="mapping.overrides[choices]?.[field]||''" @change="override(field,$event.target.value)"><option value="">Usar padrão</option><option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name }}</option></select></label>
            </template>
          </div>
          <p>{{ preview.counts.planned }} elegíveis · {{ preview.counts.skipped }} ignorados · {{ preview.counts.rejected }} rejeitados ou sem associação</p>
          <details v-if="preview.ambiguity.length"><summary>Ver registros que precisam de revisão</summary><ul><li v-for="row in preview.ambiguity" :key="row.group+':'+row.id">{{ row.name }} · {{ row.id }} · {{ row.reason }}</li></ul></details>
          <div class="cluster"><button class="primary" type="button" :disabled="store.updating||!preview.counts.planned" @click="confirmImport">Confirmar importação</button><button type="button" :disabled="store.updating" @click="pending=null">Cancelar</button></div>
        </div>
        <p>Se a versão antiga foi aberta de outra origem, exporte o backup por lá e selecione o arquivo aqui.</p>
      </div>
    </section>
    <section v-if="closingHistory.length" class="box">
      <PanelHead title="Fechamentos históricos" subtitle="O saldo calculado acompanha os lançamentos do contexto atual."/>
      <div class="table-scroll"><table>
        <thead><tr><th>Competência</th><th>Origem</th><th>Saldo informado</th><th>Saldo calculado</th><th>Calculado menos informado</th></tr></thead>
        <tbody><tr v-for="row in closingHistory" :key="row.id">
          <td>{{ monthLabel(row.month) }}</td><td>{{ row.source }}</td><td>{{ brl(row.reportedBalance) }}</td>
          <td>{{ row.calculated==null?'—':brl(row.calculated) }}</td>
          <td>{{ row.calculated==null?'—':brl(row.calculated-row.reportedBalance) }}</td>
        </tr></tbody>
      </table></div>
    </section>
    <section class="box">
      <PanelHead title="Origem do histórico" :subtitle="reviewed+' lançamentos em revisão'"/>
      <div class="body-copy"><p v-if="store.data.issues.length && !store.importSources.length" class="notice warn">Há ocorrências da planilha nesta família, mas nenhum lançamento financeiro disponível para sua sessão. Selecione o XLSX e conclua a etapa de revisão dos lançamentos.</p>
        <RouterLink v-if="store.importSources.length" class="text-button" :to="{name:'transactions',query:{period:'all'}}">Ver histórico completo</RouterLink>
        <p>Os itens marcados para revisão ficam fora dos totais. O gráfico usa valores mensais registrados por competência.</p>
        <RouterLink class="text-button" :to="{name:'transactions',query:{review:'1',period:'all'}}">Ver registros em revisão</RouterLink>
      </div>
      <div v-if="!reviewIssues.length" class="empty">Nenhuma ocorrência de origem neste contexto.</div>
      <div v-else class="table-scroll"><table><thead><tr><th>Competência</th><th>Origem</th><th>Ocorrência</th></tr></thead>
        <tbody><tr v-for="[year,number,origin,reason] in reviewIssues" :key="`${year}-${number}-${origin}-${reason}`"><td>{{ monthLabel(year+'-'+String(number).padStart(2,'0')) }}</td><td>{{ origin }}</td><td>{{ reason }}</td></tr></tbody>
      </table></div>
    </section>
  </div>
</template>
