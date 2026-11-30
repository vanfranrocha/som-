<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { prepareMonthCopy } from '../services/copyMonth.js'
import { useFinanceStore } from '../stores/finance.js'
import { brl, categories, dateLabel, monthLabel, monthValid, shiftMonth, types } from '../utils/finance.js'

const emit=defineEmits(['close','copied'])
const store=useFinanceStore()
const dialog=ref(null), origin=ref(shiftMonth(store.month,-1)), target=ref(store.month)
const selected=ref(new Set()), amounts=reactive({})
const filters=reactive({type:'',category:'',scope:store.context==='all'?'':store.context})
const error=ref('')
const validMonths=computed(()=>monthValid(origin.value)&&monthValid(target.value)&&origin.value!==target.value)
const candidates=computed(()=>store.previewMonthCopy(origin.value,target.value,amounts))
const visible=computed(()=>candidates.value.filter(({source})=>
  (!filters.type||source.type===filters.type)&&(!filters.category||source.category===filters.category)&&
  (!filters.scope||source.scope===filters.scope)))
const eligibleVisible=computed(()=>visible.value.filter(item=>!item.reason))
const plan=computed(()=>prepareMonthCopy(candidates.value,selected.value))
const totals=computed(()=>plan.value.entries.reduce((sum,row)=>{
  sum[row.kind]+=row.amount
  return sum
},{Receita:0,Despesa:0,Transferência:0}))

onMounted(()=>dialog.value.showModal())
watch([origin,target],()=>{
  selected.value.clear()
  for(const key of Object.keys(amounts))delete amounts[key]
  error.value=''
})
watch(()=>store.household,()=>emit('close'))
function close(){
  if(!store.updating)emit('close')
}
function toggle(id,checked){
  if(checked)selected.value.add(id)
  else selected.value.delete(id)
}
function selectVisible(){
  for(const {source} of eligibleVisible.value)selected.value.add(source.id)
}
const inputAmount=row=>(row.amount/100).toFixed(2).replace('.',',')
async function copy(){
  if(!plan.value.entries.length||plan.value.invalid||store.updating)return
  error.value=''
  const result=await store.copyMonth(origin.value,target.value,selected.value,amounts)
  if(result.ok)emit('copied')
  else error.value=result.error
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="copy-month-modal" aria-labelledby="copy-month-title" @cancel.prevent="close">
      <form @submit.prevent="copy">
        <header class="sheet-head">
          <h2 id="copy-month-title">Copiar de outro mês</h2>
          <button type="button" class="icon" aria-label="Fechar" :disabled="store.updating" @click="close"><X :size="20" aria-hidden="true"/></button>
        </header>
        <div class="copy-month-body">
          <div class="filters">
            <label>Mês de origem<input v-model="origin" type="month" required :disabled="store.updating"></label>
            <label>Mês de destino<input v-model="target" type="month" required :disabled="store.updating"></label>
          </div>
          <p v-if="!validMonths" class="notice warn">Escolha competências diferentes para origem e destino.</p>
          <template v-else>
            <div class="filters">
              <label>Tipo<select v-model="filters.type"><option value="">Todos</option><option v-for="type in types" :key="type">{{ type }}</option></select></label>
              <label>Categoria<select v-model="filters.category"><option value="">Todas</option><option v-for="category in categories" :key="category">{{ category }}</option></select></label>
              <label>Visibilidade<select v-model="filters.scope"><option value="">Todas</option><option value="personal">Individual</option><option value="shared">Compartilhada</option></select></label>
            </div>
            <div class="copy-month-select cluster">
              <button type="button" :disabled="!eligibleVisible.length||store.updating" @click="selectVisible">Selecionar todos do filtro ({{ eligibleVisible.length }})</button>
              <button v-if="selected.size" type="button" :disabled="store.updating" @click="selected.clear()">Limpar seleção</button>
            </div>
            <div v-if="visible.length" class="table-scroll copy-month-table">
              <table>
                <thead><tr><th>Copiar</th><th>Lançamento na origem</th><th>Valor no destino (R$)</th><th>Vencimento no destino</th></tr></thead>
                <tbody>
                  <tr v-for="{source,row,reason,invalidAmount} in visible" :key="source.id">
                    <td><input type="checkbox" :disabled="!!reason||store.updating" :checked="selected.has(source.id)" :aria-label="'Copiar '+source.name" @change="toggle(source.id,$event.target.checked)"></td>
                    <td>
                      <strong>{{ source.name }}</strong>
                      <small>{{ source.category }} · {{ source.scope==='shared'?'Compartilhada':'Individual' }}</small>
                      <small v-if="reason">{{ reason }}</small>
                      <small v-else-if="row.installments>1">Parcela {{ row.paidInstallments }} de {{ row.installments }}</small>
                      <small v-if="row.review && !reason">A cópia continuará em revisão</small>
                    </td>
                    <td>
                      <input :value="amounts[source.id]??inputAmount(source)" inputmode="decimal" :disabled="!!reason||store.updating"
                        :aria-label="'Valor de '+source.name" @input="amounts[source.id]=$event.target.value">
                      <small v-if="invalidAmount && !reason" class="danger">Confira o valor e o rateio fixo.</small>
                    </td>
                    <td>{{ reason?'—':dateLabel(row.due) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="empty">Nenhum lançamento atende a estes filtros na origem.</p>
          </template>
          <p v-if="error" class="danger" role="alert">{{ error }}</p>
        </div>
        <footer class="sheet-foot copy-month-footer">
          <div role="status">
            <strong>{{ plan.entries.length }} para {{ validMonths?monthLabel(target):'o destino' }}</strong>
            <small>Receitas {{ brl(totals.Receita) }} · Despesas {{ brl(totals.Despesa) }}<template v-if="totals.Transferência"> · Transferências {{ brl(totals.Transferência) }}</template></small>
            <small v-if="plan.skipped||plan.invalid">{{ plan.skipped }} repetidos na seleção · {{ plan.invalid }} com valor inválido</small>
          </div>
          <div class="cluster">
            <button type="button" :disabled="store.updating" @click="close">Cancelar</button>
            <button class="primary" type="submit" :disabled="!plan.entries.length||!!plan.invalid||store.updating">{{ store.updating?'Copiando…':'Confirmar cópia' }}</button>
          </div>
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>
