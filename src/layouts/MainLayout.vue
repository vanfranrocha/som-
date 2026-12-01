<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, ChevronLeft, ChevronRight, Copy, Plus } from 'lucide-vue-next'
import { useAuthStore } from '../stores/auth.js'
import { useFinanceStore } from '../stores/finance.js'
import { monthLabel, monthValid, shiftMonth } from '../utils/finance.js'
import AppSidebar from '../components/AppSidebar.vue'
import CopyMonthDialog from '../components/CopyMonthDialog.vue'
import FinanceEditor from '../components/FinanceEditor.vue'
const route=useRoute(), router=useRouter(), store=useFinanceStore(), auth=useAuthStore()
const copyMonthOpen=ref(false)
watch(()=>route.name,()=>{copyMonthOpen.value=false})
function showCopiedMonth(){
  copyMonthOpen.value=false
  void router.replace({name:'transactions',query:{period:'month'}})
}
const email=computed(()=>auth.user?.email||'')
const profileName=computed(()=>{
  const profile=auth.members.find(member=>member.user_id===auth.user?.id)?.profiles
  return profile?.display_name?.trim()||email.value.split('@')[0]||'Minha conta'
})
const initials=computed(()=>{
  const words=profileName.value.split(/\s+/)
  return [words[0],words.length>1?words.at(-1):''].filter(Boolean)
    .map(word=>Array.from(word)[0]).join('').toLocaleUpperCase('pt-BR')
})
const refresh=()=>{if(document.visibilityState==='visible')void store.refresh()}
onMounted(()=>window.addEventListener('focus',refresh))
onBeforeUnmount(()=>window.removeEventListener('focus',refresh))
const heading=computed(()=>route.meta.title||'Minha Gestão')
const isFamily=computed(()=>route.name==='family')
const showMonth=computed(()=>!['investments','backup'].includes(route.name))
function moveMonth(step) {
  const next=shiftMonth(store.month,step)
  if(monthValid(next))store.month=next
}
function pickMonth(event) {
  if(monthValid(event.target.value))store.month=event.target.value
  else event.target.value=store.month
}
</script>
<template>
  <div class="app-layout">
    <AppSidebar/>
    <main>
      <header class="top">
        <div class="heading-group"><h1 id="heading">{{ heading }}</h1><p v-if="route.name==='dashboard'" class="heading-period">{{ monthLabel(store.month) }}</p></div>
        <RouterLink v-if="auth.user" :to="{name:'family'}" class="top-profile" aria-label="Abrir Perfil e família">
          <span class="top-profile-copy">
            <strong>{{ profileName }}</strong>
            <small v-if="email" :title="email">{{ email }}</small>
          </span>
          <span class="top-profile-avatar" aria-hidden="true">{{ initials }}</span>
          <ChevronDown :size="14" aria-hidden="true"/>
        </RouterLink>
        <div v-if="!isFamily" class="actions">
          <div v-if="showMonth" class="period">
            <button type="button" aria-label="Mês anterior" @click="moveMonth(-1)"><ChevronLeft :size="18" aria-hidden="true"/></button>
            <input type="month" aria-label="Competência" :value="store.month" @change="pickMonth">
            <button type="button" aria-label="Próximo mês" @click="moveMonth(1)"><ChevronRight :size="18" aria-hidden="true"/></button>
          </div>
          <label v-if="route.name!=='investments'" class="context-select">Contexto<select :value="store.context" @change="store.setContext($event.target.value)">
            <option value="all">Meu mês com rateios</option><option value="personal">Apenas individuais</option><option value="shared">Finanças da família</option>
          </select></label>
          <button v-if="route.name==='transactions'" type="button" :disabled="!store.loaded||store.updating" @click="copyMonthOpen=true">
            <Copy :size="15" aria-hidden="true"/> Copiar de outro mês
          </button>
          <button type="button" class="primary" :disabled="!store.loaded||store.updating" @click="store.openEditor('entry')"><Plus :size="16" aria-hidden="true"/> Novo lançamento</button>
        </div>
      </header>
      <div v-if="!isFamily&&store.loadError" class="notice warn" role="alert">{{ store.loadError }} <button type="button" @click="store.refresh()">Tentar novamente</button></div>
      <p v-if="!isFamily&&store.loading" role="status">Carregando registros financeiros…</p>
      <RouterView v-if="isFamily||store.loaded"/>
    </main>
    <FinanceEditor v-if="store.editor"/>
    <CopyMonthDialog v-if="copyMonthOpen" @close="copyMonthOpen=false" @copied="showCopiedMonth"/>
    <div id="message" role="status" aria-live="polite">{{ store.message }}</div>
  </div>
</template>
