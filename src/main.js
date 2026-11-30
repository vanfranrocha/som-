
import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router, { installAuthGuard } from './router'
import { useAuthStore } from './stores/auth.js'

import './assets/estilo.css'

const app = createApp(App)

const pinia=createPinia()
app.use(pinia)
installAuthGuard(useAuthStore(pinia))
app.use(router)

app.mount('#app')
