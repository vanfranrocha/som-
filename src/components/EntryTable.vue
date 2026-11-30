<script setup>
import {
  ArrowLeftRight, Bus, CreditCard, Dumbbell, Ellipsis, Film, GraduationCap,
  HeartPulse, House, ReceiptText, ShoppingBasket, Utensils, Wallet, Zap
} from 'lucide-vue-next'
import { useFinanceStore } from '../stores/finance.js'
import { brl, monthLabel, dateLabel, today } from '../utils/finance.js'
import EntryDeleteButton from './EntryDeleteButton.vue'
import SplitDetails from './SplitDetails.vue'
defineProps({entries:{type:Array,required:true},showMonth:Boolean, selection:Map})
const emit=defineEmits(['toggle-selection'])
const store=useFinanceStore()
const categoryIcons=new Map([
  ['Moradia',{icon:House,color:'green'}],
  ['Serviços da casa',{icon:Zap,color:'amber'}],
  ['Transporte',{icon:Bus,color:'blue'}],
  ['Saúde',{icon:HeartPulse,color:'rose'}],
  ['Esporte',{icon:Dumbbell,color:'violet'}],
  ['Cartão',{icon:CreditCard,color:'blue'}],
  ['Alimentação',{icon:Utensils,color:'amber'}],
  ['Mercado',{icon:ShoppingBasket,color:'green'}],
  ['Lazer',{icon:Film,color:'violet'}],
  ['Educação',{icon:GraduationCap,color:'blue'}],
  ['Renda',{icon:Wallet,color:'green'}],
  ['Reservas e transferências',{icon:ArrowLeftRight,color:'violet'}],
  ['Outros',{icon:Ellipsis,color:'neutral'}],
])
const unknownCategory={icon:ReceiptText,color:'neutral'}
const overdue=row=>row.status==='Pendente'&&store.amountFor(row)>0&&row.due&&row.due<today()
const label=row=>row.review?'Revisar':overdue(row)?'Vencido':row.status
const tone=row=>row.review?'review':row.status==='Pendente'?'warn':['Pago','Recebido'].includes(row.status)?'good':''
</script>
<template>
  <div v-if="!entries.length" class="empty">Sem lançamentos para este filtro.</div>
  <div v-else class="table-scroll">
    <table>
      <thead><tr><th v-if="selection">Seleção</th><th>Descrição</th><th v-if="showMonth">Mês</th><th>Categoria</th><th>Vencimento</th><th>Status</th><th class="amount">Valor contabilizado</th><th>Ações</th></tr></thead>
      <tbody>
        <tr v-for="row in entries" :key="row.id">
          <td v-if="selection"><input type="checkbox" :checked="selection.has(row.id)" :aria-label="`Selecionar ${row.name}`" @change="emit('toggle-selection',row)"></td>
          <td>
            <div class="entry-description">
              <span class="entry-category-icon" :data-color="(categoryIcons.get(row.category)||unknownCategory).color" aria-hidden="true">
                <component :is="(categoryIcons.get(row.category)||unknownCategory).icon" :size="17" :stroke-width="1.8"/>
              </span>
              <div>
                <strong>{{ row.name }}</strong>
                <small>{{ row.type }}<template v-if="row.installments!=null"> · {{ row.paidInstallments ?? '—' }}/{{ row.installments }} parcelas registradas</template></small>
                <small>{{ row.scope==='shared'?'Compartilhado':'Individual' }} · {{ store.memberName(row.responsibleId) || 'Responsável não informado' }}<template v-if="row.payerId"> · Pagamento: {{ store.memberName(row.payerId) }}</template></small>
              </div>
            </div>
          </td>
          <td v-if="showMonth">{{ monthLabel(row.month) }}</td><td>{{ row.category }}</td><td>{{ dateLabel(row.due) }}</td>
          <td><span class="tag" :class="tone(row)">{{ label(row) }}</span></td>
          <td class="amount" :class="{up:row.type==='Receita',down:row.type==='Despesa'}">{{ brl(row.type==='Receita'?store.amountFor(row):-store.amountFor(row)) }}<SplitDetails :row="row"/></td>
          <td><div class="cluster"><button :disabled="store.updating" v-if="row.status==='Pendente'&&!row.review" type="button" @click="store.settle(row)">{{ row.type==='Receita'?'Marcar recebido':'Marcar pago' }}</button><button type="button" :disabled="store.updating" @click="store.openEditor('entry',row)">Editar</button><button v-if="store.canJoinExpense(row)" type="button" :disabled="store.updating" @click="store.joinExpense(row)">Incluir minha parte</button><EntryDeleteButton :entry="row"/></div></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
