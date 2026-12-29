<script setup>
import PlayingBars from './PlayingBars.vue'
import CopyButton from './CopyButton.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { targetPositionSec } from '../lib/clock.js'
import { toMillis } from '../lib/queue.js'
import { watchServerOffset } from '../services/serverTime.js'
import FavoriteButton from './FavoriteButton.vue'
import { t } from '../lib/i18n.js'

const props = defineProps({
  nowPlaying: { type: Object, default: null }, // { videoId, title, thumbnail, durationSec, addedByName, startedAt }
  groupId: { type: String, default: null },
  // The first queued song, shown before a screen has started it (no progress yet).
  pending: { type: Boolean, default: false },
})

const offset = ref(0)
const now = ref(Date.now())
let unsub = null
let timer = null
onMounted(() => {
  unsub = watchServerOffset((ms) => (offset.value = ms))
  timer = setInterval(() => (now.value = Date.now()), 1000)
})
onBeforeUnmount(() => {
  if (unsub) unsub()
  clearInterval(timer)
})

const duration = computed(() => props.nowPlaying?.durationSec || 0)
// A pending startedAt (null) reads as Infinity → negative position → 0.
const position = computed(() => {
  if (!props.nowPlaying || props.pending) return 0
  const pos = targetPositionSec(toMillis(props.nowPlaying.startedAt), now.value, offset.value)
  return Math.min(Math.max(pos, 0), duration.value)
})

function fmt(sec) {
  const s = Math.floor(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
</script>

<template>
  <div class="now-playing">
    <p class="heading mb-2 np-heading">
      <PlayingBars v-if="nowPlaying && !pending" class="mr-2" :label="t('np.playingNow')" />{{ t('np.heading') }}
    </p>
    <Transition name="fade" mode="out-in">
    <div v-if="nowPlaying" :key="nowPlaying.videoId" class="media">
      <figure class="media-left">
        <p class="image np-thumb"><img :src="nowPlaying.thumbnail" alt="" /></p>
      </figure>
      <div class="media-content">
        <p class="title is-5 mb-1 np-title">
          {{ nowPlaying.title }}<CopyButton :text="nowPlaying.title" :label="t('common.copyTitle')" class="ml-1 copy-title" />
        </p>
        <p class="is-size-7 has-text-grey mb-2">{{ t('np.addedBy', { name: nowPlaying.addedByName }) }}</p>
        <template v-if="!pending">
          <progress class="progress is-small is-primary mb-1" :value="position" :max="duration || 1">
            {{ fmt(position) }}
          </progress>
          <p class="is-size-7 has-text-grey np-time">{{ fmt(position) }} / {{ fmt(duration) }}</p>
        </template>
        <p v-else class="is-size-7 has-text-grey np-pending">{{ t('np.firstInQueue', { time: fmt(duration) }) }}</p>
      </div>
      <div class="media-right">
        <FavoriteButton :video="nowPlaying" :group-id="groupId" />
      </div>
    </div>
    <p v-else class="has-text-grey np-empty">{{ t('np.empty') }}</p>
    </Transition>
    <slot />
  </div>
</template>

<style scoped>
.np-thumb { width: 120px; }
.np-thumb img { object-fit: cover; aspect-ratio: 16 / 9; }
.np-title { word-break: break-word; font-family: var(--ms-sans); font-weight: 500; letter-spacing: -0.02em; }
@media screen and (max-width: 768px) {
  .np-thumb { width: 80px; }
}
</style>
