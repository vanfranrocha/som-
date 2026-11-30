<script setup>
import { Trash2 } from 'lucide-vue-next'
import { useFinanceStore } from '../stores/finance.js'
import { brl, monthLabel } from '../utils/finance.js'

const props=defineProps({entry:{type:Object,required:true},compact:Boolean})
const store=useFinanceStore()

async function remove(){
  const {entry}=props
  if(store.updating)return
  const details=[monthLabel(entry.month),brl(entry.amount),entry.status,entry.source].filter(Boolean).join(' · ')
  if(!window.confirm(`Excluir “${entry.name}”?\n${details}\n\nA exclusão afeta somente este lançamento.`))return
  await store.deleteEntry(entry)
}
</script>

<template>
  <button type="button" class="danger entry-delete" :class="{'entry-delete-compact':compact}"
    :disabled="store.updating" :aria-label="'Excluir '+entry.name+' de '+monthLabel(entry.month)"
    title="Excluir lançamento" @click="remove">
    <Trash2 v-if="compact" :size="15" aria-hidden="true"/>
    <template v-else>Excluir</template>
  </button>
</template>
