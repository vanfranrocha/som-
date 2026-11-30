<script setup>
defineProps({title:{type:String,required:true},subtitle:String})
</script>
<template>
  <div class="panel-head"><div><h2>{{ title }}</h2><p v-if="subtitle">{{ subtitle }}</p></div><slot /></div>
</template>
