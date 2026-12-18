<script setup>
import { formatViews } from '../lib/youtube.js'
import CopyButton from './CopyButton.vue'
import { t } from '../lib/i18n.js'
import AddToSpaceMenu from './AddToSpaceMenu.vue'

// A numbered list of songs from YouTube (charts, genres). Signed in: + opens
// the "Add to…" menu of music spaces.
defineProps({
  items: { type: Array, required: true },
  groups: { type: Array, default: () => [] },
})
</script>

<template>
  <ol class="chart-list">
    <li v-for="(v, i) in items" :key="v.videoId" class="flat-row chart-row">
      <span class="chart-rank">{{ i + 1 }}</span>
      <img class="chart-thumb" :src="v.thumbnail" alt="" loading="lazy" />
      <div class="chart-text">
        <p class="chart-title">{{ v.title }}<CopyButton :text="v.title" :label="t('common.copyTitle')" /></p>
        <p class="is-size-7 has-text-grey">{{ v.channelTitle }} · {{ formatViews(v.viewCount) }}</p>
      </div>
      <AddToSpaceMenu :video="v" :groups="groups" />
    </li>
  </ol>
</template>

<style scoped>
.chart-list { list-style: none; margin: 0; }
.chart-row { display: flex; align-items: center; gap: 0.75rem; }
.chart-rank { width: 1.5rem; text-align: right; font-weight: 700; color: var(--bulma-text-weak); flex: none; }
.chart-thumb { width: 80px; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 4px; flex: none; }
.chart-text { flex: 1; min-width: 0; }
.chart-title { font-weight: 600; overflow-wrap: anywhere; }
@media (max-width: 480px) { .chart-thumb { width: 56px; } }
</style>
