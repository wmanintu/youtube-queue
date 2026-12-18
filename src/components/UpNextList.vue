<script setup>
import SongRow from './SongRow.vue'
import { t } from '../lib/i18n.js'

// "Up next": the queue after the song that's playing. `start` is where the list
// begins in the full queue (1 when the first song is waiting to start in Now playing).
// The page does the moving/removing (it also does it for that waiting song).
defineProps({
  groupId: { type: String, required: true },
  songs: { type: Array, required: true }, // the full queue, in order
  start: { type: Number, default: 0 },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  ownerUid: { type: String, default: '' }, // who made the music space (may remove any song)
})
defineEmits(['move', 'remove'])
</script>

<template>
  <div class="up-next-list">
    <p v-if="error" class="help is-danger mb-2 queue-error">{{ error }}</p>
    <p v-if="songs.length <= start" class="has-text-grey queue-empty">
      {{ songs.length ? t('queue.nothingAfter') : t('queue.empty') }}
    </p>
    <TransitionGroup name="reorder" tag="ul" class="up-next">
      <SongRow
        v-for="(song, i) in songs.slice(start)"
        :key="song.id"
        :song="song"
        :rank="i + 1"
        :group-id="groupId"
        :can-up="i + start > 0"
        :can-down="i + start < songs.length - 1"
        :busy="busy"
        :owner-uid="ownerUid"
        @up="$emit('move', i + start, -1)"
        @down="$emit('move', i + start, 1)"
        @remove="$emit('remove', song)"
      />
    </TransitionGroup>
  </div>
</template>

<style scoped>
.up-next { position: relative; }
.reorder-move, .reorder-enter-active, .reorder-leave-active { transition: all 0.35s ease; }
.reorder-enter-from, .reorder-leave-to { opacity: 0; transform: translateY(8px); }
.reorder-leave-active { position: absolute; width: 100%; }
</style>
