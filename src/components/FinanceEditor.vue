<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { useFinanceStore } from '../stores/finance.js'
import { types, categories, statuses, splitModes, parseAmount, brl, spouseShare } from '../utils/finance.js'
import EntryDeleteButton from './EntryDeleteButton.vue'
const store=useFinanceStore()
const {kind,item}=store.editor
const isRule=kind==='rule'
const moneyText=value=>value==null?'':(value/100).toFixed(2).replace('.',',')
const form=reactive({
  name:item.name||'',type:item.type||'Despesa',category:item.category||'Outros',amount:moneyText(item.amount),
  note:item.note||'',splitMode:item.split?.mode==='custom'&&!isRule?'fixed':item.split?.mode||'none',spouse:moneyText(item.split?.cents),
  scope:item.scope,responsibleId:item.responsibleId,payerId:item.payerId||'',splitParticipantId:item.splitParticipantId||'',
  day:item.day??'',start:item.start||store.month,end:item.end||'',active:item.active!==false,
  month:item.month||store.month,due:item.due||'',status:item.status||'Pendente',paidOn:item.paidOn||'',review:!!item.review
})
const options=Object.entries(splitModes).filter(([mode])=>isRule||mode!=='custom')
const dialog=ref(null), firstField=ref(null), error=ref('')
const splitSummary=computed(()=>{
  const mode=form.splitMode, amount=parseAmount(form.amount), cents=parseAmount(form.spouse)
  if(mode==='none')return ''
  if(!Number.isSafeInteger(amount)||amount<0||mode==='custom'||mode==='fixed'&&(!Number.isSafeInteger(cents)||cents<0||cents>amount))
    return 'Informe o valor da contribuição ao lançar a conta.'
  const share=spouseShare({type:'Despesa',amount,split:{mode,cents}})
  const responsible=store.memberName(form.responsibleId)||'Responsável'
  const participant=store.memberName(form.splitParticipantId)||'Outra pessoa'
  return `${responsible}: ${brl(amount-share)} · ${participant}: ${brl(share)}`
})
onMounted(()=>{dialog.value.showModal();firstField.value.focus()})
async function submit() {
  if(item.id&&form.scope!==item.scope&&!window.confirm(form.scope==='shared'
    ? 'Tornar este registro visível às pessoas da família?'
    : 'Tornar este registro individual? Ele deixará de aparecer para a família.'))return
  error.value=await store.saveEditor(form)
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="editor-title" @cancel.prevent="store.closeEditor()">
    <form id="editor-form" @submit.prevent="submit">
      <div class="sheet-head"><h2 id="editor-title">{{ item.id?'Editar':'Nova' }} {{ isRule?'recorrência':'movimentação' }}</h2>
        <button class="icon" type="button" aria-label="Fechar" @click="store.closeEditor()"><X :size="20" aria-hidden="true"/></button>
      </div>
      <div class="fields">
        <label class="wide">Descrição<input ref="firstField" v-model="form.name" required maxlength="150" placeholder="Ex.: Internet"></label>
        <label>Escopo<select v-model="form.scope" :disabled="!!item.ruleId">
          <option value="personal">Individual</option><option value="shared">Compartilhado</option>
        </select></label>
        <label>Responsável financeiro<select v-model="form.responsibleId" required>
          <option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name || 'Integrante' }}</option>
        </select></label>
        <label>Tipo<select v-model="form.type"><option v-for="type in types" :key="type">{{ type }}</option></select></label>
        <label>Categoria<select v-model="form.category"><option v-for="category in categories" :key="category">{{ category }}</option></select></label>
        <label>{{ isRule?'Total estimado (R$)':'Valor total (R$)' }}<input v-model="form.amount" inputmode="decimal" required placeholder="0,00"></label>
        <div v-if="form.type==='Despesa'" class="wide bill-split">
          <label>Divisão da conta<select v-model="form.splitMode"><option v-for="[value,label] in options" :key="value" :value="value">{{ label }}</option></select></label>
          <label v-if="form.splitMode==='fixed'">Parte da outra pessoa (R$)<input v-model="form.spouse" required inputmode="decimal" placeholder="0,00"></label>
          <label v-if="form.splitMode!=='none'">Outra pessoa no rateio<select v-model="form.splitParticipantId">
            <option value="">Não identificado</option>
            <option v-for="member in store.members.filter(row=>row.user_id!==form.responsibleId)" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name || 'Integrante' }}</option>
          </select></label>
          <p v-if="splitSummary" class="wide origin" aria-live="polite">{{ splitSummary }}</p>
        </div>
        <template v-if="isRule">
          <label>Dia do vencimento<input v-model="form.day" type="number" min="1" max="31" placeholder="A confirmar"></label>
          <label>Mês inicial<input v-model="form.start" type="month" required></label>
          <label>Mês final<input v-model="form.end" type="month"></label>
          <label class="check wide"><input v-model="form.active" type="checkbox"> Recorrência ativa</label>
        </template>
        <template v-else>
          <label>Competência<input v-model="form.month" type="month" required></label>
          <label>Vencimento<input v-model="form.due" type="date"></label>
          <label>Status<select v-model="form.status"><option v-for="status in statuses" :key="status">{{ status }}</option></select></label>
          <label>Quem pagou ou recebeu<select v-model="form.payerId">
            <option value="">Não informado</option>
            <option v-for="member in store.members" :key="member.user_id" :value="member.user_id">{{ member.profiles?.display_name || 'Integrante' }}</option>
          </select></label>
          <label>Data do pagamento<input v-model="form.paidOn" type="date"></label>
          <label class="check wide"><input v-model="form.review" type="checkbox"> Manter em revisão e fora dos totais</label>
        </template>
        <label class="wide">Observação<input v-model="form.note" maxlength="500"></label>
        <p v-if="item.source" class="origin wide">Origem: {{ item.source }}</p>
        <div v-if="item.id&&!isRule" class="wide"><EntryDeleteButton :entry="item"/></div>
      </div>
      <p id="form-error" role="alert">{{ error }}</p>
      <footer class="sheet-foot"><button type="button" @click="store.closeEditor()">Cancelar</button><button class="primary" type="submit" :disabled="store.updating">Salvar</button></footer>
    </form>
  </dialog>
</template>
