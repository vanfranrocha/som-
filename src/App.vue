<script setup>
import { watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { useAuthStore, authDestination } from './stores/auth.js'
import { useFinanceStore } from './stores/finance.js'
const router=useRouter(),auth=useAuthStore(),finance=useFinanceStore()
watch([()=>auth.user?.id,()=>auth.household,()=>auth.recovery,()=>auth.checking],()=>{
  const route=router.currentRoute.value.name
  const destination=authDestination(auth,route)
  if(route&&destination!==true)void router.replace(destination)
  finance.bind(auth.recovery?null:auth.household,auth.user?.id)
},{immediate:true,flush:'sync'})
watch(()=>auth.members,rows=>{finance.members=rows},{immediate:true})
</script>
<template><RouterView/></template>
