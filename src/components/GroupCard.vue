<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { watchQueueCount } from '../services/groups.js'
import { visibleNowPlaying } from '../lib/queue.js'
import PlayingBars from './PlayingBars.vue'
import ShareSpace from './ShareSpace.vue'
import { t } from '../lib/i18n.js'

const props = defineProps({ group: { type: Object, required: true } })

const count = ref(null) // null = not known yet
const now = ref(Date.now())
// Only show a song as playing while a screen is actually playing the mix.
const playing = computed(() => visibleNowPlaying(props.group, now.value))
let unsub = null
let timer = null
onMounted(() => {
  unsub = watchQueueCount(props.group.id, (n) => (count.value = n))
  timer = setInterval(() => (now.value = Date.now()), 5000)
})
onBeforeUnmount(() => {
  if (unsub) unsub()
  clearInterval(timer)
})
</script>

<template>
  <li class="group-card flat-row">
    <RouterLink :to="`/g/${group.slug}`" class="group-card-link">
      <img v-if="playing?.thumbnail" class="thumb" :src="playing.thumbnail" alt="" />
      <span v-else class="thumb thumb-empty" aria-hidden="true"><i class="bi bi-music-note-beamed"></i></span>
      <span class="group-text">
        <span class="group-name">{{ group.name }}<PlayingBars v-if="playing" class="card-playing ml-2" /></span>
        <span v-if="playing" class="is-size-7 group-song">{{ playing.title }}</span>
        <span v-else class="is-size-7 has-text-grey">{{ t('group.quiet') }}</span>
      </span>
      <span class="is-size-7 has-text-grey group-count">{{ count == null ? '' : t('group.queued', { n: count }) }}</span>
    </RouterLink>
    <ShareSpace class="card-share" :group="group" compact />
  </li>
</template>

<style scoped>
.group-card { padding: 0; display: flex; align-items: center; gap: 0.25rem; }
.card-share { flex: none; }
.group-card-link { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.9rem; width: 100%; padding: 1.25rem 0; color: inherit; }
.group-card-link:hover .group-name { background: var(--ms-mark); color: var(--ms-on-mark); }
.thumb { width: 96px; aspect-ratio: 16 / 9; object-fit: cover; flex: none; }
.thumb-empty { display: inline-flex; align-items: center; justify-content: center; background: var(--bulma-scheme-main-ter); color: var(--bulma-text-weak); }
.group-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.group-name { font-size: 1.2rem; display: inline-flex; align-items: center; align-self: flex-start; max-width: 100%; }
.group-song { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.group-count { flex: none; }
@media screen and (max-width: 480px) { .thumb { width: 64px; } .group-name { font-size: 1rem; } }
</style>
