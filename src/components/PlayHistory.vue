<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { watchHistory } from '../services/queue.js'
import { historyState, playedTimeLabel } from '../lib/queue.js'
import SkeletonRows from './SkeletonRows.vue'
import QueueAgainButton from './QueueAgainButton.vue'
import FavoriteButton from './FavoriteButton.vue'
import { t } from '../lib/i18n.js'

// A room's history (last 24 hours, newest first, each song once). Used on the
// mix page (compact, beside the video) and on the room's History page.
const props = defineProps({
  group: { type: Object, required: true },
  queuedIds: { type: Set, default: () => new Set() },
  compact: { type: Boolean, default: false },
})
const history = ref([])
const loaded = ref(false)
let unsub = null
watch(() => props.group.id, (id) => {
  unsub?.()
  history.value = []
  loaded.value = false
  unsub = watchHistory(id, (hs) => { history.value = hs; loaded.value = true })
}, { immediate: true })
onBeforeUnmount(() => unsub?.())
</script>

<template>
  <div class="play-history" :class="{ 'is-compact': compact }">
    <SkeletonRows v-if="!loaded" />
    <p v-else-if="!history.length" class="has-text-grey history-empty fade-in">{{ t('history.empty') }}</p>
    <ul v-else class="fade-in">
      <li v-for="h in history" :key="h.id" class="history-row flat-row">
        <img class="history-thumb" :src="h.thumbnail" alt="" loading="lazy" />
        <div class="history-text">
          <p class="has-text-weight-semibold history-title">{{ h.title }}</p>
          <p class="is-size-7 has-text-grey">
            <span class="played-at">{{ playedTimeLabel(h) }}</span> · {{ t('queue.addedBy', { name: h.addedByName }) }}
            <span v-if="h.skipped" class="tag is-light is-warning ml-1">{{ t('history.skipped') }}</span>
          </p>
        </div>
        <div class="history-actions">
          <QueueAgainButton class="has-text-right" :song="h" :group="group" :state="historyState(h, group, queuedIds)" />
          <FavoriteButton :video="h" :group-id="group.id" />
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.history-row { display: flex; align-items: flex-start; gap: 0.75rem; flex-wrap: wrap; }
.history-thumb { width: 96px; aspect-ratio: 16 / 9; object-fit: cover; flex: none; }
.history-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.history-actions { display: flex; align-items: flex-start; gap: 0.25rem; flex: none; }
/* Beside the video (narrow): smaller picture, buttons on their own line. */
.is-compact .history-thumb { width: 64px; }
.is-compact .history-title { font-size: 0.9rem; }
.is-compact .history-actions:not(:empty) { flex-basis: 100%; padding-left: calc(64px + 0.75rem); }
@media screen and (max-width: 768px) {
  .history-thumb { width: 64px; }
  .history-actions:not(:empty) { flex-basis: 100%; padding-left: calc(64px + 0.75rem); }
}
</style>
