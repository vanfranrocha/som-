<script setup>
import { useFinanceStore } from '../stores/finance.js'
import { brl, spouseShare } from '../utils/finance.js'
const store=useFinanceStore()
defineProps({row:{type:Object,required:true}})
</script>
<template>
  <small v-if="row.split?.mode && row.split.mode!=='custom'">Total {{ brl(row.amount) }} · {{ store.memberName(row.splitParticipantId) || 'Outra parte' }} {{ brl(spouseShare(row)) }}</small>
</template>
