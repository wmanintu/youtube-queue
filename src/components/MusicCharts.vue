<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { watchGroups } from '../services/groups.js'
import { CHART_REGIONS, GENRES, QuotaError, defaultRegion, genreLabel, genreMusic, regionName, topMusic, trendingMusic } from '../lib/youtube.js'
import { t } from '../lib/i18n.js'
import ChartSongs from './ChartSongs.vue'


// Discover: YouTube's Top 10 and Trending music for one country.
const auth = useAuthStore()
const REGION_KEY = 'officeMix.chartRegion'
const saved = (() => { try { return localStorage.getItem(REGION_KEY) } catch { return null } })()
const region = ref(CHART_REGIONS.some(([c]) => c === saved) ? saved : defaultRegion())

const lists = ref({
  top: { title: 'charts.top', note: 'charts.topNote', items: [], state: 'loading', error: '' },
  trending: { title: 'charts.trending', note: 'charts.trendingNote', items: [], state: 'loading', error: '' },
})
const loaders = { top: topMusic, trending: trendingMusic }

async function load(kind, r) {
  const l = lists.value[kind]
  l.state = 'loading'
  l.error = ''
  try {
    const items = await loaders[kind](r)
    if (r !== region.value) return // the country changed meanwhile
    l.items = items
    l.state = 'ready'
  } catch (e) {
    if (r !== region.value) return
    console.error(e)
    l.items = []
    l.state = 'error'
    l.error = e instanceof QuotaError ? 'charts.errQuota' : 'charts.err'
  }
}
watch(region, (r) => {
  try { localStorage.setItem(REGION_KEY, r) } catch { /* ignore */ }
  load('top', r)
  load('trending', r)
}, { immediate: true })

// Genres: nothing loads until one is picked (a genre costs a YouTube search).
const genre = ref(null)
const genreList = ref({ items: [], state: 'idle', error: '' })
async function loadGenre(key, r) {
  const l = genreList.value
  l.state = 'loading'
  l.error = ''
  try {
    const items = await genreMusic(r, key)
    if (key !== genre.value || r !== region.value) return
    l.items = items
    l.state = 'ready'
  } catch (e) {
    if (key !== genre.value || r !== region.value) return
    console.error(e)
    l.items = []
    l.state = 'error'
    l.error = e instanceof QuotaError ? 'genres.errQuota' : 'genres.err'
  }
}
function pickGenre(key) {
  genre.value = genre.value === key ? null : key
  if (genre.value) loadGenre(genre.value, region.value)
}
watch(region, (r) => { if (genre.value) loadGenre(genre.value, r) })
const genreName = computed(() => (genre.value ? genreLabel(genre.value) : ''))

const countryName = computed(() => regionName(region.value))

// Signed in: add a chart song to a room.
const groups = ref([])
let unsubGroups = null
watch(() => auth.isSignedIn, (on) => {
  unsubGroups?.()
  unsubGroups = on ? watchGroups((g) => (groups.value = g)) : null
}, { immediate: true })
onBeforeUnmount(() => unsubGroups?.())
</script>

<template>
  <div class="music-charts">
    <div class="charts-head">
      <h2 class="title is-4 mb-0">{{ t('charts.title') }}</h2>
      <div class="select is-small">
        <select v-model="region" :aria-label="t('charts.country')">
          <option v-for="[code] in CHART_REGIONS" :key="code" :value="code">{{ regionName(code) }}</option>
        </select>
      </div>
    </div>
    <p class="subtitle is-6 has-text-grey mt-1">{{ t('charts.from', { country: countryName }) }}</p>

    <div class="columns">
      <div v-for="(l, kind) in lists" :key="kind" class="column is-6-desktop chart" :class="`chart-${kind}`">
        <h3 class="title is-5 mb-1">
          <span class="icon" aria-hidden="true"><i class="bi" :class="kind === 'top' ? 'bi-trophy' : 'bi-graph-up-arrow'"></i></span>
          {{ t(l.title) }}
        </h3>
        <p class="is-size-7 has-text-grey mb-2">{{ t(l.note) }}</p>
        <p v-if="l.state === 'loading'" class="has-text-grey is-size-7">{{ t('common.loading') }}</p>
        <p v-else-if="l.state === 'error'" class="has-text-grey is-size-7 chart-error">{{ t(l.error) }}</p>
        <p v-else-if="!l.items.length" class="has-text-grey is-size-7">{{ t('charts.emptyCountry') }}</p>
        <ChartSongs v-else :items="l.items" :groups="groups" />
      </div>
    </div>
    <div class="genres mt-4">
      <h3 class="title is-5 mb-1">
        <span class="icon" aria-hidden="true"><i class="bi bi-music-note-list"></i></span>
        {{ t('genres.title') }}
      </h3>
      <p class="is-size-7 has-text-grey mb-2">{{ t('genres.pick', { country: countryName }) }}</p>
      <div class="tags genre-chips" role="group" :aria-label="t('genres.title')">
        <button
          v-for="[key] in GENRES" :key="key"
          class="tag is-medium genre-chip" :class="{ 'is-primary': genre === key }" type="button"
          :aria-pressed="genre === key" @click="pickGenre(key)"
        >{{ genreLabel(key) }}</button>
      </div>
      <div v-if="genre" class="genre-results">
        <h4 class="title is-6 mb-2">{{ genreName }}</h4>
        <p v-if="genreList.state === 'loading'" class="has-text-grey is-size-7">{{ t('common.loading') }}</p>
        <p v-else-if="genreList.state === 'error'" class="has-text-grey is-size-7 genre-error">{{ t(genreList.error) }}</p>
        <p v-else-if="!genreList.items.length" class="has-text-grey is-size-7">{{ t('genres.empty') }}</p>
        <ChartSongs v-else class="columns-2" :items="genreList.items" :groups="groups" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.charts-head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
.genre-chip { cursor: pointer; border: none; }
.genre-chip:not(.is-primary):hover { background: var(--bulma-background-hover, var(--bulma-background)); }
/* Wide screens: the genre's 10 songs in two columns, like the charts above. */
@media screen and (min-width: 1024px) {
  .columns-2 { column-count: 2; column-gap: 1.5rem; }
  .columns-2 :deep(.chart-row) { break-inside: avoid; }
}
</style>
