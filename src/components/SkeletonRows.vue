<script setup>
// Grey stand-ins with the shape of a list row (picture, title, line) while it loads.
// `reload`: when it takes very long, say so and offer to reload the page.
import { onBeforeUnmount, ref } from 'vue'
import { t } from '../lib/i18n.js'
const props = defineProps({ rows: { type: Number, default: 3 }, reload: { type: Boolean, default: false } })

const SLOW_MS = 10_000
const slow = ref(false)
const timer = props.reload ? setTimeout(() => (slow.value = true), SLOW_MS) : null
onBeforeUnmount(() => clearTimeout(timer))
const reloadPage = () => window.location.reload()
</script>

<template>
  <div v-if="slow" class="load-slow" role="alert">
    <p class="mb-4">{{ t('load.slow') }}</p>
    <button class="button is-primary" type="button" @click="reloadPage">{{ t('load.reload') }}</button>
  </div>
  <div v-else class="skeleton-rows" role="status" :aria-label="t('common.loading')">
    <div v-for="i in rows" :key="i" class="flat-row sk-row" aria-hidden="true">
      <span class="sk sk-thumb"></span>
      <span class="sk-text"><span class="sk sk-title"></span><span class="sk sk-line"></span></span>
    </div>
  </div>
</template>

<style scoped>
.load-slow { padding: 1.5rem 0; }
/* Fast loads never show it: it appears only after a moment. */
.skeleton-rows { animation: sk-in 0.2s 0.2s both; }
.sk { display: block; background: var(--ms-sunk); animation: sk-pulse 1.4s ease-in-out infinite alternate; }
.sk-thumb { width: 96px; aspect-ratio: 16 / 9; flex: none; }
.sk-text { flex: 1; }
.sk-title { height: 1rem; width: 40%; }
.sk-line { height: 0.7rem; width: 25%; margin-top: 0.5rem; }
@keyframes sk-in { from { opacity: 0; } }
@keyframes sk-pulse { to { opacity: 0.45; } }
@media screen and (max-width: 480px) { .sk-thumb { width: 64px; } }
</style>
