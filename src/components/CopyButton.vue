<script setup>
import { onBeforeUnmount, ref } from 'vue'
import { t } from '../lib/i18n.js'

// A small icon button that copies `text` to the clipboard; shows a tick for a moment.
const props = defineProps({
  text: { type: String, required: true },
  label: { type: String, default: '' }, // '' = "Copy" in the chosen language
})
const state = ref('') // '' | 'copied' | 'failed'
let timer = null

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older browsers, or no clipboard permission: the select-and-copy way.
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch { ok = false }
    ta.remove()
    return ok
  }
}

async function copy() {
  state.value = (await copyText(props.text)) ? 'copied' : 'failed'
  clearTimeout(timer)
  timer = setTimeout(() => (state.value = ''), 1500)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button
    class="button is-small is-ghost copy-button"
    :class="{ 'is-copied': state === 'copied' }"
    type="button"
    :aria-label="label || t('common.copy')"
    :title="state === 'copied' ? t('common.copiedBang') : state === 'failed' ? t('common.copyFailed') : (label || t('common.copy'))"
    @click.stop.prevent="copy"
  >
    <span class="icon" aria-hidden="true">
      <i class="bi" :class="state === 'copied' ? 'bi-check2' : state === 'failed' ? 'bi-x-lg' : 'bi-copy'"></i>
    </span>
    <span class="sr-status" role="status">{{ state === 'copied' ? t('common.copied') : state === 'failed' ? t('common.copyFailed') : '' }}</span>
  </button>
</template>

<style scoped>
.copy-button { color: var(--bulma-text-weak); padding: 0 0.3rem; height: auto; vertical-align: middle; text-decoration: none; }
.copy-button:hover { color: var(--bulma-text); }
.copy-button.is-copied { color: var(--bulma-success, #48c78e); }
.sr-status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
