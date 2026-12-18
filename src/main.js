import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'bootstrap-icons/font/bootstrap-icons.min.css'
import './styles/main.scss'
import App from './App.vue'
import router from './router'
import { applyTheme } from './lib/theme.js'

applyTheme() // before mounting, so the page never flashes the wrong theme

createApp(App).use(createPinia()).use(router).mount('#app')
