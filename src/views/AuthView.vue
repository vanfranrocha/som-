<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Eye, EyeOff, LockKeyhole, Mail, UserRound, Wallet } from 'lucide-vue-next'
import { useAuthStore } from '../stores/auth.js'
const auth=useAuthStore(),route=useRoute(),router=useRouter()
const email=ref(''),password=ref(''),name=ref(''),feedback=ref(''),error=ref(''),showPassword=ref(false)
const titles={login:'Entrar',register:'Criar conta',forgot:'Recuperar senha',reset:'Redefinir senha'}
const subtitles={
  login:'Acesse sua conta no Minha Gestão.',
  register:'Crie sua conta no Minha Gestão.',
  forgot:'Receba um link para redefinir sua senha.',
  reset:'Escolha uma nova senha para sua conta.'
}
const page=computed(()=>route.name)
watch(page,()=>{password.value='';showPassword.value=false;feedback.value='';error.value=''})
async function submit(){
  feedback.value=''
  error.value=''
  try {
    switch(page.value){
      case 'login':
        await auth.signIn(email.value,password.value)
        if(auth.user)await router.replace(auth.pendingInvite||!auth.household?'/familia':'/painel')
        else error.value='Confirme seu e-mail e tente novamente.'
        break
      case 'register':
        await auth.register(email.value,password.value,name.value)
        feedback.value='Confira seu e-mail para confirmar o cadastro.'
        break
      case 'forgot':
        await auth.forgot(email.value)
        feedback.value='Se houver uma conta para este e-mail, o link de recuperação será enviado.'
        break
      case 'reset':
        await auth.reset(password.value)
        await router.replace(auth.household?'/painel':'/familia')
        break
    }
  } catch {
    error.value=page.value==='login'?'Não foi possível entrar. Confira o e-mail, a senha e a confirmação do cadastro.'
      :'Não foi possível concluir. Confira os campos ou solicite um novo link.'
  }
}
</script>
<template>
  <main class="auth-page">
    <section class="auth-frame" aria-labelledby="auth-title">
      <div class="auth-card">
        <div class="auth-symbol" aria-hidden="true"><span><Wallet :size="22" :stroke-width="1.7"/></span></div>
        <h1 id="auth-title">{{ titles[page] }}</h1>
        <p class="auth-subtitle">{{ subtitles[page] }}</p>

        <p v-if="!auth.configured" class="auth-feedback warning" role="alert">Configure a URL e a chave publicável do Supabase no arquivo .env.local.</p>
        <p v-if="page==='reset'&&!auth.recovery" class="auth-feedback warning" role="alert">Abra o link de recuperação no navegador em que você solicitou a redefinição.</p>

        <form class="auth-form" @submit.prevent="submit">
          <div v-if="page==='register'" class="auth-field">
            <label for="auth-name" class="visually-hidden">Seu nome</label>
            <UserRound class="field-icon" :size="16" aria-hidden="true"/>
            <input id="auth-name" v-model.trim="name" placeholder="Seu nome" required maxlength="100" autocomplete="name">
          </div>
          <div v-if="page!=='reset'" class="auth-field">
            <label for="auth-email" class="visually-hidden">E-mail</label>
            <Mail class="field-icon" :size="16" aria-hidden="true"/>
            <input id="auth-email" v-model.trim="email" type="email" placeholder="E-mail" required autocomplete="email">
          </div>
          <div v-if="page!=='forgot'" class="auth-field password-field">
            <label for="auth-password" class="visually-hidden">{{ page==='reset'?'Nova senha':'Senha' }}</label>
            <LockKeyhole class="field-icon" :size="16" aria-hidden="true"/>
            <input id="auth-password" v-model="password" :type="showPassword?'text':'password'" :placeholder="page==='reset'?'Nova senha':'Senha'" :minlength="page==='login'?undefined:8" required :autocomplete="page==='login'?'current-password':'new-password'">
            <button class="password-toggle" type="button" :aria-label="showPassword?'Ocultar senha':'Mostrar senha'" aria-controls="auth-password" @click="showPassword=!showPassword">
              <component :is="showPassword?EyeOff:Eye" :size="17" aria-hidden="true"/>
            </button>
          </div>
          <button class="auth-submit" type="submit" :disabled="auth.busy||!auth.configured||(page==='reset'&&!auth.recovery)">{{ auth.busy?'Aguarde…':titles[page] }}</button>
        </form>

        <p v-if="feedback" class="auth-feedback success" role="status">{{ feedback }}</p>
        <p v-if="error" class="auth-feedback warning" role="alert">{{ error }}</p>
        <RouterLink v-if="page==='login'||page==='reset'" to="/recuperar" class="auth-recover">{{ page==='reset'?'Solicitar novo link':'Esqueci a senha' }}</RouterLink>
      </div>
      <div class="auth-footer">
        <template v-if="page==='login'">Ainda não tem conta? <RouterLink to="/cadastro">Criar conta</RouterLink></template>
        <RouterLink v-else to="/login">Voltar para entrar</RouterLink>
      </div>
    </section>
  </main>
</template>

<style scoped>
.auth-page{
  min-height:100svh;width:100%;max-width:none;display:grid;place-items:center;
  padding:24px 16px;background:#fbfbfa;color:#242625;
}
.auth-frame{
  width:min(100%,356px);padding:5px 5px 0;border-radius:22px;background:#f0f1ef;
  box-shadow:0 12px 28px #24262508;
}
.auth-card{
  padding:24px clamp(16px,6vw,28px) 23px;border:1px solid #eaebe9;border-radius:17px;
  text-align:center;background:#fff;
}
.auth-symbol{
  display:grid;place-items:center;width:76px;height:76px;margin:0 auto 12px;
  background:radial-gradient(circle,#e1e4e0 1px,transparent 1.25px) center/7px 7px;
  -webkit-mask-image:radial-gradient(circle,#000 43%,transparent 74%);
  mask-image:radial-gradient(circle,#000 43%,transparent 74%);
}
.auth-symbol span{
  display:grid;place-items:center;width:42px;height:42px;border-radius:12px;color:#f9faf8;
  background:linear-gradient(145deg,#535957,#272d2a);
  box-shadow:0 3px 8px #2426253c,inset 0 0 0 1px #ffffff21;
}
.auth-card h1{font-size:23px;letter-spacing:-.042em;line-height:1.2;margin:0}
.auth-subtitle{color:#616763;font-size:13px;margin:6px 0 18px}
.auth-form{display:grid;gap:9px}
.auth-field{
  display:flex;align-items:center;gap:8px;padding-inline:10px;border:1px solid #e9ebe8;
  border-radius:8px;background:#f2f3f1;color:#545d58;text-align:left;
}
.auth-field:focus-within{border-color:#7d9588;background:#f9faf8}
.field-icon{flex:none}
.auth-field input{
  flex:1;min-width:0;width:100%;min-height:40px;margin:0;padding:0;
  background:transparent;border:0;border-radius:0;color:#242625;font-size:14px;outline:none;
}
.auth-field input::placeholder{color:#5d6560;opacity:1}
.auth-field input:focus{box-shadow:none}
.password-field{padding-right:4px}
.password-toggle{
  flex:none;width:34px;height:34px;display:grid;place-items:center;padding:0;
  color:#545d58;background:transparent;border:0;border-radius:6px;
}
.password-toggle:hover{color:#242625;background:#e5e7e4}
.auth-submit{
  min-height:42px;margin-top:3px;padding:8px 12px;border-radius:8px;
  border:1px solid #181a19;background:#181a19;color:#fff;font-size:14px;font-weight:650;
}
.auth-submit:hover:not(:disabled){border-color:#333936;background:#333936}
.auth-submit:disabled{opacity:.5;cursor:not-allowed}
.auth-recover{display:inline-block;margin-top:14px;color:#48524b;font-size:12px;text-decoration:underline;text-underline-offset:3px}
.auth-footer{padding:12px 10px 13px;text-align:center;color:#616763;font-size:12px}
.auth-footer a{color:#262c28;font-weight:650;text-decoration:underline;text-underline-offset:3px}
.auth-feedback{margin:0 0 12px;padding:8px 10px;border-radius:8px;text-align:left;font-size:12px}
.auth-form+.auth-feedback{margin:12px 0 0}
.auth-feedback.warning{background:#f7eee9;color:#743b24}
.auth-feedback.success{background:#edf4ec;color:#27523a}
.visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
</style>
