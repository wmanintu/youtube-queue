<script setup>
import { computed, ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { addSong } from '../services/queue.js'
import { addErrorMessage, parseYouTubeId, REJECT_COPY, validateVideo } from '../lib/youtube.js'
import { findVideo } from '../lib/youtubePlayer.js'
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
const video = ref(null) // the pasted link's song
const loading = ref(false)
const error = ref('')
const notice = ref('')
const adding = ref(false)
let seq = 0 // drops answers that arrive after a newer link was pasted

const input = ref(null)
function focus() { input.value?.focus() }
// The X in the box: empties it, ready for another link.
function clearText() {
  text.value = ''
  error.value = ''
  focus()
}
defineExpose({ focus })

const queued = computed(() => new Set(props.queuedIds))
// Not a problem, just already done: shown with a tick instead of as an error.
const HERE = ['already_queued', 'now_playing']
const check = computed(() => video.value
  && validateVideo(video.value, { queuedIds: queued.value, nowPlayingId: props.nowPlayingId }))

// A pasted link shows its song right away; + (or Enter) queues it.
watch(text, (q) => {
  const id = parseYouTubeId(q)
  if (id && id !== video.value?.videoId) lookUp(id)
  else if (id) error.value = ''
})

async function lookUp(id) {
  const mine = ++seq
  loading.value = true
  error.value = ''
  notice.value = ''
  video.value = null
  try {
    const found = await findVideo(id)
    if (mine !== seq) return
    video.value = found
    if (!found) error.value = t('add.notFound')
  } catch (e) {
    if (mine !== seq) return
    console.error(e)
    error.value = t('add.noReach')
  } finally {
    if (mine === seq) loading.value = false
  }
}

function submit() {
  if (loading.value || adding.value || !text.value.trim()) return
  const id = parseYouTubeId(text.value)
  if (!id) {
    notice.value = ''
    error.value = t('add.notLink')
  } else if (id !== video.value?.videoId) lookUp(id) // it failed before: try again
  else if (check.value.ok) add()
}

async function add() {
  adding.value = true
  error.value = ''
  notice.value = ''
  const song = video.value
  try {
    await addSong(props.groupId, song, auth.user)
    notice.value = t('add.added', { title: song.title })
    text.value = '' // ready for the next link
    video.value = null
    emit('added', song)
  } catch (e) {
    error.value = addErrorMessage(e)
  } finally {
    adding.value = false
  }
}

// Channel and length, whichever are known.
const details = (v) => [v.channelTitle, fmt(v.durationSec)].filter(Boolean).join(' · ')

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
              inputmode="url"
              :placeholder="t('add.placeholder')"
              :aria-label="t('add.aria')"
              autocomplete="off"
              @keydown.esc="text && (clearText(), $event.preventDefault())"
            />
            <button
              v-if="text" class="clear-search" type="button"
              :aria-label="t('add.clear')" :title="t('add.clearTitle')" @click="clearText"
            ><i class="bi bi-x-lg" aria-hidden="true"></i></button>
          </div>
          <div class="control">
            <button class="button is-primary search-button" :class="{ 'is-loading': loading }" type="submit" :aria-label="t('add.button')" :title="t('add.button')"><span class="icon" aria-hidden="true"><i class="bi bi-plus-lg"></i></span></button>
          </div>
        </div>
      </form>
      <p v-if="error" class="help is-danger add-error" role="alert">{{ error }}</p>
      <p v-if="notice" class="help is-success add-notice" role="status">{{ notice }}</p>

      <p v-if="!video && !loading && !error" class="is-size-7 has-text-grey mt-3 link-hint">
        {{ t('add.hint') }} <a href="https://www.youtube.com/" target="_blank" rel="noopener">{{ t('add.openYouTube') }} <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a>
      </p>

      <SkeletonRows v-if="loading" :rows="1" class="mt-3" />
      <ul v-if="video" :key="video.videoId" class="mt-3 fade-in">
        <li class="media result-row">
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
              :class="{ 'is-loading': adding }"
              :disabled="adding"
              type="button"
              :aria-label="t('add.addAria', { title: video.title })"
              :title="t('add.addTitle')"
              @click="add"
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
