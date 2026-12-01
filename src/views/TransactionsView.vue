<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useFinanceStore } from '../stores/finance.js'
import { types, categories, uncategorized, statuses, normalize, brl, monthLabel, summarize } from '../utils/finance.js'
import EntryTable from '../components/EntryTable.vue'
const route=useRoute(), store=useFinanceStore()
const makeFilters=()=>({query:'',type:types.includes(route.query.type)?route.query.type:'',status:'',category:categories.includes(route.query.category)?route.query.category:'',responsible:'',period:route.query.period==='all'?'all':'month',review:route.query.review==='1'})
const filters=reactive(makeFilters())
const page=ref(0), size=25
watch(()=>route.query,()=>Object.assign(filters,makeFilters()))
watch([filters,()=>store.month],()=>page.value=0)
const rows=computed(()=>{
  const query=normalize(filters.query)
  return store.data.entries.filter(row=>(filters.period==='all'||row.month===store.month)
    &&(!filters.type||filters.type===row.type)&&(!filters.category||filters.category===row.category)
    &&(!filters.responsible||filters.responsible===row.responsibleId)
    &&(!filters.status||filters.status===row.status)&&(!filters.review||row.review)
    &&(!query||normalize(row.name+' '+row.category+' '+(row.source||'')).includes(query)))
})
const totals=computed(()=>summarize(rows.value,store.amountFor))
const outgoing=computed(()=>totals.value.expense+totals.value.transfer)
const reviewing=computed(()=>rows.value.filter(row=>row.review).length)
const periodLabel=computed(()=>filters.period==='all'?'Histórico completo':monthLabel(store.month))
const maxPage=computed(()=>Math.max(0,Math.ceil(rows.value.length/size)-1))
watch(maxPage,value=>{page.value=Math.min(page.value,value)})
const visible=computed(()=>rows.value.slice(page.value*size,(page.value+1)*size))
const selection=ref(new Map()), batchCategory=ref(''), clearReview=ref(false), feedback=ref('')
watch([filters,()=>store.household,()=>store.context,()=>store.month],()=>{
  selection.value.clear()
  clearReview.value=false
})
function toggleSelection(row){
  if(selection.value.has(row.id))selection.value.delete(row.id)
  else selection.value.set(row.id,row.revision)
}
async function applyBatch(){
  feedback.value=''
  const result=await store.classifyEntries(selection.value,batchCategory.value,clearReview.value)
  if(!result){feedback.value='A seleção já tem essas configurações.';return}
  if(!result.ok){feedback.value=result.error;return}
  feedback.value=`${result.result} lançamentos atualizados.`
  selection.value.clear()
  clearReview.value=false
}
</script>
<template>
  <section class="box transactions-panel">
    <section class="transaction-summary" aria-labelledby="transaction-summary-heading">
      <h2 id="transaction-summary-heading">Resumo · {{ periodLabel }}</h2>
      <dl>
        <div><dt>Total de entradas</dt><dd>{{ brl(totals.income) }}</dd></div>
        <div><dt>Total de saídas</dt><dd>{{ brl(outgoing) }}</dd><small v-if="totals.transfer">Inclui {{ brl(totals.transfer) }} em transferências</small></div>
        <div><dt>Saldo calculado</dt><dd :class="totals.result<0?'negative':'positive'">{{ brl(totals.result) }}</dd></div>
      </dl>
      <p v-if="reviewing">{{ reviewing }} {{ reviewing===1?'lançamento em revisão ficou':'lançamentos em revisão ficaram' }} fora dos totais.</p>
    </section>
    <div class="filters">
      <label>Busca<input v-model="filters.query" type="search" placeholder="Descrição ou origem"></label>
      <label>Tipo<select v-model="filters.type"><option value="">Todos</option><option v-for="item in types" :key="item">{{ item }}</option></select></label>
      <label>Categoria<select v-model="filters.category"><option value="">Todas</option><option v-for="item in categories" :key="item">{{ item }}</option></select></label>
      <label>Responsável<select v-model="filters.responsible"><option value="">Todos</option><option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ store.memberName(member.user_id) || 'Integrante' }}</option></select></label>
      <label>Status<select v-model="filters.status"><option value="">Todos</option><option v-for="item in statuses" :key="item">{{ item }}</option></select></label>
      <label>Período<select v-model="filters.period"><option value="month">Mês selecionado</option><option value="all">Histórico completo</option></select></label>
      <label class="check"><input v-model="filters.review" type="checkbox"> Em revisão</label>
    </div>
    <div class="filters">
      <button type="button" @click="filters.category=filters.category===uncategorized?'':uncategorized" :aria-pressed="filters.category===uncategorized">Sem categoria</button>
      <button type="button" v-if="rows.length" @click="selection=new Map(rows.map(row=>[row.id,row.revision]))">Selecionar todos do filtro ({{ rows.length }})</button>
      <button type="button" v-if="selection.size" @click="selection.clear()">Limpar seleção</button>
      <template v-if="selection.size">
        <label>Categoria em lote<select v-model="batchCategory"><option value="">Manter categoria</option><option v-for="item in categories" :key="item">{{ item }}</option></select></label>
        <label class="check"><input v-model="clearReview" type="checkbox"> Confirmo que conferi os registros selecionados</label>
        <button class="primary" type="button" :disabled="store.updating||(!batchCategory&&!clearReview)" @click="applyBatch">Atualizar {{ selection.size }} selecionados</button>
      </template>
      <p v-if="feedback" role="status">{{ feedback }}</p>
    </div>
    <EntryTable :entries="visible" :show-month="filters.period==='all'" :selection="selection" @toggle-selection="toggleSelection"/>
    <div class="page-footer">
      <span>{{ rows.length }} {{ rows.length===1?'registro':'registros' }} · Página {{ page+1 }} de {{ maxPage+1 }}</span>
      <div class="cluster"><button type="button" :disabled="page===0" @click="page--">Anterior</button><button type="button" :disabled="page===maxPage" @click="page++">Próxima</button></div>
    </div>
  </section>
</template>
