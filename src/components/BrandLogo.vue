<script setup>
const logoUrl=import.meta.env.BASE_URL+'logo_some.png'
</script>

<template>
  <span class="brand-logo">
    <img :src="logoUrl" width="2172" height="724" alt="Somê">
  </span>
</template>

<style scoped>
.brand-logo{position:relative;display:block;width:142px;max-width:100%;aspect-ratio:3.65;overflow:hidden;mix-blend-mode:multiply}
.brand-logo img{position:absolute;inset:50% auto auto 50%;width:145%;max-width:none;height:auto;transform:translate(-50%,-50%)}
</style>
