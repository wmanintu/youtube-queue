<script setup>
import { computed, ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { addSong } from '../services/queue.js'
import { addErrorMessage, parseYouTubeId, REJECT_COPY, validateVideo } from '../lib/youtube.js'
import { findVideo } from '../lib/youtubePlayer.js'
import { canSearch, searchVideos, withLength } from '../lib/youtubeSearch.js'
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
const videos = ref([]) // the pasted link's song, or what a search found
const fromLink = ref(false)
const loading = ref(false)
const error = ref('')
const searchOnYouTube = ref('') // words to look for on YouTube itself, when searching here fails
const notice = ref('')
const adding = ref('') // videoId being added
let seq = 0 // drops answers that arrive after something newer was asked
let asked = '' // what the running lookup is for

const input = ref(null)
function focus() { input.value?.focus() }
// The X in the box: empties it, ready for the next song.
function clearText() {
  text.value = ''
  error.value = ''
  searchOnYouTube.value = ''
  focus()
}
defineExpose({ focus })

const searchable = canSearch()
const linkId = computed(() => parseYouTubeId(text.value))
const LOOKS_LIKE_LINK = /^\s*(https?:|www\.|youtu\.be\/|([a-z]+\.)?youtube\.com\/)/i
const queued = computed(() => new Set(props.queuedIds))
// Not a problem, just already done: shown with a tick instead of as an error.
const HERE = ['already_queued', 'now_playing']
const check = (v) => validateVideo(v, { queuedIds: queued.value, nowPlayingId: props.nowPlayingId })
const rows = computed(() => videos.value.map((video) => ({ video, check: check(video) })))
// The button by the box: searches, or adds the pasted link's song.
const searches = computed(() => searchable && !linkId.value)
const buttonLabel = computed(() => t(searches.value ? 'add.search' : 'add.button'))
const linked = computed(() => (fromLink.value ? videos.value[0] : null))

// A pasted link shows its song right away; + (or Enter) queues it. Words wait for Enter: the
// free YouTube allowance is about 100 searches a day.
watch(linkId, (id) => {
  if (id && id !== linked.value?.videoId) lookUp(id)
  else if (id) error.value = ''
})

async function run(what, isLink, find, onFail) {
  const mine = ++seq
  asked = what
  loading.value = true
  error.value = ''
  searchOnYouTube.value = ''
  notice.value = ''
  videos.value = []
  fromLink.value = isLink
  try {
    const found = await find()
    if (mine !== seq) return
    videos.value = found
    if (!found.length) error.value = t(isLink ? 'add.notFound' : 'add.noResults')
  } catch (e) {
    if (mine !== seq) return
    console.error(e)
    onFail(e)
  } finally {
    if (mine === seq) loading.value = false
  }
}

const lookUp = (id) => run(id, true, async () => [await findVideo(id)].filter(Boolean), () => { error.value = t('add.noReach') })

const search = (words) => run(words, false, () => searchVideos(words), (e) => {
  error.value = t({ quota: 'add.searchQuota', refused: 'add.searchRefused' }[e?.reason] ?? 'add.noReach')
  searchOnYouTube.value = words
})

function submit() {
  const words = text.value.trim()
  const id = linkId.value
  if (!words || adding.value || (loading.value && asked === (id ?? words))) return
  if (id) {
    if (id !== linked.value?.videoId) lookUp(id) // it failed before: try again
    else if (check(linked.value).ok) add(linked.value)
  } else if (searchable && !LOOKS_LIKE_LINK.test(words)) search(words)
  else {
    notice.value = ''
    searchOnYouTube.value = ''
    error.value = t('add.notLink')
  }
}

async function add(video) {
  adding.value = video.videoId
  error.value = ''
  notice.value = ''
  const wasLink = fromLink.value
  const mine = seq
  try {
    const song = await withLength(video)
    if (!check(song).ok) { // only now known: the row says why
      videos.value = videos.value.map((v) => (v.videoId === song.videoId ? song : v))
      return
    }
    await addSong(props.groupId, song, auth.user)
    notice.value = t('add.added', { title: song.title })
    if (wasLink && mine === seq) { // ready for the next link; found songs stay, to add more
      text.value = ''
      videos.value = []
    }
    emit('added', song)
  } catch (e) {
    error.value = addErrorMessage(e)
  } finally {
    adding.value = ''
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
              :inputmode="searchable ? 'search' : 'url'"
              :placeholder="t(searchable ? 'add.searchPlaceholder' : 'add.placeholder')"
              :aria-label="t(searchable ? 'add.searchAria' : 'add.aria')"
              autocomplete="off"
              @keydown.esc="text && (clearText(), $event.preventDefault())"
            />
            <button
              v-if="text" class="clear-search" type="button"
              :aria-label="t('add.clear')" :title="t('add.clearTitle')" @click="clearText"
            ><i class="bi bi-x-lg" aria-hidden="true"></i></button>
          </div>
          <div class="control">
            <button class="button is-primary search-button" :class="{ 'is-loading': loading }" type="submit" :aria-label="buttonLabel" :title="buttonLabel"><span class="icon" aria-hidden="true"><i class="bi" :class="searches ? 'bi-search' : 'bi-plus-lg'"></i></span></button>
          </div>
        </div>
      </form>
      <p v-if="error" class="help is-danger add-error" role="alert">{{ error }}
        <a v-if="searchOnYouTube" class="search-on-youtube" :href="`https://www.youtube.com/results?search_query=${encodeURIComponent(searchOnYouTube)}`" target="_blank" rel="noopener">{{ t('add.searchOnYouTube') }} <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a>
      </p>
      <p v-if="notice" class="help is-success add-notice" role="status">{{ notice }}</p>

      <p v-if="!searchable && !videos.length && !loading && !error" class="is-size-7 has-text-grey mt-3 link-hint">
        {{ t('add.hint') }} <a href="https://www.youtube.com/" target="_blank" rel="noopener">{{ t('add.openYouTube') }} <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a>
      </p>

      <SkeletonRows v-if="loading" :rows="fromLink ? 1 : 4" class="mt-3" />
      <ul v-if="rows.length" :key="rows[0].video.videoId" class="mt-3 fade-in">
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
              :aria-label="t('add.addAria', { title: video.title })"
              :title="t('add.addTitle')"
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
