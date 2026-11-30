<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import PanelHead from '../components/PanelHead.vue'
const auth=useAuthStore(),router=useRouter()
const householdName=ref(''),email=ref(''),inviteInput=ref(auth.pendingInvite),profile=ref(''),link=ref(''),error=ref(''),notice=ref('')
const self=computed(()=>auth.members.find(row=>row.user_id===auth.user?.id))
watch(self,row=>{if(row)profile.value=row.profiles?.display_name||''},{immediate:true})
watch(()=>auth.pendingInvite,value=>{if(value)inviteInput.value=value})
async function perform(fn,success=''){
  error.value=''
  notice.value=''
  try{await fn();notice.value=success}
  catch(err){error.value=typeof err.message==='string'?err.message:'Não foi possível concluir a operação.'}
}
async function reloadInvites(){
  link.value=''
  if(auth.isOwner)await perform(()=>auth.refreshInvites())
}
watch(()=>auth.household,reloadInvites)
onMounted(reloadInvites)
async function sendInvite(){
  await perform(async()=>{
    const code=await auth.invite(email.value)
    if(!code)return
    const url=new URL('familia',new URL(import.meta.env.BASE_URL,window.location.origin))
    url.hash='convite='+code
    link.value=url.href
    email.value=''
    await auth.refreshInvites()
  },'Convite criado. Envie o link somente à pessoa convidada.')
}
const status=row=>row.accepted_at?'Aceito':row.revoked_at?'Revogado':Date.parse(row.expires_at)<=Date.now()?'Expirado':'Pendente'
</script>
<template>
  <main class="family-page page-stack">
    <header class="top"><div><div class="eyebrow">MINHA GESTÃO</div><h1>Perfil e família</h1></div><div class="cluster">
      <RouterLink v-if="auth.household" class="text-button" to="/painel">Voltar ao painel</RouterLink>
      <button type="button" :disabled="auth.busy" @click="perform(async()=>{await auth.logout();await router.replace('/login')})">Sair da sessão</button>
    </div></header>
    <p v-if="auth.setupError" class="notice warn" role="alert">{{ auth.setupError }} <button type="button" @click="perform(()=>auth.refreshFamilies())">Tentar novamente</button></p>
    <p v-if="error" class="notice warn" role="alert">{{ error }}</p><p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <section v-if="auth.households.length" class="box">
      <PanelHead title="Ambiente selecionado"/>
      <div class="body-copy">
        <p v-if="auth.user?.email">Sua conta: <strong>{{ auth.user.email }}</strong></p>
        <label>Família<select :value="auth.household" :disabled="auth.busy" @change="perform(()=>auth.selectFamily($event.target.value))">
          <option v-for="item in auth.households" :key="item.households.id" :value="item.households.id">{{ item.households.name }}</option>
        </select></label>
        <ul><li v-for="member in auth.members" :key="member.user_id">{{ member.profiles?.display_name || 'Integrante' }} · {{ member.role==='owner'?'Responsável pelo ambiente':'Integrante' }}</li></ul>
        <form class="access-form" @submit.prevent="perform(()=>auth.renameProfile(profile),'Perfil atualizado.')"><label>Nome do perfil<input v-model.trim="profile" required maxlength="100"></label><button type="submit" :disabled="auth.busy">Salvar nome</button></form>
      </div>
    </section>
    <div class="split">
      <section class="box"><PanelHead title="Criar família"/><form class="body-copy access-form" @submit.prevent="perform(()=>auth.createFamily(householdName),'Família criada.')"><label>Nome do ambiente<input v-model.trim="householdName" maxlength="100" required></label><button class="primary" :disabled="auth.busy">Criar ambiente</button></form></section>
      <section class="box"><PanelHead title="Aceitar convite"/><form class="body-copy access-form" @submit.prevent="perform(()=>auth.accept(inviteInput.trim()),'Convite aceito.')"><label>Código recebido<input v-model.trim="inviteInput" maxlength="36" required autocomplete="off"></label><button class="primary" :disabled="auth.busy">Aceitar convite</button></form></section>
    </div>
    <section v-if="auth.isOwner" class="box">
      <PanelHead title="Convidar integrante" subtitle="O convite só pode ser usado pelo e-mail informado e expira em 48 horas."/>
      <div class="body-copy">
        <form class="access-form" @submit.prevent="sendInvite"><label>E-mail da pessoa convidada<input v-model.trim="email" type="email" required></label><button class="primary" :disabled="auth.busy">Gerar link</button></form>
        <label v-if="link">Link do convite<input :value="link" readonly @focus="$event.target.select()"></label>
        <ul v-if="auth.invites.length"><li v-for="row in auth.invites" :key="row.id">{{ row.email }} · {{ status(row) }} <button v-if="status(row)==='Pendente'" type="button" :disabled="auth.busy" @click="perform(()=>auth.revoke(row.id),'Convite revogado.')">Revogar</button></li></ul>
      </div>
    </section>
  </main>
</template>
