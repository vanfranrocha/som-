import { authDestination, inviteCode } from '../stores/auth.js'

import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),

    routes: [
        ...['login','cadastro','recuperar','redefinir'].map((path,index)=>({
            path:'/'+path,name:['login','register','forgot','reset'][index],component:()=>import('../views/AuthView.vue')
        })),

        {
            path: '/',
            component: () => import('../layouts/MainLayout.vue'),

            children: [
                {
                    path: '',
                    redirect: '/painel'
                },
                {
                    path: 'familia',
                    name: 'family',
                    component: () => import('../views/FamilyView.vue'),
                    meta: { title: 'Perfil e família' }
                },
                {
                    path: 'painel',
                    name: 'dashboard',
                    component: () => import('../views/DashboardView.vue'),
                    meta: { title: 'Painel financeiro' }
                },
                {
                    path: 'lancamentos',
                    name: 'transactions',
                    component: () => import('../views/TransactionsView.vue'),
                    meta: { title: 'Lançamentos' }
                },
                {
                    path: 'recorrentes',
                    name: 'recurring',
                    component: () => import('../views/RecurringView.vue'),
                    meta: { title: 'Contas recorrentes' }
                },
                {
                    path: 'investimentos',
                    name: 'investments',
                    component: () => import('../views/InvestmentsView.vue'),
                    meta: { title: 'Investimentos' }
                },
                {
                    path: 'historico',
                    name: 'backup',
                    component: () => import('../views/BackupView.vue'),
                    meta: { title: 'Histórico e backup' }
                }
            ]
        },
        {path:'/:pathMatch(.*)*',redirect:'/painel'}
    ]
})

export function installAuthGuard(auth) {
  router.beforeEach(async to=>{
    await auth.initialize()
    if(to.hash.startsWith('#convite=')){
      const token=to.hash.slice(9)
      if(inviteCode(token))auth.pendingInvite=token
      return {path:to.path,query:to.query,replace:true}
    }
    return authDestination(auth,to.name)
  })
}

export default router
