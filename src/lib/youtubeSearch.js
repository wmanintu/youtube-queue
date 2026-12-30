import { findVideo } from './youtubePlayer.js'

// Searching YouTube by words, with the YouTube Data API. Optional: without VITE_YT_API_KEY, or on a
// day the free allowance runs out, songs are still added by link (findVideo needs no key).
// The key is public (it's in the site), so in Google Cloud it only works from this site's address.
const API = 'https://www.googleapis.com/youtube/v3/'
const TIMEOUT_MS = 10_000

export const canSearch = () => !!import.meta.env.VITE_YT_API_KEY

// reason: 'quota' (used up for today), 'refused' (a problem with the key) or 'unreachable'.
export class SearchError extends Error {
  constructor(reason, detail) {
    super(`YouTube search: ${reason} (${detail})`)
    this.name = 'SearchError'
    this.reason = reason
  }
}
const QUOTA_REASONS = ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded']

async function call(endpoint, params) {
  const qs = new URLSearchParams({ ...params, key: import.meta.env.VITE_YT_API_KEY })
  let res
  try {
    res = await fetch(`${API}${endpoint}?${qs}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (e) {
    throw new SearchError('unreachable', e.name)
  }
  if (res.ok) return res.json()
  const { error } = await res.json().catch(() => ({}))
  const reasons = (error?.errors ?? []).map((e) => e.reason)
  const why = error?.details?.find((d) => d.reason)?.reason ?? reasons[0] ?? res.status
  if (res.status === 429 || reasons.some((r) => QUOTA_REASONS.includes(r))) throw new SearchError('quota', why)
  throw new SearchError(res.status < 500 ? 'refused' : 'unreachable', why)
}

// The same words again during a visit cost nothing.
const searched = new Map()
export async function searchVideos(words) {
  const key = words.trim().replace(/\s+/g, ' ').toLowerCase()
  if (!searched.has(key)) searched.set(key, await search(key))
  return searched.get(key)
}

async function search(q) {
  const found = await call('search', { part: 'snippet', q, type: 'video', videoEmbeddable: 'true', maxResults: '10' })
  const videos = (found.items ?? []).filter((i) => i.id?.videoId).map(({ id, snippet = {} }) => ({
    videoId: id.videoId,
    title: plainText(snippet.title),
    channelTitle: plainText(snippet.channelTitle),
    thumbnail: `https://i.ytimg.com/vi/${id.videoId}/mqdefault.jpg`,
    durationSec: null, // see below
    embeddable: true, // that's what was asked for
    isLive: (snippet.liveBroadcastContent ?? 'none') !== 'none',
  }))
  if (!videos.length) return videos
  // Lengths are a second question, with an allowance of its own. Without them the songs are still
  // worth showing: withLength() asks the player when one is added.
  const more = await call('videos', { part: 'contentDetails', id: videos.map((v) => v.videoId).join(',') }).catch(() => null)
  const length = new Map((more?.items ?? []).map((i) => [i.id, parseIsoDuration(i.contentDetails?.duration)]))
  return videos.map((v) => ({ ...v, durationSec: length.get(v.videoId) || null }))
}

// A video ready to queue: finds the length when the search couldn't give it.
export async function withLength(video) {
  if (video.durationSec != null || video.isLive) return video
  const found = await findVideo(video.videoId)
  return found
    ? { ...video, durationSec: found.durationSec, isLive: found.isLive }
    : { ...video, embeddable: false }
}

export function parseIsoDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '')
  if (!m) return 0
  const [, d = 0, h = 0, min = 0, s = 0] = m
  return ((+d * 24 + +h) * 60 + +min) * 60 + +s
}

// Search answers have &amp; and &#39; in their titles.
const plainText = (s) => new DOMParser().parseFromString(s ?? '', 'text/html').documentElement.textContent
