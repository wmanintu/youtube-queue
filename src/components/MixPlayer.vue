<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createYouTubePlayer, PlayerState } from '../lib/youtubePlayer.js'
import { isPastEnd, needsSeek, targetPositionSec } from '../lib/clock.js'
import { toMillis } from '../lib/queue.js'
import { shouldSkipOnError } from '../lib/speakerLogic.js'
import { watchServerOffset } from '../services/serverTime.js'
import { t } from '../lib/i18n.js'

// The room's music video, on the mix page. Every device with the page open
// plays it with sound, at the same spot (startedAt + server time). It reports
// "ended" and errors; the page's queue mover decides what to do with them.
const props = defineProps({
  nowPlaying: { type: Object, default: null }, // visibleNowPlaying(group): null when nothing plays
})
const emit = defineEmits(['ended', 'error'])

const SYNC_EVERY_MS = 5000
const DRIFT_SEC = 3
const VOLUME_KEY = 'officeMix.volume'
const MUTED_KEY = 'officeMix.muted'

const host = ref(null)
const ready = ref(false)
const waiting = ref(true) // nothing playing (or it already ended)
const failed = ref('')
// While the player is still loading, a song in the room is not "nothing playing".
const idle = computed(() => waiting.value && (ready.value || !props.nowPlaying))
const muted = ref(false) // what the player reports
const wantMuted = ref(readStored(MUTED_KEY) === '1') // the person's own choice, kept on this device
const volume = ref(readVolume())
// Muted, but not by choice: the browser wants a tap before it plays sound.
const blocked = computed(() => muted.value && !wantMuted.value)

let player = null
let loaded = null // { videoId, startedAt: ms|null } — what the player has loaded
let offsetMs = 0
let unsubOffset = null
let timer = null
let destroyed = false
let wakeLock = null

function readStored(key) {
  try { return localStorage.getItem(key) } catch { return null }
}
function store(key, v) {
  try { localStorage.setItem(key, v) } catch { /* ignore */ }
}
function readVolume() {
  const v = Number(readStored(VOLUME_KEY))
  return Number.isFinite(v) && v > 0 && v <= 100 ? v : 100
}

const startedMs = (np) => (np?.startedAt != null ? toMillis(np.startedAt) : null)

function refreshMuted() {
  if (!player || !ready.value) return
  try { muted.value = !!player.isMuted?.() } catch { /* ignore */ }
}

// Bring the player in line with the room: load the right song at the right
// spot, or nudge it when it has drifted more than a few seconds.
function sync() {
  if (!player || !ready.value) return
  const np = props.nowPlaying
  const sa = startedMs(np)
  // A just-started song (server time still pending) starts from 0.
  const target = !np || sa == null || !Number.isFinite(sa) ? 0 : Math.max(0, targetPositionSec(sa, Date.now(), offsetMs))
  if (!np || isPastEnd(target, np.durationSec || 0)) {
    waiting.value = true
    if (loaded) {
      try { player.stopVideo() } catch { /* ignore */ }
      failed.value = '' // it was about the song that's gone
    }
    loaded = null
    return
  }
  waiting.value = false
  // Same song: only the server time arrived (pending → set), nothing to reload.
  const same = loaded && loaded.videoId === np.videoId
    && (loaded.startedAt === sa || loaded.startedAt == null || sa == null)
  if (!same) {
    loaded = { videoId: np.videoId, startedAt: sa }
    failed.value = ''
    player.loadVideoById({ videoId: np.videoId, startSeconds: target })
    return
  }
  if (sa != null) loaded.startedAt = sa
  if (sa != null && player.getPlayerState?.() === PlayerState.PLAYING
    && needsSeek(player.getCurrentTime(), target, DRIFT_SEC)) {
    player.seekTo(target, true)
  }
}

// Sound on at the chosen volume. A tap counts as the browser's go-ahead.
function soundOn() {
  wantMuted.value = false
  store(MUTED_KEY, '0')
  try {
    player?.unMute?.()
    player?.setVolume?.(volume.value)
  } catch { /* ignore */ }
  muted.value = false
  setTimeout(refreshMuted, 500)
}
function toggleMute() {
  if (muted.value) return soundOn()
  wantMuted.value = true
  store(MUTED_KEY, '1')
  try { player?.mute?.() } catch { /* ignore */ }
  muted.value = true
}
function setVolume(e) {
  const v = Math.min(100, Math.max(1, Number(e.target.value) || 100))
  volume.value = v
  store(VOLUME_KEY, String(v))
  if (muted.value) return soundOn() // turning the volume up means wanting to hear it
  try { player?.setVolume?.(v) } catch { /* ignore */ }
}

function onReady() {
  ready.value = true
  try {
    player.setVolume?.(volume.value)
    // Browsers only allow sound once the person has interacted with the page;
    // without that, start silent (so the video still plays) and offer a tap.
    const allowed = navigator.userActivation ? navigator.userActivation.hasBeenActive : true
    if (wantMuted.value || !allowed) player.mute?.()
    else player.unMute?.()
  } catch { /* ignore */ }
  sync()
  refreshMuted()
}

function onStateChange(e) {
  if (e.data === PlayerState.ENDED) {
    if (loaded?.videoId) emit('ended', loaded.videoId)
  } else if (e.data === PlayerState.PLAYING) {
    refreshMuted()
    requestWakeLock()
  }
}

function onError(e) {
  failed.value = shouldSkipOnError(e?.data)
    ? t('player.notAllowed')
    : t('player.cantPlay')
  if (loaded?.videoId) emit('error', { videoId: loaded.videoId, code: e?.data })
}

// Keep the screen awake while music plays (handy on a monitor).
async function requestWakeLock() {
  if (wakeLock || document.visibilityState !== 'visible') return
  try {
    const lock = (await navigator.wakeLock?.request('screen')) ?? null
    if (destroyed) return lock?.release?.().catch(() => {})
    wakeLock = lock
    lock?.addEventListener?.('release', () => { if (wakeLock === lock) wakeLock = null })
  } catch { /* not supported / denied */ }
}
function onVisibility() {
  if (document.visibilityState === 'visible' && !waiting.value) requestWakeLock()
}

onMounted(async () => {
  unsubOffset = watchServerOffset((ms) => (offsetMs = ms))
  document.addEventListener('visibilitychange', onVisibility)
  try {
    const p = await createYouTubePlayer(host.value, { onReady, onStateChange, onError })
    if (destroyed) return p.destroy?.()
    player = p
  } catch {
    failed.value = t('player.loadFailed')
  }
  timer = setInterval(() => { sync(); refreshMuted() }, SYNC_EVERY_MS)
})

watch(() => (props.nowPlaying ? `${props.nowPlaying.videoId}@${startedMs(props.nowPlaying)}` : null), () => sync())

onBeforeUnmount(() => {
  destroyed = true
  clearInterval(timer)
  if (unsubOffset) unsubOffset()
  document.removeEventListener('visibilitychange', onVisibility)
  try { player?.destroy?.() } catch { /* ignore */ }
  player = null
  wakeLock?.release?.().catch(() => {})
  wakeLock = null
})
</script>

<template>
  <div class="mix-player mb-4">
    <div class="player-frame" :class="{ 'is-idle': idle }">
      <div ref="host"></div>
      <Transition name="fade">
      <div v-if="idle" class="player-idle">
        <p class="idle-note"><i class="bi bi-music-note-beamed idle-icon" aria-hidden="true"></i><br />{{ t('player.idle1') }}<br />{{ t('player.idle2') }}</p>
      </div>
      </Transition>
      <button v-if="!idle && blocked" class="button is-primary is-medium sound-on" type="button" @click="soundOn">
        <span class="icon" aria-hidden="true"><i class="bi bi-volume-up-fill"></i></span><span>{{ t('player.tapSound') }}</span>
      </button>
    </div>
    <div class="player-controls">
      <button
        class="button is-ghost mute-toggle"
        type="button"
        :aria-label="muted ? t('player.unmute') : t('player.mute')"
        :title="muted ? t('player.unmute') : t('player.mute')"
        @click="toggleMute"
      ><span class="icon" aria-hidden="true"><i class="bi" :class="muted ? 'bi-volume-mute-fill' : 'bi-volume-up-fill'"></i></span></button>
      <input
        class="volume"
        type="range"
        min="1"
        max="100"
        :value="volume"
        :aria-label="t('player.volume')"
        @input="setVolume"
      />
      <slot name="controls" />
      <span class="is-size-7 has-text-grey player-note">{{ t('player.note') }}</span>
    </div>
    <p v-if="failed" class="help is-warning player-failed">{{ failed }}</p>
  </div>
</template>

<style scoped>
/* The song and the queue stay in view under the video on wide, low screens. */
.mix-player { max-width: max(20rem, calc(68vh * 16 / 9)); }
.player-frame {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #000;
  border: 1px solid var(--ms-ink);
  box-shadow: var(--ms-shadow);
  overflow: hidden;
}
.player-frame :deep(iframe) { position: absolute; inset: 0; width: 100%; height: 100%; }
.player-frame.is-idle :deep(iframe) { visibility: hidden; }
.player-idle {
  position: absolute; inset: 0;
  display: flex; align-items: center; justify-content: center;
  text-align: center; color: var(--ms-on-brand); padding: 1rem;
  background: radial-gradient(var(--ms-on-brand) 1px, transparent 1.5px) 0 0 / 24px 24px var(--ms-brand);
}
.idle-note { background: var(--ms-brand); padding: 1rem 1.5rem; font-weight: 500; }
.idle-icon { font-size: 2.5rem; line-height: 1; }
.sound-on { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 2; }
.player-controls { display: flex; align-items: center; gap: 0.5rem; margin-top: 1rem; flex-wrap: wrap; }
.volume { width: 7rem; accent-color: var(--bulma-primary); }
.player-note { margin-left: auto; }
/* Phones: the slider shrinks so sound, volume, repeat and skip stay on one line. */
@media screen and (max-width: 480px) {
  .player-controls { gap: 0.25rem; }
  .volume { width: auto; flex: 1 1 3rem; min-width: 3rem; }
  .player-note { flex-basis: 100%; }
}
</style>
