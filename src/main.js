import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'bootstrap-icons/font/bootstrap-icons.min.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-sans-thai/thai-400.css'
import '@fontsource/ibm-plex-sans-thai/thai-500.css'
import '@fontsource/ibm-plex-sans-thai/thai-600.css'
import '@fontsource/audiowide/latin-400.css'
import './styles/main.scss'
import App from './App.vue'
import router from './router'
import { applyTheme } from './lib/theme.js'

applyTheme() // before mounting, so the page never flashes the wrong theme

const app = createApp(App).use(createPinia()).use(router)
// Mounting with the first page known: it replaces the start screen at once, without the page fade.
router.isReady().finally(() => app.mount('#app'))
