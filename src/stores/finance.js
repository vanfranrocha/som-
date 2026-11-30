import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { emptyState } from '../services/storage.js'
import { createFinanceRepository } from '../services/financeRepository.js'
import { planMonthCopy, prepareMonthCopy } from '../services/copyMonth.js'
import { prepareImport, exportState } from '../services/financeBackup.js'
import { types, statuses, categories, today, normalize, monthValid, dayValid, dateFor,
  parseAmount, accountedAmount, validSplit, scheduled, canPost, investmentValid } from '../utils/finance.js'

const emptyRemote=()=>({...emptyState(),investmentRows:[],issueRows:[],closingRows:[]})
const inContext=(row,context)=>context==='all'||row.scope===context
export function createFinanceStore(repository=createFinanceRepository(),id='finance') {
  return defineStore(id,()=>{
    const remote=shallowRef(emptyRemote())
    const household=ref(null), userId=ref(null), members=ref([])
    const month=ref(today().slice(0,7)), context=ref('all')
    const message=ref(''), loadError=ref(''), loading=ref(false), updating=ref(false), loaded=ref(false)
    const editor=ref(null)
    let generation=0, request, polling, timeout
    const data=computed(()=>{
      const entries=remote.value.entries.filter(row=>inContext(row,context.value))
      const rules=remote.value.rules.filter(row=>inContext(row,context.value))
      const investmentRows=remote.value.investmentRows.filter(row=>inContext(row,context.value))
      const issueRows=remote.value.issueRows.filter(row=>inContext(row,context.value))
      const investments=investmentRows.reduce((total,row)=>({...total,emergency:total.emergency+row.emergency,house:total.house+row.house}),{...emptyState().investments})
      const closingRows=(remote.value.closingRows||[]).filter(row=>inContext(row,context.value))
      return {...remote.value,entries,rules,investmentRows,issueRows,closingRows,issues:issueRows.map(row=>row.issue),investments}
    })
    const importSources=computed(()=>remote.value.entries.map(({id,legacyRef,source})=>({id,legacyRef,source})))
    const walletRows=computed(()=>remote.value.investmentRows)
    const reserveEntries=computed(()=>remote.value.entries.filter(row=>row.type==='Transferência'&&!row.review))
    const amountFor=row=>accountedAmount(row,userId.value,context.value)
    const entries=computed(()=>data.value.entries.filter(row=>row.month===month.value))
    const eligible=(target,rules=data.value.rules)=>rules.filter(rule=>scheduled(target,remote.value.entries.filter(entry=>entry.scope===rule.scope),[rule]).length)
    const agenda=computed(()=>eligible(month.value))
    function notify(text) {
      message.value=text
      clearTimeout(timeout)
      timeout=setTimeout(()=>message.value='',5000)
    }
    function detach() {
      generation++
      request?.abort()
      request=null
      clearInterval(polling)
      clearTimeout(timeout)
      remote.value=emptyRemote()
      household.value=null
      userId.value=null
      members.value=[]
      loaded.value=false
      loading.value=false
      updating.value=false
      loadError.value=''
      message.value=''
      editor.value=null
      context.value='all'
      month.value=today().slice(0,7)
    }
    async function refresh({afterMutation=false}={}) {
      if(!household.value||(updating.value&&!afterMutation)||request)return
      const run=generation, h=household.value
      const controller=new AbortController()
      request=controller
      loading.value=!loaded.value
      try {
        const state=await repository.read(h,controller.signal)
        if(run===generation){
          remote.value=state
          if(editor.value?.item.id){
            const records=editor.value.kind==='rule'?state.rules:state.entries
            if(!records.some(row=>row.id===editor.value.item.id))closeEditor()
          }
          loaded.value=true
          loadError.value=''
          return true
        }
      } catch {
        if(run===generation&&!controller.signal.aborted)loadError.value='Não foi possível atualizar os dados financeiros. Tente novamente.'
      } finally {
        if(request===controller){
          request=null
          loading.value=false
        }
      }
    }
    function bind(h,u) {
      if(h===household.value&&u===userId.value)return
      detach()
      if(!h||!u)return
      household.value=h
      userId.value=u
      void refresh()
      polling=setInterval(()=>{
        if(typeof document==='undefined'||document.visibilityState==='visible')void refresh()
      },12000)
    }
    function setContext(next) {
      if(!['all','personal','shared'].includes(next))return
      editor.value=null
      context.value=next
    }
    async function mutation(operation,success) {
      if(!household.value||updating.value||!loaded.value)return {ok:false,error:'Aguarde o carregamento da família.'}
      const run=generation,h=household.value
      request?.abort()
      request=null
      updating.value=true
      try {
        const result=await operation(h)
        if(run!==generation)return {ok:false,error:''}
        const refreshed=await refresh({afterMutation:true})
        if(run!==generation)return {ok:false,error:''}
        if(success)notify(typeof success==='function'?success(result):success)
        if(!refreshed)loadError.value='A gravação foi concluída. Recarregue para consultar os dados atualizados.'
        return {ok:true,result,refreshed:!!refreshed}
      } catch(error) {
        if(run!==generation)return {ok:false,error:''}
        await refresh({afterMutation:true})
        if(run!==generation)return {ok:false,error:''}
        const message=error.code==='23505'?'Já existe um registro equivalente. Confira a lista atualizada.'
          : error.code==='40001'?'O registro mudou. Abra a versão atualizada e tente novamente.'
          : error.code==='23503'?'A operação afetaria um relacionamento existente. Confira o escopo ou os vínculos da recorrência.'
          : error.code==='42501'?'Sua sessão ou permissão não autoriza esta operação.'
          : ['PGRST202','22P02'].includes(error.code)?'A configuração do banco ainda não oferece esta operação ou categoria.'
          : error.code?'Não foi possível gravar. Confira os valores e tente novamente.'
          : error.message||'Não foi possível gravar.'
        notify(message)
        return {ok:false,error:message}
      } finally {if(run===generation)updating.value=false}
    }
    function openEditor(kind,item={}) {
      if(!loaded.value||updating.value)return
      editor.value={kind,item:{scope:context.value==='shared'?'shared':'personal',responsibleId:userId.value,...item}}
    }
    function canJoinExpense(row) {
      return row.scope==='shared'&&row.type==='Despesa'&&row.amount>0&&userId.value&&
        row.responsibleId!==userId.value&&!row.splitParticipantId
    }
    function joinExpense(row) {
      if(!canJoinExpense(row))return
      openEditor('entry',{...row,splitParticipantId:userId.value,split:row.split||{mode:'fixed'}})
    }
    function closeEditor() { editor.value=null }
    function previewRule(rule) {
      if(!agenda.value.some(item=>item.id===rule.id))return
      openEditor('entry',{name:rule.name,type:rule.type,category:rule.category,amount:rule.amount||null,split:rule.split,
        due:dateFor(month.value,rule.day),ruleId:rule.id,scope:rule.scope,responsibleId:rule.responsibleId,
        splitParticipantId:rule.splitParticipantId,plannedWithoutAmount:!rule.amount,note:'Gerado pela agenda de recorrências.'})
    }
    async function saveEditor(form) {
      if(!editor.value)return ''
      const {kind,item}=editor.value
      const rule=kind==='rule', collection=rule?'rules':'entries'
      const records=remote.value[collection]
      const original=records.find(record=>record.id===item.id)
      if(item.id&&(!original||original.revision!==item.revision))return 'O registro mudou. Feche o formulário e abra a versão atualizada.'
      const amount=parseAmount(form.amount),name=form.name.trim()
      if(item.plannedWithoutAmount&&!(amount>0))return 'Informe o valor desta conta antes de lançar.'
      if(!name||!Number.isSafeInteger(amount)||amount<0&&(rule||original?.amount!==amount))return 'Preencha a descrição e um valor válido em reais.'
      if(!types.includes(form.type)||!categories.includes(form.category))return 'Selecione um tipo e uma categoria válidos.'
      if(!['shared','personal'].includes(form.scope)||!members.value.some(member=>member.user_id===form.responsibleId))return 'Selecione o escopo e uma pessoa responsável da família.'
      if((item.ruleId||original?.ruleId)&&form.scope!==item.scope)return 'Uma ocorrência deve manter o escopo da sua recorrência.'
      const row={...original,name,amount,type:form.type,category:form.category,note:form.note.trim(),scope:form.scope,responsibleId:form.responsibleId}
      const mode=row.type==='Despesa'?form.splitMode:'none'
      if(mode!=='none'){
        row.split=mode==='fixed'?{mode,cents:parseAmount(form.spouse)}:{mode}
        if(!validSplit(row,rule))return 'Informe uma contribuição entre zero e o valor total da conta.'
      } else delete row.split
      row.splitParticipantId=row.split&&form.splitParticipantId?form.splitParticipantId:null
      if(row.splitParticipantId&&!members.value.some(member=>member.user_id===row.splitParticipantId))return 'Selecione uma pessoa da família para o rateio.'
      if(row.splitParticipantId===row.responsibleId)return 'Selecione outra pessoa como participante do rateio.'
      if(rule) {
        const {start,end,active}=form, day=form.day===''?null:Number(form.day)
        if(!monthValid(start)||end&&(!monthValid(end)||end<start))return 'Informe um período válido para a recorrência.'
        if(day!==null&&(!Number.isInteger(day)||day<1||day>31))return 'Informe um dia entre 1 e 31.'
        if(records.some(record=>record.id!==row.id&&record.scope===row.scope&&record.type===row.type&&normalize(record.name)===normalize(name)))return 'Já existe uma recorrência com este nome, tipo e escopo.'
        Object.assign(row,{start,end,active,day})
      } else {
        const {month:period,due,paidOn,status,review}=form
        if(!monthValid(period)||due&&!dayValid(due)||paidOn&&!dayValid(paidOn))return 'Confira a competência e o vencimento.'
        if(!statuses.includes(status))return 'Selecione um status válido.'
        if(!original&&item.ruleId&&!eligible(period,remote.value.rules).some(rule=>rule.id===item.ruleId))return 'Esta previsão já foi lançada ou está fora da vigência da regra.'
        Object.assign(row,{month:period,due,paidOn,status,review,payerId:form.payerId||null})
        if(item.ruleId)row.ruleId=item.ruleId
      }
      const result=await mutation(h=>repository.change(h,kind,row),rule?'Recorrência salva.':'Lançamento salvo.')
      if(!result.ok)return result.error
      if(!rule)month.value=row.month
      closeEditor()
      return ''
    }
    async function deleteEntry(entry) {
      const result=await mutation(h=>repository.remove(h,'entry',entry),'Lançamento excluído.')
      if(result.ok)closeEditor()
    }
    function settle(entry) {
      return mutation(h=>repository.change(h,'entry',{...entry,status:entry.type==='Receita'?'Recebido':'Pago',paidOn:entry.paidOn||today(),payerId:entry.payerId||userId.value}),'Status atualizado.')
    }
    function toggle(rule) {
      return mutation(h=>repository.change(h,'rule',{...rule,active:!rule.active}),rule.active?'Recorrência pausada.':'Recorrência ativada.')
    }
    function postAgenda() {
      const ids=agenda.value.filter(canPost).map(rule=>rule.id)
      if(ids.length)return mutation(h=>repository.post(h,month.value,ids),count=>count===1?'Conta lançada.':`${count} contas lançadas.`)
    }
    function saveInvestments(settings,scope) {
      if(!investmentValid(settings)||!['personal','shared'].includes(scope)){notify('Informe saldos válidos e um CDI entre 0% e 100%.');return}
      const existing=remote.value.investmentRows.find(row=>row.scope===scope)
      return mutation(h=>repository.change(h,'investment',{...existing,...settings,scope}),'Valores das reservas atualizados.')
    }
    function saveReserve(reserve,settings){
      const {name,amount,cdi,scope}=settings
      if(!name||name.length>80||!Number.isSafeInteger(amount)||amount<0||!Number.isFinite(cdi)||cdi<0||cdi>100||
        !['personal','shared'].includes(scope))return {ok:false,error:'Confira o nome, o saldo e o CDI anual da reserva.'}
      return mutation(h=>repository.saveReserve(h,reserve,settings),'Reserva atualizada.')
    }
    function classifyEntries(selection,category,clearReview){
      if((category&&!categories.includes(category))||(!category&&!clearReview))return
      const targets=data.value.entries.filter(row=>selection.has(row.id)&&(Boolean(category&&row.category!==category)||clearReview&&row.review))
        .map(({id})=>({id,revision:selection.get(id)}))
      if(!targets.length)return
      return mutation(h=>repository.classifyEntries(h,targets,category,clearReview),
        affected=>`${affected} atualizados · ${targets.length-affected} indisponíveis ou alterados desde a seleção.`)
    }
    function previewMonthCopy(origin,target,amounts) {
      return planMonthCopy(remote.value.entries,remote.value.rules,origin,target,amounts)
    }
    async function copyMonth(origin,target,selected,amounts){
      const {entries,skipped,invalid}=prepareMonthCopy(previewMonthCopy(origin,target,amounts),selected)
      if(invalid)return {ok:false,error:'Confira os valores e os rateios fixos dos lançamentos selecionados.'}
      if(!entries.length)return {ok:false,error:'Nenhum lançamento novo pode ser copiado para o mês de destino.'}
      const outcome=await mutation(h=>repository.importBackup(h,{entries}),report=>
        `${report.imported} copiados · ${report.skipped+skipped} já existentes ou repetidos.`)
      if(outcome.ok){
        if(entries.some(row=>!inContext(row,context.value)))setContext('all')
        month.value=target
      }
      return outcome
    }
    function inspectImport(incoming,mapping) { return prepareImport(incoming,remote.value,mapping,members.value.map(row=>row.user_id)) }
    async function importBackup(incoming,mapping) {
      const {batch,counts}=inspectImport(incoming,mapping)
      if(mapping.requireEntries&&!batch.entries.length&&!batch.closings?.length)return {ok:false,error:'Revise pelo menos um lançamento financeiro antes de enviar.'}
      if(!counts.planned)return {ok:false,error:'Nenhum registro elegível para importar.'}
      const outcome=await mutation(h=>repository.importBackup(h,batch),report=>`${report.imported} gravados · ${report.skipped+counts.skipped} ignorados · ${report.rejected+counts.rejected} rejeitados.`)
      if(!outcome.ok||!mapping.requireEntries)return outcome
      const sent=new Map(batch.entries.map(entry=>[entry.legacy_ref,entry.scope]))
      const confirmed=outcome.refreshed?remote.value.entries.filter(entry=>sent.get(entry.legacyRef)===entry.scope):[]
      const latest=rows=>rows.reduce((month,row)=>row.month>month?row.month:month,'')
      const importedMonth=latest(confirmed.filter(row=>!row.review))||latest(confirmed)||latest(batch.closings||[])
      if(importedMonth){
        setContext('all')
        month.value=importedMonth
      }
      return {...outcome,visibleEntries:outcome.refreshed?confirmed.length:null,reviewEntries:confirmed.filter(row=>row.review).length,importedMonth}
    }
    const exportBackup=()=>exportState(data.value)
    const memberName=id=>members.value.find(row=>row.user_id===id)?.profiles?.display_name
    return {data,month,context,household,importSources,walletRows,reserveEntries,entries,agenda,editor,message,loadError,loading,loaded,updating,members,userId,
      notify,bind,detach,refresh,setContext,amountFor,canJoinExpense,joinExpense,openEditor,closeEditor,previewRule,saveEditor,deleteEntry,settle,
      toggle,postAgenda,saveInvestments,saveReserve,classifyEntries,previewMonthCopy,copyMonth,inspectImport,importBackup,exportBackup,memberName}
  })
}
export const useFinanceStore=createFinanceStore()
