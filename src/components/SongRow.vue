<script setup>
import { useAuthStore } from '../stores/auth.js'
import RemoveSongButton from './RemoveSongButton.vue'
import FavoriteButton from './FavoriteButton.vue'
import { computed } from 'vue'
import { canRemoveSong } from '../lib/queue.js'
import { t } from '../lib/i18n.js'

// One queued song. Signed-in people can move it up/down; the person who added
// it or the space's creator can remove it. The parent (MixView) does the writes.
const props = defineProps({
  song: { type: Object, required: true }, // QueueSong
  rank: { type: Number, required: true },
  groupId: { type: String, required: true },
  canUp: { type: Boolean, default: false },
  canDown: { type: Boolean, default: false },
  startsIn: { type: Number, default: null }, // seconds until it plays; null = not known
  ownerUid: { type: String, default: '' }, // who made the music space
})
const emit = defineEmits(['up', 'down', 'remove'])
const auth = useAuthStore()
const length = computed(() => {
  const s = Math.round(props.song.durationSec || 0)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})
const when = computed(() => {
  if (props.startsIn == null) return ''
  const min = Math.round(props.startsIn / 60)
  return min < 1 ? t('queue.soon') : t('queue.inMin', { n: min })
})
const canRemove = computed(() => canRemoveSong(props.song, auth.user, props.ownerUid))
</script>

<template>
  <li class="song-row flat-row" :class="{ 'has-queue-actions': auth.isSignedIn }">
    <div class="song-main">
      <div class="song-rank has-text-grey">{{ rank }}</div>
      <img class="song-thumb" :src="song.thumbnail" alt="" loading="lazy" />
      <div class="song-text">
        <p class="has-text-weight-semibold song-title">{{ song.title }}</p>
        <p class="is-size-7 has-text-grey">{{ song.channelTitle ? `${song.channelTitle} · ` : '' }}{{ t('queue.addedBy', { name: song.addedByName }) }}</p>
        <p class="is-size-7 song-when">{{ length }}<template v-if="when"> · {{ when }}</template></p>
      </div>
    </div>
    <div class="is-flex is-align-items-center is-justify-content-flex-end song-actions">
      <div v-if="auth.isSignedIn" class="buttons has-addons mb-0 mr-2 queue-actions">
        <button
          class="button is-small move-up"
          type="button"
          :aria-label="t('queue.moveUp')"
          :title="t('queue.moveUp')"
          :disabled="!canUp"
          @click="emit('up')"
        ><span class="icon" aria-hidden="true"><i class="bi bi-arrow-up"></i></span></button>
        <button
          class="button is-small move-down"
          type="button"
          :aria-label="t('queue.moveDown')"
          :title="t('queue.moveDown')"
          :disabled="!canDown"
          @click="emit('down')"
        ><span class="icon" aria-hidden="true"><i class="bi bi-arrow-down"></i></span></button>
        <RemoveSongButton v-if="canRemove" :title="song.title" @remove="emit('remove')" />
      </div>
      <FavoriteButton :video="song" :group-id="groupId" />
    </div>
  </li>
</template>

<style scoped>
.song-main { display: flex; align-items: center; gap: 0.75rem; flex: 1 1 auto; min-width: 0; }
.song-actions { flex: none; }
@media screen and (max-width: 480px) {
  .song-main { gap: 0.5rem; }
  .song-thumb { width: 48px; }
  /* With rearrange buttons too, they get a short line of their own under the song. */
  .has-queue-actions { flex-wrap: wrap; row-gap: 0.25rem; }
  .has-queue-actions .song-main { flex-basis: 100%; }
  .has-queue-actions .song-actions { margin-left: auto; }
}
.song-text { min-width: 0; }
.song-when { font-family: var(--ms-mono); }
.song-rank { width: 1.25rem; text-align: right; font-variant-numeric: tabular-nums; flex: none; }
.song-thumb { width: 64px; aspect-ratio: 16 / 9; object-fit: cover; flex: none; }
.song-actions { margin-left: auto; }
.queue-actions .button { border: none; background: transparent; }
.song-title { word-break: break-word; }
.queue-actions .button { margin-bottom: 0; }
</style>
