<script setup>
// A strip under the top bar while the device has no connection.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../lib/i18n.js'

const offline = ref(typeof navigator !== 'undefined' && navigator.onLine === false)
const update = () => (offline.value = navigator.onLine === false)
onMounted(() => {
  window.addEventListener('online', update)
  window.addEventListener('offline', update)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', update)
  window.removeEventListener('offline', update)
})
</script>

<template>
  <div role="status">
    <p v-if="offline" class="offline-note"><i class="bi bi-wifi-off" aria-hidden="true"></i> {{ t('app.offline') }}</p>
  </div>
</template>

<style scoped>
.offline-note { background: var(--ms-mark); color: var(--ms-on-mark); border-block: 1px solid var(--ms-ink); padding: 0.6rem var(--ms-gutter); }
</style>
