import { ref, shallowRef, computed } from 'vue'
import { defineStore } from 'pinia'
import { supabase, take } from '../services/supabase.js'

const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
export const inviteCode = value => uuid.test(value)?value:''
export function authDestination({configured,user,recovery,household,checking,pendingInvite},route) {
  if(checking)return true
  if(!configured)return route==='login'?true:{name:'login'}
  if(recovery&&route!=='reset')return {name:'reset'}
  if(!user)return ['login','register','forgot','reset'].includes(route)?true:{name:'login'}
  if(['login','register','forgot'].includes(route))return {name:household&&!pendingInvite?'dashboard':'family'}
  if(!household&&!['family','reset'].includes(route))return {name:'family'}
  return true
}
export function createAuthStore(client=supabase) {
  return defineStore('auth',()=>{
  const user=shallowRef(null), households=ref([]), household=ref(null), members=ref([]), invites=ref([])
  const recovery=ref(false), busy=ref(false), setupError=ref(''), pendingInvite=ref('')
  const configured=!!client
  const checking=ref(configured)
  const selected=computed(()=>households.value.find(row=>row.households.id===household.value))
  const isOwner=computed(()=>selected.value?.role==='owner')
  let generation=0, initial, currentVerification
  function clear() {
    generation++
    user.value=null
    household.value=null
    households.value=[]
    members.value=[]
    invites.value=[]
    recovery.value=false
    busy.value=false
    setupError.value=''
    pendingInvite.value=''
  }
  async function loadMembers() {
    const h=household.value, identity=user.value?.id
    if(!h||!identity)return
    const rows=take(await client.from('household_members').select('user_id,role,profiles(display_name)').eq('household_id',h))
    if(h===household.value&&identity===user.value?.id)members.value=rows
  }
  async function refreshFamilies() {
    const identity=user.value?.id
    if(!identity)return
    const rows=take(await client.from('household_members').select('role,households(id,name)').eq('user_id',identity).order('created_at'))
    if(user.value?.id!==identity)return
    households.value=rows
    if(!rows.some(row=>row.households.id===household.value))household.value=rows[0]?.households.id??null
    await loadMembers()
  }
  async function verify(session,event) {
    if(!session){clear();return}
    if(event==='PASSWORD_RECOVERY')recovery.value=true
    if(user.value?.id===session.user.id&&event==='TOKEN_REFRESHED'&&household.value)return
    const run=++generation
    try {
      const result=await client.auth.getUser()
      if(run!==generation)return
      if(result.error||!result.data.user?.email_confirmed_at||result.data.user.id!==session.user.id){clear();return}
      const verified=result.data.user
      const changed=user.value?.id!==verified.id
      if(changed){household.value=null;households.value=[];members.value=[];invites.value=[]}
      user.value=verified
      if(recovery.value)return
      setupError.value=''
      if(changed||!households.value.length) {
        take(await client.rpc('ensure_profile'))
        if(run===generation)await refreshFamilies()
      }
    } catch {
      if(run===generation)setupError.value='Não foi possível carregar sua família. Confira as migrations do Supabase e tente novamente.'
    }
  }
  function checkSession(session,event) {
    checking.value=true
    const previous=currentVerification
    const verification=(async()=>{
      // Run outside the Supabase auth callback and preserve event order.
      await new Promise(resolve=>setTimeout(resolve,0))
      await previous
      if(currentVerification===verification)await verify(session,event)
    })()
    currentVerification=verification
    void verification.finally(()=>{
      if(currentVerification===verification)checking.value=false
    })
  }
  async function initialize() {
    if(!configured)return
    initial??=new Promise(resolve=>{
      client.auth.onAuthStateChange((event,session)=>{
        if(event==='SIGNED_OUT'){
          currentVerification=null
          clear()
          checking.value=false
          resolve()
          return
        }
        if(event==='PASSWORD_RECOVERY')recovery.value=true
        if(event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='TOKEN_REFRESHED'||event==='PASSWORD_RECOVERY'||event==='USER_UPDATED'){
          checkSession(session,event)
          resolve()
        }
      })
    })
    await initial
    let observed
    do {
      observed=currentVerification
      await observed
    } while(observed!==currentVerification)
  }
  async function operation(fn) {
    if(!configured)throw new Error('Configure a URL e a publishable key do Supabase.')
    if(busy.value)return null
    busy.value=true
    try{return await fn()}finally{busy.value=false}
  }
  const origin=()=>new URL(import.meta.env.BASE_URL,window.location.origin).href
  const signIn=(email,password)=>operation(async()=>{
    const result=take(await client.auth.signInWithPassword({email,password}))
    if(user.value?.id!==result.user?.id)checkSession(result.session,'SIGNED_IN')
    await initialize()
    return result
  })
  const register=(email,password,name)=>operation(async()=>take(await client.auth.signUp({
    email,password,options:{data:{display_name:name},emailRedirectTo:origin()}
  })))
  const forgot=email=>operation(async()=>take(await client.auth.resetPasswordForEmail(email,{redirectTo:new URL('redefinir',origin()).href})))
  const reset=password=>operation(async()=>{
    if(!recovery.value||!user.value)throw new Error('Solicite um link de recuperação válido neste navegador.')
    const result=take(await client.auth.updateUser({password}))
    recovery.value=false
    take(await client.rpc('ensure_profile'))
    await refreshFamilies()
    return result
  })
  const changePassword=(password,nonce)=>operation(async()=>{
    if(!user.value||recovery.value)throw new Error('Entre na sua conta para trocar a senha.')
    if(password.length<8)throw new Error('Use pelo menos 8 caracteres.')
    return take(await client.auth.updateUser({password,...(nonce?{nonce}:{})}))
  })
  const requestPasswordCode=()=>operation(async()=>{
    if(!user.value||recovery.value)throw new Error('Entre na sua conta para trocar a senha.')
    return take(await client.auth.reauthenticate())
  })
  const logout=()=>operation(async()=>{
    const result=await client.auth.signOut({scope:'local'})
    clear()
    take(result)
  })
  const selectFamily=async id=>{
    if(!households.value.some(row=>row.households.id===id))return
    household.value=id
    members.value=[]
    invites.value=[]
    await loadMembers()
  }
  const createFamily=name=>operation(async()=>{
    const id=take(await client.rpc('create_household',{p_name:name}))
    await refreshFamilies()
    await selectFamily(id)
  })
  const accept=token=>operation(async()=>{
    if(!inviteCode(token))throw new Error('Informe o código válido do convite.')
    const id=take(await client.rpc('accept_household_invitation',{p_token:token}))
    pendingInvite.value=''
    await refreshFamilies()
    await selectFamily(id)
  })
  const refreshInvites=async()=>{
    const h=household.value
    if(!h||!isOwner.value)return
    const rows=take(await client.from('household_invitations').select('id,email,created_at,expires_at,accepted_at,revoked_at').eq('household_id',h).order('created_at',{ascending:false}).limit(50))
    if(h===household.value&&isOwner.value)invites.value=rows
  }
  const invite=email=>operation(async()=>{
    const code=take(await client.rpc('create_household_invitation',{p_household:household.value,p_email:email}))
    return code
  })
  const revoke=id=>operation(async()=>{
    take(await client.rpc('revoke_household_invitation',{p_id:id}))
    await refreshInvites()
  })
  const renameProfile=name=>operation(async()=>{
    take(await client.from('profiles').update({display_name:name}).eq('id',user.value.id))
    await loadMembers()
  })
  return {user,household,households,members,invites,recovery,busy,setupError,configured,checking,pendingInvite,selected,isOwner,
    initialize,signIn,register,forgot,reset,changePassword,requestPasswordCode,logout,selectFamily,createFamily,accept,invite,revoke,refreshInvites,refreshFamilies,renameProfile}
})
}
export const useAuthStore=createAuthStore()
