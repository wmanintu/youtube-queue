<script setup>
// Grey stand-ins with the shape of a list row (picture, title, line) while it loads.
import { t } from '../lib/i18n.js'
defineProps({ rows: { type: Number, default: 3 } })
</script>

<template>
  <div class="skeleton-rows" role="status" :aria-label="t('common.loading')">
    <div v-for="i in rows" :key="i" class="flat-row sk-row" aria-hidden="true">
      <span class="sk sk-thumb"></span>
      <span class="sk-text"><span class="sk sk-title"></span><span class="sk sk-line"></span></span>
    </div>
  </div>
</template>

<style scoped>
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
