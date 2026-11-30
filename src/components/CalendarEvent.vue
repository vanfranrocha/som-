<script setup>
import { computed } from 'vue'
import { brl, dateLabel, today } from '../utils/finance.js'
import { useFinanceStore } from '../stores/finance.js'
import EntryDeleteButton from './EntryDeleteButton.vue'
const store=useFinanceStore()
const props=defineProps({item:{type:Object,required:true}})
defineEmits(['open'])
const done=computed(()=>['Pago','Recebido'].includes(props.item.status))
const late=computed(()=>!props.item.planned&&props.item.status==='Pendente'&&store.amountFor(props.item)>0&&props.item.date&&props.item.date<today())
const tone=computed(()=>props.item.planned?'planned':done.value?'done':late.value?'late':'recorded')
const status=computed(()=>props.item.planned?'Prevista':late.value?'Vencida':props.item.status)
const amount=computed(()=>{
  const row=props.item
  return row.planned&&!row.amount?'Valor a confirmar':row.split?.mode==='custom'?'Rateio a definir':row.scope==='shared'&&store.context!=='shared'?`Sua parte ${brl(store.amountFor(row))} de ${brl(row.amount)}`:brl(store.amountFor(row))
})
</script>
<template>
  <div class="calendar-event-actions">
    <button type="button" class="calendar-event" :class="tone" @click="$emit('open',item)">
      <strong>{{ item.name }}</strong><small>{{ amount }} · {{ status }}</small>
      <small v-if="!item.planned && item.date && !item.date.startsWith(item.month+'-')">
        Vencimento registrado em {{ dateLabel(item.date) }}
      </small>
    </button>
    <EntryDeleteButton v-if="!item.planned" :entry="item" compact/>
  </div>
</template>
