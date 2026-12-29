<script setup>
import PlayingBars from './PlayingBars.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { watchHistory, watchQueue } from '../services/queue.js'
import { historyState, playedTimeLabel, visibleNowPlaying } from '../lib/queue.js'
import SkeletonRows from './SkeletonRows.vue'
import QueueAgainButton from './QueueAgainButton.vue'
import FavoriteButton from './FavoriteButton.vue'
import { t } from '../lib/i18n.js'

// Discover: one group's "playlist history": what it is playing now and the
// last few songs it played (24 h), with Queue again and ☆ on each.
const SHOWN = 5
const props = defineProps({ group: { type: Object, required: true } })

const history = ref([])
const queuedIds = ref(new Set())
const loaded = ref(false)
const now = ref(Date.now())
let unsubs = []
let timer = null
onMounted(() => {
  unsubs.push(watchHistory(props.group.id, (hs) => { history.value = hs; loaded.value = true }))
  unsubs.push(watchQueue(props.group.id, (songs) => (queuedIds.value = new Set(songs.map((s) => s.videoId || s.id)))))
  timer = setInterval(() => (now.value = Date.now()), 5000)
})
onBeforeUnmount(() => {
  unsubs.forEach((u) => u())
  unsubs = []
  clearInterval(timer)
})

const playing = computed(() => visibleNowPlaying(props.group, now.value))
const recent = computed(() => history.value.slice(0, SHOWN))
</script>

<template>
  <div class="column is-12-mobile is-6-tablet is-4-desktop group-history-card">
    <div class="group-history">
      <div class="is-flex is-align-items-baseline is-justify-content-space-between mb-2">
        <RouterLink :to="`/g/${group.slug}`" class="title is-5 mb-0 group-link">{{ group.name }}</RouterLink>
        <span v-if="playing" class="playing-tag"><PlayingBars class="mr-1" /><span>{{ t('card.playing') }}</span></span>
      </div>
      <p v-if="playing" class="is-size-7 mb-3 card-now-playing">
        <span class="has-text-grey">{{ t('card.now') }}</span> <strong>{{ playing.title }}</strong>
      </p>

      <p class="heading mb-1">{{ t('card.recent') }}</p>
      <SkeletonRows v-if="!loaded" />
      <p v-else-if="!recent.length" class="has-text-grey is-size-7 card-empty fade-in">{{ t('card.empty') }}</p>
      <ul v-if="recent.length" class="fade-in">
        <li v-for="h in recent" :key="h.id" class="media card-history-row">
          <figure class="media-left">
            <p class="image card-thumb"><img :src="h.thumbnail" alt="" loading="lazy" /></p>
          </figure>
          <div class="media-content">
            <p class="is-size-7 has-text-weight-semibold card-song-title">{{ h.title }}</p>
            <p class="is-size-7 has-text-grey">{{ playedTimeLabel(h) }} · {{ h.addedByName }}</p>
            <div class="is-flex is-align-items-flex-start mt-1">
              <QueueAgainButton class="mr-2" :song="h" :group="group" :state="historyState(h, group, queuedIds)" />
              <FavoriteButton :video="h" :group-id="group.id" />
            </div>
          </div>
        </li>
      </ul>
      <RouterLink v-if="history.length" :to="`/g/${group.slug}`" class="is-size-7 see-all">
        {{ t('card.seeAll', { n: history.length }) }} <span class="icon" aria-hidden="true"><i class="bi bi-arrow-right"></i></span>
      </RouterLink>
    </div>
  </div>
</template>

<style scoped>
.card-thumb { width: 64px; }
.card-thumb img { object-fit: cover; aspect-ratio: 16 / 9; }
.playing-tag { display: inline-flex; align-items: center; font-size: 0.75rem; font-weight: 600; color: var(--bulma-success, #48c78e); }
.group-history { height: 100%; padding: 1.25rem; border: 1px solid var(--ms-ink); background: var(--ms-raised); }
.card-song-title { word-break: break-word; }
.card-history-row { padding-top: 0.5rem; margin-top: 0.5rem; }
</style>
