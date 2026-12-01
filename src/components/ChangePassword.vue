<script setup>
import { ref } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import PanelHead from './PanelHead.vue'

const auth=useAuthStore()
const open=ref(false), password=ref(''), confirmation=ref(''), code=ref('')
const needsCode=ref(false), codeSent=ref(false), error=ref(''), success=ref(false)
function close(){
  open.value=false
  password.value=''
  confirmation.value=''
  code.value=''
  needsCode.value=false
  codeSent.value=false
  error.value=''
}
async function sendCode(){
  error.value=''
  try {
    await auth.requestPasswordCode()
    codeSent.value=true
  } catch {
    error.value='Não foi possível enviar o código. Tente novamente em instantes.'
  }
}
async function submit(){
  if(auth.busy)return
  error.value=''
  if(password.value!==confirmation.value){error.value='As senhas precisam ser iguais.';return}
  try {
    await auth.changePassword(password.value,needsCode.value?code.value.trim():undefined)
    close()
    success.value=true
  } catch(issue) {
    if(issue.code==='reauthentication_needed'){
      needsCode.value=true
      return
    }
    error.value=({
      same_password:'Escolha uma senha diferente da atual.',
      weak_password:'Escolha uma senha mais forte.',
      reauthentication_not_valid:'Código inválido ou expirado. Solicite um novo código.',
    })[issue.code]||'Não foi possível trocar a senha. Tente novamente.'
  }
}
</script>

<template>
  <section class="box">
    <PanelHead title="Segurança da conta">
      <button v-if="!open" type="button" @click="open=true;success=false">Trocar senha</button>
    </PanelHead>
    <p v-if="success" class="body-copy" role="status">Senha atualizada.</p>
    <form v-if="open" class="body-copy access-form" @submit.prevent="submit">
      <label>Nova senha<input v-model="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Confirmar nova senha<input v-model="confirmation" type="password" minlength="8" required autocomplete="new-password"></label>
      <template v-if="needsCode">
        <p>Confirme a troca com um código enviado ao e-mail da sua conta.</p>
        <div><button type="button" :disabled="auth.busy" @click="sendCode">{{ codeSent?'Reenviar código':'Enviar código' }}</button></div>
        <p v-if="codeSent" role="status">Confira sua caixa de entrada.</p>
        <label>Código de confirmação<input v-model="code" required inputmode="numeric" autocomplete="one-time-code"></label>
      </template>
      <p v-if="error" class="danger" role="alert">{{ error }}</p>
      <div class="cluster">
        <button type="button" :disabled="auth.busy" @click="close">Cancelar</button>
        <button type="submit" class="primary" :disabled="auth.busy">Salvar nova senha</button>
      </div>
    </form>
  </section>
</template>
