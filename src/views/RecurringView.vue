<script setup>
import { computed } from 'vue'
import { useFinanceStore } from '../stores/finance.js'
import { brl, dateFor, dateLabel, monthDate, monthLabel, shiftMonth, today, canPost } from '../utils/finance.js'
import PanelHead from '../components/PanelHead.vue'
import CalendarEvent from '../components/CalendarEvent.vue'
import SplitDetails from '../components/SplitDetails.vue'
const store=useFinanceStore()
const weekdays=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']
const dateToday=today()
const calendar=computed(()=>{
  const month=store.month
  const recorded=store.data.entries.filter(row=>!row.review&&row.month===month&&(row.due||row.type!=='Receita'))
  const items=[...recorded.map(row=>({...row,date:row.due,planned:false})),...store.agenda.map(rule=>({...rule,date:dateFor(month,rule.day),planned:true}))]
  const byDate=new Map()
  for(const row of items) {
    const key=row.date||''
    if(!byDate.has(key))byDate.set(key,[])
    byDate.get(key).push(row)
  }
  const offset=monthDate(month).getUTCDay()
  const end=new Date(monthDate(shiftMonth(month,1))-86400000).getUTCDate()
  const cells=Array.from({length:Math.ceil((offset+end)/7)*7},(_,i)=>{
    const number=i-offset+1
    if(number<1||number>end)return null
    const date=dateFor(month,number)
    return {number,date,items:byDate.get(date)||[]}
  })
  const outside=items.filter(row=>row.date&&!row.date.startsWith(month+'-'))
  return {cells,unscheduled:byDate.get('')||[],outside}
})
const ready=computed(()=>store.agenda.filter(canPost))
const next=computed(()=>store.data.rules.filter(rule=>rule.active&&rule.start>store.month).map(rule=>rule.start).sort()[0])
function open(item) {
  if(item.planned)store.previewRule(item)
  else store.openEditor('entry',store.data.entries.find(row=>row.id===item.id))
}
function post() {
  if(window.confirm(`Lançar ${ready.value.length} contas em ${monthLabel(store.month)} com os valores previstos?`))store.postAgenda()
}
</script>
<template>
  <div class="page-stack">
    <section class="box">
      <PanelHead title="Calendário de vencimentos" :subtitle="monthLabel(store.month)+' · Contas da competência selecionada.'">
        <div class="cluster"><button v-if="next" type="button" @click="store.month=next">Ir para {{ monthLabel(next) }}</button><button v-if="ready.length" type="button" class="primary" :disabled="store.updating" @click="post">Lançar previsões</button></div>
      </PanelHead>
      <div class="calendar-scroll"><div class="calendar-grid">
        <span v-for="name in weekdays" :key="name" class="calendar-weekday">{{ name }}</span>
        <template v-for="(cell,index) in calendar.cells" :key="index">
          <div v-if="cell" class="calendar-cell" :class="{today:cell.date===dateToday}" :aria-label="dateLabel(cell.date)">
            <time :datetime="cell.date">{{ cell.number }}</time>
            <CalendarEvent v-for="item in cell.items" :key="item.id" :item="item" @open="open"/>
          </div>
          <div v-else class="calendar-cell outside" aria-hidden="true"></div>
        </template>
      </div></div>
      <div class="calendar-legend"><span class="planned">Prevista</span><span class="recorded">Registrada</span><span class="done">Paga ou recebida</span><span class="late">Vencida</span></div>
      <div v-if="calendar.unscheduled.length" class="calendar-undated"><h3>Sem vencimento definido</h3><div><CalendarEvent v-for="item in calendar.unscheduled" :key="item.id" :item="item" @open="open"/></div></div>
      <div v-if="calendar.outside.length" class="calendar-undated">
        <h3>Vencimento fora do mês</h3>
        <div><CalendarEvent v-for="item in calendar.outside" :key="item.id" :item="item" @open="open"/></div>
      </div>
    </section>
    <section class="box">
      <PanelHead title="Regras recorrentes" subtitle="Dias e valores usados na programação mensal."><button type="button" @click="store.openEditor('rule')">＋ Nova recorrência</button></PanelHead>
      <div v-if="!store.data.rules.length" class="empty">Nenhuma recorrência cadastrada.</div>
      <div v-else class="table-scroll"><table>
        <thead><tr><th>Conta</th><th>Dia</th><th>Vigência</th><th>Situação</th><th class="amount">Valor contabilizado</th><th>Ações</th></tr></thead>
        <tbody><tr v-for="rule in store.data.rules" :key="rule.id">
          <td><strong>{{ rule.name }}</strong><small>{{ rule.scope==='shared'?'Compartilhada':'Individual' }} · {{ store.memberName(rule.responsibleId) }}</small><small>{{ rule.note }}</small></td><td>{{ rule.day??'A confirmar' }}</td><td>{{ monthLabel(rule.start) }}<template v-if="rule.end"> até {{ monthLabel(rule.end) }}</template></td>
          <td><span class="tag" :class="{good:rule.active}">{{ rule.active?'Ativa':'Pausada' }}</span></td>
          <td class="amount">{{ !rule.amount?'A confirmar':rule.split?.mode==='custom'?'Rateio a definir':brl(store.amountFor(rule)) }}<SplitDetails :row="rule"/></td>
          <td><div class="cluster"><button type="button" @click="store.openEditor('rule',rule)">Editar</button><button type="button" @click="store.toggle(rule)">{{ rule.active?'Pausar':'Ativar' }}</button></div></td>
        </tr></tbody>
      </table></div>
    </section>
  </div>
</template>
