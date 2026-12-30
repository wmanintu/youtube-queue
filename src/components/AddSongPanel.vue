<script setup>
import { computed, ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { addSong } from '../services/queue.js'
import {
  getVideos, parseYouTubeId, QuotaError, REJECT_COPY, addErrorMessage, lookupErrorMessage, searchVideos, validateVideo, withLength,
} from '../lib/youtube.js'
import FavoriteButton from './FavoriteButton.vue'
import { t } from '../lib/i18n.js'
import SkeletonRows from './SkeletonRows.vue'
import SignInPrompt from './SignInPrompt.vue'

const props = defineProps({
  groupId: { type: String, required: true },
  queuedIds: { type: Array, default: () => [] },
  nowPlayingId: { type: String, default: null },
})
const emit = defineEmits(['added'])

const auth = useAuthStore()
const text = ref('')
const results = ref([])
const loading = ref(false)
const error = ref('')
const quota = ref('')
const notice = ref('')
const adding = ref(null) // videoId being added
let seq = 0 // drops responses that arrive after a newer lookup started

const input = ref(null)
function focus() { input.value?.focus() }
// The X in the box: empties it (results stay, like YouTube) and keeps typing there.
function clearText() {
  text.value = ''
  error.value = ''
  focus()
}
defineExpose({ focus })

const queued = computed(() => new Set(props.queuedIds))
// Not a problem, just already done: shown with a tick instead of as an error.
const HERE = ['already_queued', 'now_playing']
const rows = computed(() =>
  results.value.map((v) => ({
    video: v,
    check: validateVideo(v, { queuedIds: queued.value, nowPlayingId: props.nowPlayingId }),
  })),
)

async function run(fetcher, emptyText) {
  const mine = ++seq
  loading.value = true
  error.value = ''
  notice.value = ''
  quota.value = ''
  try {
    const found = await fetcher()
    if (mine !== seq) return
    results.value = found
    if (!found.length) error.value = emptyText
  } catch (e) {
    if (mine !== seq) return
    results.value = []
    if (e instanceof QuotaError) quota.value = t('quota')
    else {
      console.error(e)
      error.value = lookupErrorMessage(e)
    }
  } finally {
    if (mine === seq) loading.value = false
  }
}

function lookUp(id) {
  return run(() => getVideos([id]), t('search.notFound'))
}

// The input is exactly an 11-character id-like word (not a URL): it may be a
// video id or just a search term, e.g. "nightcore12".
const isBareId = (q, id) => q.trim() === id

// A pasted link (or bare id) resolves right away: one cheap videos.list call.
// A bare word that isn't a video stays quiet here; Search then searches it.
watch(text, (q) => {
  const id = parseYouTubeId(q)
  if (!id) return
  if (isBareId(q, id)) run(() => getVideos([id]), '')
  else lookUp(id)
})

// Search only on an explicit press (search.list is expensive).
function submit() {
  const q = text.value.trim()
  if (!q) return
  const id = parseYouTubeId(q)
  if (id) {
    if (!loading.value && !error.value && results.value[0]?.videoId === id) return // already looked up on paste
    if (!isBareId(q, id)) return lookUp(id)
    // Not a URL: try it as an id, and search for the word if no such video exists.
    return run(async () => {
      const found = await getVideos([id])
      return found.length ? found : searchVideos(q)
    }, t('search.noResults'))
  }
  return run(() => searchVideos(q), t('search.noResults'))
}

async function add(video) {
  adding.value = video.videoId
  error.value = ''
  notice.value = ''
  try {
    const ready = await withLength(video)
    const check = validateVideo(ready, { queuedIds: queued.value, nowPlayingId: props.nowPlayingId })
    if (!check.ok) {
      results.value = results.value.map((v) => (v.videoId === ready.videoId ? ready : v)) // the row says why
      return
    }
    await addSong(props.groupId, ready, auth.user)
    notice.value = t('search.added', { title: video.title })
    emit('added', video)
  } catch (e) {
    error.value = addErrorMessage(e)
  } finally {
    adding.value = null
  }
}

// Channel and length, whichever are known.
const details = (v) => [v.channelTitle, v.durationSec == null ? '' : fmt(v.durationSec)].filter(Boolean).join(' · ')

function fmt(sec) {
  const m = Math.floor(sec / 60)
  const s = String(sec % 60).padStart(2, '0')
  return `${m}:${s}`
}
</script>

<template>
  <div class="add-song-panel">
    <SignInPrompt v-if="!auth.isSignedIn" action="add" />
    <template v-else>
      <form @submit.prevent="submit">
        <div class="field has-addons">
          <div class="control is-expanded search-box">
            <input
              ref="input"
              v-model="text"
              class="input add-input"
              type="text"
              :placeholder="t('search.placeholder')"
              :aria-label="t('search.aria')"
              autocomplete="off"
              @keydown.esc="text && (clearText(), $event.preventDefault())"
            />
            <button
              v-if="text" class="clear-search" type="button"
              :aria-label="t('search.clear')" :title="t('search.clearTitle')" @click="clearText"
            ><i class="bi bi-x-lg" aria-hidden="true"></i></button>
          </div>
          <div class="control">
            <button class="button is-primary search-button" :class="{ 'is-loading': loading }" type="submit" :aria-label="t('search.button')" :title="t('search.button')"><span class="icon" aria-hidden="true"><i class="bi bi-search"></i></span></button>
          </div>
        </div>
      </form>
      <p v-if="quota" class="notification mt-3 mb-0 quota-message" role="alert">{{ quota }}</p>
      <p v-if="error" class="help is-danger add-error" role="alert">{{ error }}</p>
      <p v-if="notice" class="help is-success add-notice" role="status">{{ notice }}</p>

      <SkeletonRows v-if="loading && !rows.length" class="mt-3" />
      <ul v-if="rows.length" class="mt-3 fade-in">
        <li v-for="{ video, check } in rows" :key="video.videoId" class="media result-row">
          <figure class="media-left">
            <p class="image is-64x64 thumb"><img :src="video.thumbnail" alt="" /></p>
          </figure>
          <div class="media-content">
            <p class="is-size-6 has-text-weight-semibold result-title">{{ video.title }}</p>
            <p class="is-size-7 has-text-grey">{{ details(video) }}</p>
            <p v-if="!check.ok && HERE.includes(check.reason)" class="is-size-7 reject-reason is-here"><i class="bi bi-check-lg" aria-hidden="true"></i> {{ REJECT_COPY[check.reason] }}</p>
            <p v-else-if="!check.ok" class="is-size-7 has-text-danger reject-reason">{{ REJECT_COPY[check.reason] }}</p>
          </div>
          <div class="media-right is-flex is-align-items-center result-actions">
            <button
              v-if="check.ok"
              class="button add-button bare-plus"
              :class="{ 'is-loading': adding === video.videoId }"
              :disabled="!!adding"
              type="button"
              :aria-label="t('search.addAria', { title: video.title })"
              :title="t('search.addTitle')"
              @click="add(video)"
            ><span class="icon" aria-hidden="true"><i class="bi bi-plus-lg"></i></span></button>
            <FavoriteButton :video="video" :group-id="groupId" />
          </div>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.thumb img { object-fit: cover; height: 100%; }
.result-title { word-break: break-word; }
.is-here { color: var(--ms-live); font-weight: 500; }
.result-actions { gap: 0.25rem; }
.search-box { position: relative; }
.search-box .add-input { padding-right: 2.25rem; }
.clear-search {
  position: absolute; top: 50%; right: 0.35rem; transform: translateY(-50%); z-index: 5;
  display: inline-flex; align-items: center; justify-content: center;
  width: 1.75rem; height: 1.75rem; padding: 0; border: 0; border-radius: 50%;
  background: none; color: var(--bulma-text-weak); cursor: pointer;
}
.clear-search:hover, .clear-search:focus-visible { background: var(--bulma-background); color: var(--bulma-text); }

/* The add + : just the symbol, no button shape. */
.bare-plus {
  width: 2rem; height: 2rem; padding: 0; border: 0; border-radius: 50%;
  background: none; box-shadow: none; color: var(--bulma-primary); font-size: 1.1rem;
}
.bare-plus:hover, .bare-plus:focus-visible { background: var(--bulma-background); color: var(--bulma-primary); }
.bare-plus.is-loading::after { border-color: transparent transparent var(--bulma-primary) var(--bulma-primary) !important; }
</style>
