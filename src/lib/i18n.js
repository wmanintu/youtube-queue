// English / Thai. `t('key', { name })` gives the text in the chosen language
// (falling back to English), and re-renders when the language changes.
// The choice is kept on this device; with none saved, the browser's language decides.
import { ref } from 'vue'
import en from '../locales/en.js'
import th from '../locales/th.js'

export const LANG_KEY = 'officeMix.lang'
export const LOCALES = [
  { code: 'en', name: 'English', short: 'EN' },
  { code: 'th', name: 'ไทย', short: 'TH' },
]
const MESSAGES = { en, th }

function storedLocale() {
  try {
    const l = localStorage.getItem(LANG_KEY)
    return MESSAGES[l] ? l : null
  } catch {
    return null
  }
}
function browserLocale() {
  const langs = globalThis.navigator?.languages ?? [globalThis.navigator?.language]
  return langs.some((l) => String(l || '').toLowerCase().startsWith('th')) ? 'th' : 'en'
}

export const locale = ref(storedLocale() ?? browserLocale())

function applyLang() {
  if (typeof document !== 'undefined') document.documentElement.lang = locale.value
}
applyLang()

export function setLocale(code) {
  if (!MESSAGES[code]) return
  locale.value = code
  try { localStorage.setItem(LANG_KEY, code) } catch { /* private mode: this visit only */ }
  applyLang()
}

export function t(key, params) {
  const msg = MESSAGES[locale.value]?.[key] ?? en[key] ?? key
  return params ? msg.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m)) : msg
}

// Numbers, times and country names in the chosen language.
export const intlLocale = () => (locale.value === 'th' ? 'th-TH' : 'en')
