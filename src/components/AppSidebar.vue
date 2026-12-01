
<script setup>
import {
  LayoutDashboard,
  ArrowLeftRight,
  CalendarDays,
  TrendingUp,
  Archive,
  Users
} from 'lucide-vue-next'
import BrandLogo from './BrandLogo.vue'

const menu = [
  {
    label: 'Painel',
    path: '/painel',
    icon: LayoutDashboard
  },
  {
    label: 'Lançamentos',
    path: '/lancamentos',
    icon: ArrowLeftRight
  },
  {
    label: 'Contas recorrentes',
    path: '/recorrentes',
    icon: CalendarDays
  },
  {
    label: 'Investimentos',
    path: '/investimentos',
    icon: TrendingUp
  },
  {
    label: 'Histórico e backup',
    path: '/historico',
    icon: Archive
  },
  { label:'Perfil e família', path:'/familia', icon:Users }
]
</script>

<template>
  <aside class="sidebar">
    <RouterLink to="/painel" class="brand" aria-label="Somê, painel financeiro">
      <BrandLogo/>
    </RouterLink>

    <nav aria-label="Navegação principal">
      <RouterLink
        v-for="item in menu"
        :key="item.path"
        :to="item.path"
      >
        <component
          :is="item.icon"
          class="menu-icon"
          :stroke-width="1.8"
        />

        {{ item.label }}
      </RouterLink>
    </nav>


  </aside>
</template>
