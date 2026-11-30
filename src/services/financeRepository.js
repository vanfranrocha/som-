import { supabase, take } from './supabase.js'
import { emptyState } from './storage.js'

const table={entry:'financial_entries',rule:'financial_rules',investment:'financial_investments',issue:'financial_history_issues',closing:'financial_history_closings'}
const dateMonth=date=>date?.slice(0,7)||''
const firstDay=month=>month?month+'-01':null
function common(row) {
  return {id:row.id,scope:row.scope,revision:Number(row.revision),ownerId:row.owner_id,legacyRef:row.legacy_ref,
    createdAt:row.created_at,createdBy:row.created_by,updatedBy:row.updated_by,updatedAt:row.updated_at}
}
export function decode(kind,row) {
  const metadata=common(row)
  if(kind==='investment')return {...metadata,cdi:Number(row.cdi),emergency:Number(row.emergency),house:Number(row.house),
    emergency_name:row.emergency_name,house_name:row.house_name,
    emergency_cdi:row.emergency_cdi==null?null:Number(row.emergency_cdi),house_cdi:row.house_cdi==null?null:Number(row.house_cdi)}
  if(kind==='closing')return {...metadata,month:dateMonth(row.month),source:row.source,reportedBalance:Number(row.reported_balance)}
  if(kind==='issue')return {...metadata,issue:[row.year,row.month_number,row.source,row.reason]}
  const details={...metadata,name:row.name,type:row.kind,category:row.category,amount:Number(row.amount),note:row.note,
    split:row.split_mode?{mode:row.split_mode,...(row.split_mode==='fixed'?{cents:Number(row.split_cents)}:{})}:undefined,
    responsibleId:row.responsible_id,splitParticipantId:row.split_participant_id}
  return kind==='rule'?{...details,day:row.day,start:dateMonth(row.starts_on),end:dateMonth(row.ends_on),active:row.active}
    :{...details,month:dateMonth(row.month),due:row.due||'',paidOn:row.paid_on||'',status:row.status,review:row.review,
      source:row.source,installments:row.installments,paidInstallments:row.paid_installments,payerId:row.payer_id,ruleId:row.rule_id}
}
export function encode(kind,row) {
  const identity={scope:row.scope}
  if(kind==='investment')return {...identity,cdi:row.cdi,emergency:row.emergency,house:row.house,...Object.fromEntries(
    ['emergency_name','house_name','emergency_cdi','house_cdi'].flatMap(key=>row[key]==null?[]:[[key,row[key]]]))}
  if(kind==='issue')return {...identity,year:row.issue[0],month_number:row.issue[1],source:row.issue[2],reason:row.issue[3]}
  const commonFields={...identity,name:row.name,kind:row.type,category:row.category,amount:row.amount,note:row.note||'',
    split_mode:row.split?.mode||null,split_cents:row.split?.mode==='fixed'?row.split.cents:null,
    responsible_id:row.responsibleId,split_participant_id:row.splitParticipantId||null}
  return kind==='rule'?{...commonFields,day:row.day??null,starts_on:firstDay(row.start),ends_on:firstDay(row.end),active:row.active}
    :{...commonFields,month:firstDay(row.month),due:row.due||null,paid_on:row.paidOn||null,status:row.status,
      review:row.review,source:row.source||null,installments:row.installments??null,paid_installments:row.paidInstallments??null,
      payer_id:row.payerId||null,rule_id:row.ruleId||null}
}
async function pageAll(client,kind,household,signal) {
  const rows=[]
  // Keyset pagination avoids PostgREST's maximum rows and OFFSET drift.
  let cursor
  for(;;) {
    let query=client.from(table[kind]).select('*').eq('household_id',household).order('id').limit(200)
    if(cursor)query=query.gt('id',cursor)
    const page=take(await query.abortSignal(signal))
    rows.push(...page.map(row=>decode(kind,row)))
    if(!page.length)return rows
    cursor=page.at(-1).id
  }
}
export function createFinanceRepository(client=supabase) {
  return {
    async read(household,signal) {
      const [entries,rules,investments,issues,closingRows]=await Promise.all(
        ['entry','rule','investment','issue','closing'].map(async kind=>{
          try {return await pageAll(client,kind,household,signal)}
          catch(error){
            if(kind==='closing'&&['42P01','PGRST205'].includes(error.code))return []
            throw error
          }
        }))
      entries.sort((a,b)=>b.month.localeCompare(a.month)||b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id))
      return {...emptyState(),entries,rules,investmentRows:investments,issueRows:issues,closingRows}
    },
    async change(household,kind,row) {
      const fields=encode(kind,row)
      const result=row.id?await client.from(table[kind]).update(fields).eq('household_id',household).eq('id',row.id).eq('revision',row.revision).select().maybeSingle()
        :await client.from(table[kind]).insert({...fields,household_id:household}).select().single()
      const changed=take(result)
      if(!changed)throw new Error('Este registro mudou ou não está mais disponível. Confira os dados atualizados.')
      return decode(kind,changed)
    },
    async remove(household,kind,row) {
      const removed=take(await client.from(table[kind]).delete().eq('household_id',household).eq('id',row.id).eq('revision',row.revision).select('id').maybeSingle())
      if(!removed)throw new Error('Este registro mudou ou não está mais disponível. Confira os dados atualizados.')
    },
    async post(household,month,ids) {
      return take(await client.rpc('post_financial_occurrences',{p_household:household,p_month:firstDay(month),p_rule_ids:ids}))
    },
    async saveReserve(household,reserve,settings){
      return take(await client.rpc('save_financial_reserve',{
        p_household:household,p_key:reserve.key,p_source:reserve.id||null,p_revision:reserve.revision||null,
        p_scope:settings.scope,p_name:settings.name,p_amount:settings.amount,p_cdi:settings.cdi
      }))
    },
    async classifyEntries(household,entries,category,clearReview) {
      return take(await client.rpc('classify_financial_entries',{
        p_household:household,p_entries:entries,p_category:category||null,p_clear_review:clearReview
      }))
    },
    async importBackup(household,batch) {
      return take(await client.rpc(batch.closings?.length?'import_financial_history':'import_financial_backup',{p_household:household,p_batch:batch}))
    }
  }
}
