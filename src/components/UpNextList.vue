<script setup>
import { computed } from 'vue'
import SongRow from './SongRow.vue'
import SkeletonRows from './SkeletonRows.vue'
import { startsIn } from '../lib/queue.js'
import { t } from '../lib/i18n.js'

// "Up next": the queue after the song that's playing. `start` is where the list
// begins in the full queue (1 when the first song is waiting to start in Now playing).
// The page does the moving/removing (it also does it for that waiting song).
const props = defineProps({
  groupId: { type: String, required: true },
  songs: { type: Array, required: true }, // the full queue, in order
  start: { type: Number, default: 0 },
  loading: { type: Boolean, default: false }, // the queue isn't known yet
  // Seconds until the first song listed starts; null = not known (repeat is on).
  waitSec: { type: Number, default: null },
  error: { type: String, default: '' },
  ownerUid: { type: String, default: '' }, // who made the music space (may remove any song)
})
defineEmits(['move', 'remove'])
const listed = computed(() => props.songs.slice(props.start))
const starts = computed(() => (props.waitSec == null ? [] : startsIn(listed.value, props.waitSec)))
</script>

<template>
  <div class="up-next-list">
    <p v-if="error" class="help is-danger mb-2 queue-error" role="alert">{{ error }}</p>
    <SkeletonRows v-if="loading" />
    <p v-else-if="songs.length <= start" class="has-text-grey queue-empty fade-in">
      {{ songs.length ? t('queue.nothingAfter') : t('queue.empty') }}
    </p>
    <TransitionGroup name="reorder" tag="ul" class="up-next">
      <SongRow
        v-for="(song, i) in listed"
        :key="song.id"
        :song="song"
        :rank="i + 1"
        :group-id="groupId"
        :can-up="i + start > 0"
        :can-down="i + start < songs.length - 1"
        :starts-in="starts[i] ?? null"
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
.reorder-move, .reorder-enter-active, .reorder-leave-active { transition: transform 0.3s var(--ms-ease), opacity var(--ms-t-base) linear; }
.reorder-enter-from, .reorder-leave-to { opacity: 0; transform: translateY(8px); }
.reorder-leave-active { position: absolute; width: 100%; }
</style>
