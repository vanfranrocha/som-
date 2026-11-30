import { createClient } from '@supabase/supabase-js'

const url=import.meta.env?.VITE_SUPABASE_URL
const publicKey=import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY

// Reject secret and legacy service-role keys before constructing a client.
export function validPublicConfig(value,key) {
  try {
    const address=new URL(value)
    return !address.username&&!address.password&&(
      address.protocol==='https:'||(address.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(address.hostname))
    )&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
  } catch { return false }
}

export const supabase=validPublicConfig(url,publicKey)
  ? createClient(url,publicKey,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
  : null

export function take(result) {
  if(result.error)throw result.error
  return result.data
}
