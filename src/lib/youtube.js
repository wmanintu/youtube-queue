import { t } from './i18n.js'

const ID_RE = /^[A-Za-z0-9_-]{11}$/
export const MAX_DURATION_SEC = 900

// Why a song can't be added, in the chosen language (read when shown).
export const REJECT_COPY = Object.freeze({
  get not_embeddable() { return t('reject.not_embeddable') },
  get live() { return t('reject.live') },
  get too_long() { return t('reject.too_long') },
  get already_queued() { return t('reject.already_queued') },
  get now_playing() { return t('reject.now_playing') },
})

// The video id in a YouTube link, or null when it isn't one.
export function parseYouTubeId(input) {
  const text = String(input ?? '').trim()
  let url
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  const segments = url.pathname.split('/').filter(Boolean)
  let id = null
  if (host === 'youtu.be') {
    id = segments[0]
  } else if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
    if (url.searchParams.has('v')) id = url.searchParams.get('v')
    else if (['shorts', 'embed', 'live'].includes(segments[0])) id = segments[1]
  }
  return id && ID_RE.test(id) ? id : null
}

export function validateVideo(video, { queuedIds, nowPlayingId }) {
  if (!video.embeddable) return { ok: false, reason: 'not_embeddable' }
  if (video.isLive) return { ok: false, reason: 'live' }
  if (video.durationSec > MAX_DURATION_SEC) return { ok: false, reason: 'too_long' }
  if (video.videoId === nowPlayingId) return { ok: false, reason: 'now_playing' }
  if (queuedIds.has(video.videoId)) return { ok: false, reason: 'already_queued' }
  return { ok: true }
}

// The message to show when adding an existing song (favorite, history) fails:
// our own copy for known reasons, a generic line for anything unexpected.
export function addErrorMessage(e) {
  if (Object.hasOwn(REJECT_COPY, e?.code)) return REJECT_COPY[e.code]
  if (e?.code === 'rate_limited') return t('add.rateLimited')
  console.error(e)
  return t('add.failed')
}
