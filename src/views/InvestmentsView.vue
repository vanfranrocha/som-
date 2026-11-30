<script setup>
import { computed, reactive, ref, watch, nextTick } from 'vue'
import { useFinanceStore } from '../stores/finance.js'
import { brl, monthLabel, horizons, reserveDetails, projectWallet, parseAmount } from '../utils/finance.js'
import PanelHead from '../components/PanelHead.vue'

const store=useFinanceStore(), days=ref(21), nameInput=ref(null)
const chosen=ref(null), error=ref('')
const form=reactive({name:'',amount:'',cdi:'',scope:'personal'})
const moneyInput=value=>(value/100).toFixed(2).replace('.',',')
const reserves=computed(()=>reserveDetails.flatMap(item=>{
  const configured=store.walletRows.filter(row=>row[item.key]!==0||row[item.key+'_name'])
  const personal=store.walletRows.find(row=>row.scope==='personal')
  const rows=configured.length?configured:[personal||{scope:'personal',cdi:13.65}]
  return rows.map(row=>({...item,code:row.scope+':'+item.key,id:row.id,revision:row.revision,scope:row.scope,
    name:row[item.key+'_name']||(row.scope==='shared'&&item.key==='house'?'Nossa casa':item.name),
    amount:row[item.key]||0,cdi:row[item.key+'_cdi']??row.cdi,
    canMakePrivate:row.scope==='personal'||row.createdBy===store.userId}))
}))
const total=computed(()=>reserves.value.reduce((sum,row)=>sum+row.amount,0))
const reserveMovements=computed(()=>store.reserveEntries.filter(row=>row.category==='Reservas e transferências'&&
  /^Classificação sugerida pela descrição: Possível (aporte ou reserva|resgate)\.$/m.test(row.note||'')))
const gains=computed(()=>projectWallet(reserves.value,days.value))
const scenarios=computed(()=>horizons.map(days=>({days,gain:projectWallet(reserves.value,days).total})))
const longest=computed(()=>Math.max(1,...scenarios.value.map(item=>item.gain)))

watch(()=>store.household,()=>{chosen.value=null;error.value=''})
async function editReserve(row){
  chosen.value=row
  error.value=''
  Object.assign(form,{name:row.name,amount:moneyInput(row.amount),cdi:moneyInput(row.cdi*100),scope:row.scope})
  await nextTick()
  nameInput.value?.focus()
}
async function save(){
  error.value=''
  const reserve=chosen.value
  if(!reserve||store.updating)return
  if(form.scope!==reserve.scope&&!window.confirm(form.scope==='shared'
    ? 'Compartilhar o nome e o saldo desta reserva com a família?'
    : 'Tornar esta reserva visível apenas para você?'))return
  const result=await store.saveReserve(reserve,{
    name:form.name.trim(), amount:parseAmount(form.amount), cdi:parseAmount(form.cdi)/100, scope:form.scope
  })
  if(chosen.value!==reserve)return
  if(result.ok)chosen.value=null
  else error.value=result.error
}
</script>
<template>
  <div class="page-stack investments-page">
    <div class="investment-board">
      <section class="box savings-panel" aria-labelledby="savings-heading">
        <div class="savings-header">
          <h2 id="savings-heading">Minhas reservas</h2>
          <div class="savings-balance"><span>Saldo total informado</span><strong>{{ brl(total) }}</strong></div>
        </div>
        <ul class="savings-list">
          <li v-for="item in reserves" :key="item.code" class="savings-account" :class="item.key">
            <span class="savings-symbol" aria-hidden="true">{{ item.icon }}</span>
            <div><h3>{{ item.name }}</h3>
              <small>{{ item.scope==='shared'?'Visível à família':'Individual' }}</small>
              <small>+{{ brl(gains.gains[item.code]) }} projetados em {{ days }} dias úteis</small>
            </div>
            <div class="reserve-actions"><strong>{{ brl(item.amount) }}</strong>
              <button type="button" :aria-label="'Editar '+item.name" @click="editReserve(item)">Editar</button>
            </div>
          </li>
        </ul>
      </section>
      <section class="box projection-panel" aria-labelledby="projection-heading">
        <div class="projection-heading">
          <div><h2 id="projection-heading">Projeção de rendimento</h2><p>Mercado Pago · Meli+</p></div>
          <label class="horizon">Prazo<select v-model.number="days"><option v-for="period in horizons" :key="period" :value="period">{{ period }} dias úteis</option></select></label>
        </div>
        <div class="projection-gain"><strong>+{{ brl(gains.total) }}</strong><span>Bruto em {{ days }} dias úteis</span></div>
        <div class="projection-chart" aria-label="Comparação do rendimento bruto por prazo">
          <div v-for="item in scenarios" :key="item.days" class="projection-column" :class="{selected:item.days===days}">
            <div class="projection-meter" :style="{'--gain-height':item.gain/longest*67+'%'}"><div class="projection-bar"></div><strong class="projection-amount">+{{ brl(item.gain) }}</strong></div><span>{{ item.days }} dias</span>
          </div>
        </div>
      </section>
    </div>
    <section v-if="reserveMovements.length" class="box">
      <PanelHead title="Movimentações históricas de reservas" subtitle="Aportes e resgates revisados do histórico financeiro"/>
      <div class="body-copy"><p>Os saldos atuais são informados separadamente.</p>
        <ul><li v-for="row in reserveMovements.slice(0,6)" :key="row.id">{{ monthLabel(row.month) }} · {{ row.name }} · {{ brl(row.amount) }}</li></ul>
        <RouterLink :to="{name:'transactions',query:{period:'all',type:'Transferência',category:'Reservas e transferências'}}">Ver movimentações em Lançamentos</RouterLink>
      </div>
    </section>
    <section v-if="chosen" class="box savings-settings" aria-labelledby="reserve-editor">
      <div class="body-copy"><h2 id="reserve-editor">Editar {{ chosen.name }}</h2></div>
      <form class="investment-form" @submit.prevent="save">
        <label>Nome da reserva<input ref="nameInput" v-model="form.name" maxlength="80" required></label>
        <label>Saldo (R$)<input v-model="form.amount" required inputmode="decimal"></label>
        <label>CDI anual (%)<input v-model="form.cdi" required inputmode="decimal"></label>
        <label>Visibilidade<select v-model="form.scope">
          <option value="personal" :disabled="!chosen.canMakePrivate">Individual, só eu</option>
          <option value="shared">Visível à família</option>
        </select></label>
        <p v-if="error" class="danger" role="alert">{{ error }}</p>
        <div class="cluster">
          <button type="button" :disabled="store.updating" @click="chosen=null">Cancelar</button>
          <button class="primary" type="submit" :disabled="store.updating">Salvar reserva</button>
        </div>
      </form>
    </section>
    <section class="box investment-method">
      <p>Projeção bruta com CDI constante, sem aportes, resgates, IR ou custo da assinatura. A simulação considera 120% do CDI até R$ 10 mil somando os Cofrinhos e usa 100% do CDI como hipótese para o excedente. O ganho total é dividido proporcionalmente aos saldos.</p>
      <p>O CDI inicial de 13,65% ao ano vem do boletim B3 de 27/11/2026. O valor creditado depende da taxa habilitada na conta e do CDI de cada dia útil.</p>
      <div class="cluster"><a class="text-button" href="https://arquivos.b3.com.br/bdi/download/bdi/2026-11-27/BDI_02_20261127_en-Us.pdf" target="_blank" rel="noopener noreferrer">Boletim B3 ↗</a><a class="text-button" href="https://www.mercadopago.com.br/blog/quanto-rende-cofrinhos-mercado-pago" target="_blank" rel="noopener noreferrer">Regras dos Cofrinhos ↗</a></div>
    </section>
  </div>
</template>
