<script setup>
import { computed, ref } from 'vue'
import { ArrowUpRight, ArrowDownRight, CalendarDays, Wallet, Plus, List, ChartNoAxesCombined } from 'lucide-vue-next'
import { useFinanceStore } from '../stores/finance.js'
import { brl, percent, summarize, today, shiftMonth, monthLabel } from '../utils/finance.js'
import TrendChart from '../components/TrendChart.vue'
import PanelHead from '../components/PanelHead.vue'
import EntryTable from '../components/EntryTable.vue'
const store=useFinanceStore()
const colors=['#17443a','#75a678','#a1d867','#c6e5a9','#65847a','#b2c5bd','#dce9de']
const totals=computed(()=>summarize(store.entries,store.amountFor))
const pending=computed(()=>store.entries.filter(row=>!row.review&&row.status==='Pendente'&&row.type!=='Receita'&&store.amountFor(row)>0))
const late=computed(()=>pending.value.filter(row=>row.due&&row.due<today()))
const lateAmount=computed(()=>late.value.reduce((sum,row)=>sum+store.amountFor(row),0))
const savings=computed(()=>store.data.investments.emergency+store.data.investments.house)
const stats=computed(()=>{
  const {income,expense}=totals.value
  return [
    {icon:ArrowDownRight,label:'Entradas do mês',value:income,sub:'Receitas registradas',tone:'green'},
    {icon:ArrowUpRight,label:'Saídas do mês',value:expense,sub:store.context==='shared'?'Total das despesas compartilhadas':'Despesas pessoais e sua parte nas compartilhadas',tone:'amber'},
    {icon:Wallet,label:'Reservas atuais',value:savings.value,tone:'lime',link:'/investimentos'}
  ]
})
const chartPeriod=ref('recent')
const latestCompetence=computed(()=>store.data.entries.reduce((month,row)=>row.month>month?row.month:month,''))
const closingsByMonth=computed(()=>{
  const groups=new Map()
  for(const row of store.data.closingRows){
    const rows=groups.get(row.month)||[]
    rows.push(row)
    groups.set(row.month,rows)
  }
  return groups
})
const selectedClosings=computed(()=>closingsByMonth.value.get(store.month)||[])
const monthly=computed(()=>Array.from({length:chartPeriod.value==='year'?12:6},(_,i)=>{
  const key=chartPeriod.value==='year'?store.month.slice(0,4)+'-'+String(i+1).padStart(2,'0'):shiftMonth(store.month,i-5), rows=store.data.entries.filter(row=>row.month===key&&!row.review)
  const closings=closingsByMonth.value.get(key)||[]
  return {key,has:rows.length>0,reported:closings.length===1?closings[0].reportedBalance:null,
    multipleClosings:closings.length>1,...summarize(rows,store.amountFor)}
}))
const categories=computed(()=>{
  const grouped=new Map()
  for(const row of store.entries) {
    if(!row.review&&row.type==='Despesa')grouped.set(row.category,(grouped.get(row.category)||0)+store.amountFor(row))
  }
  const positive=[...grouped].filter(([,amount])=>amount>0).sort((a,b)=>b[1]-a[1])
  const slices=positive.length>6?[...positive.slice(0,6),['Demais categorias',positive.slice(6).reduce((sum,[,amount])=>sum+amount,0)]]:positive
  const total=slices.reduce((sum,[,amount])=>sum+amount,0)
  let cursor=0
  const stops=slices.map(([,amount],index)=>{
    const start=cursor
    cursor+=amount/total*360
    return `${colors[index]} ${start}deg ${cursor}deg`
  })
  return {total,slices,gradient:`conic-gradient(${stops.join(',')})`}
})
</script>
<template>
  <div class="dashboard">
    <section class="overview-cards" aria-label="Resumo financeiro">
      <div class="balance-card">
        <div class="balance-head"><span class="dash-icon"><ChartNoAxesCombined :size="19" aria-hidden="true"/></span><span>{{ monthLabel(store.month) }}</span></div>
        <div><span class="balance-label">Resultado do mês</span><strong>{{ brl(totals.result) }}</strong></div>
        <small v-if="totals.income>0">{{ percent.format(totals.result/totals.income) }} das receitas após transferências</small>
        <small v-else>Após transferências</small>
      </div>
      <div v-for="stat in stats" :key="stat.label" class="box stat">
        <span class="stat-icon" :class="stat.tone" aria-hidden="true"><component :is="stat.icon" :size="19"/></span>
        <div class="stat-copy"><span>{{ stat.label }}</span><strong>{{ brl(stat.value) }}</strong><small v-if="!stat.link">{{ stat.sub }}</small>
          <small v-else><RouterLink :to="stat.link" class="text-button">Ver investimentos <ArrowUpRight :size="13" aria-hidden="true"/></RouterLink></small>
        </div>
      </div>
    </section>
    <section class="dashboard-actions" aria-label="Atalhos e contas pendentes">
      <div class="dashboard-shortcuts">
        <button type="button" :disabled="store.updating" @click="store.openEditor('entry')"><Plus :size="17" aria-hidden="true"/> Lançar</button>
        <RouterLink to="/recorrentes"><CalendarDays :size="17" aria-hidden="true"/> Calendário</RouterLink>
        <RouterLink to="/lancamentos"><List :size="18" aria-hidden="true"/> Lançamentos</RouterLink>
      </div>
      <RouterLink class="pending-link" :class="{overdue:late.length}" to="/recorrentes">
        <span v-if="late.length">{{ late.length }} {{ late.length===1?'conta vencida':'contas vencidas' }} · {{ brl(lateAmount) }}</span>
        <span v-else>{{ pending.length }} {{ pending.length===1?'conta em aberto':'contas em aberto' }}</span>
        <small>{{ store.agenda.length }} a programar</small><ArrowUpRight :size="15" aria-hidden="true"/>
      </RouterLink>
    </section>
    <div v-if="!store.entries.length && latestCompetence" class="notice">Sem lançamentos nesta competência.
      <button type="button" @click="store.month=latestCompetence">Abrir {{ monthLabel(latestCompetence) }}</button>
    </div>
    <div v-if="store.entries.some(row=>row.review)" class="notice warn">Este mês tem registros históricos em revisão. <RouterLink :to="{name:'transactions',query:{review:'1',period:'month'}}">Revisar lançamentos</RouterLink></div>
    <div class="dashboard-analytics">
      <section class="box dashboard-chart">
        <PanelHead title="Fluxo financeiro">
          <select v-model="chartPeriod" aria-label="Período do fluxo financeiro">
            <option value="recent">Últimos 6 meses</option>
            <option value="year">Ano de {{ store.month.slice(0,4) }}</option>
          </select>
        </PanelHead>
        <div class="legend">
          <span><i style="background:#17443a"></i>Receitas</span><span><i style="background:#a3d878"></i>Despesas</span><span><i style="background:#688b81"></i>Saldo calculado</span>
          <span v-if="monthly.some(row=>row.reported!=null)"><i style="background:#7150a0"></i>Saldo informado</span>
        </div>
        <div class="canvas-wrap"><TrendChart :monthly="monthly"/></div>
        <div v-if="selectedClosings.length" class="body-copy">
          <p>Saldo calculado nos lançamentos deste filtro: <strong>{{ brl(totals.result) }}</strong></p>
          <ul><li v-for="row in selectedClosings" :key="row.id">Saldo informado em {{ row.source }}: <strong>{{ brl(row.reportedBalance) }}</strong></li></ul>
        </div>
        <p v-if="monthly.some(row=>row.multipleClosings)" class="body-copy">Competências com mais de um fechamento informado podem ser consultadas em <RouterLink :to="{name:'backup'}">Histórico e backup</RouterLink>.</p>
      </section>
      <section class="box dashboard-chart">
        <PanelHead title="Gastos por categoria" :subtitle="monthLabel(store.month)"/>
        <div class="category-overview">
          <div class="donut" aria-hidden="true" :style="{'--donut':categories.total?categories.gradient:'#e8eee7'}"><div><small>Despesas positivas</small><strong>{{ brl(categories.total) }}</strong></div></div>
          <div v-if="categories.total" class="category-keys">
            <div v-for="([label,amount],i) in categories.slices" :key="label" class="category-key"><i :style="{'--key':colors[i]}"></i><span>{{ label }}</span><strong>{{ brl(amount) }}</strong><small>{{ percent.format(amount/categories.total) }}</small></div>
          </div>
          <p v-else class="empty category-empty">Sem despesas positivas registradas.</p>
        </div>
      </section>
    </div>
    <section class="box dashboard-transactions"><PanelHead title="Lançamentos do mês"><RouterLink to="/lancamentos" class="dashboard-link">Ver todos <ArrowUpRight :size="15" aria-hidden="true"/></RouterLink></PanelHead><EntryTable :entries="store.entries.slice(0,7)"/></section>
  </div>
</template>
