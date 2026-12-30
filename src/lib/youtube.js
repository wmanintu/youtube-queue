import { intlLocale, t } from './i18n.js'
import { probeVideo } from './youtubePlayer.js'

const API = 'https://www.googleapis.com/youtube/v3/'
const ID_RE = /^[A-Za-z0-9_-]{11}$/
export const MAX_DURATION_SEC = 900

export const QUOTA_COPY = 'Search is resting for today — paste a YouTube link instead.'

// Why a song can't be added, in the chosen language (read when shown).
export const REJECT_COPY = Object.freeze({
  get not_embeddable() { return t('reject.not_embeddable') },
  get live() { return t('reject.live') },
  get too_long() { return t('reject.too_long') },
  get already_queued() { return t('reject.already_queued') },
  get now_playing() { return t('reject.now_playing') },
})

// The day's allowance is used up. Searching and looking songs up are counted apart:
// `lookups` = songs can't be looked up; the player is asked instead (probeVideo).
export class QuotaError extends Error {
  constructor({ lookups = false } = {}) {
    super(QUOTA_COPY)
    this.name = 'QuotaError'
    this.lookups = lookups
  }
}

// YouTube answered, but refuses this site's key (wrong key, website not allowed, API not
// turned on…). Trying again won't help, so the message gives Google's reason.
export class YouTubeSetupError extends Error {
  constructor(reason) {
    super(`YouTube refused the request: ${reason}`)
    this.name = 'YouTubeSetupError'
    this.reason = reason
  }
}
const QUOTA_REASONS = ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded']

export function parseYouTubeId(input) {
  const text = String(input ?? '').trim()
  if (ID_RE.test(text)) return text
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

export function parseIsoDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '')
  if (!m) return 0
  const [, d = 0, h = 0, min = 0, s = 0] = m
  return ((+d * 24 + +h) * 60 + +min) * 60 + +s
}

export function toVideo(item) {
  const { snippet = {}, contentDetails = {}, status = {} } = item
  return {
    videoId: item.id,
    title: snippet.title,
    channelTitle: snippet.channelTitle,
    thumbnail: snippet.thumbnails?.medium?.url,
    durationSec: parseIsoDuration(contentDetails.duration),
    embeddable: status.embeddable === true,
    isLive: snippet.liveBroadcastContent !== 'none',
  }
}

export function validateVideo(video, { queuedIds, nowPlayingId }) {
  if (!video.embeddable) return { ok: false, reason: 'not_embeddable' }
  if (video.isLive) return { ok: false, reason: 'live' }
  if (video.durationSec > MAX_DURATION_SEC) return { ok: false, reason: 'too_long' }
  if (video.videoId === nowPlayingId) return { ok: false, reason: 'now_playing' }
  if (queuedIds.has(video.videoId)) return { ok: false, reason: 'already_queued' }
  return { ok: true }
}

async function call(endpoint, params) {
  const key = import.meta.env.VITE_YT_API_KEY
  if (!key) throw new Error('Missing VITE_YT_API_KEY')
  const qs = new URLSearchParams({ ...params, key })
  const res = await fetch(`${API}${endpoint}?${qs}`)
  if (!res.ok) {
    let body = null
    try { body = await res.json() } catch { /* ignore */ }
    const reasons = (body?.error?.errors ?? []).map((e) => e.reason)
    if (res.status === 429 || reasons.some((r) => QUOTA_REASONS.includes(r))) throw new QuotaError({ lookups: endpoint === 'videos' })
    const why = body?.error?.details?.find((d) => d.reason)?.reason
    if (res.status === 403 || why?.startsWith('API_KEY')) throw new YouTubeSetupError(why ?? reasons[0] ?? res.status)
    throw new Error(`YouTube API error ${res.status}`)
  }
  return res.json()
}

const noLookups = (e) => e instanceof QuotaError && e.lookups

export async function getVideos(ids) {
  try {
    return await lookUpVideos(ids)
  } catch (e) {
    if (!noLookups(e) || ids.length !== 1) throw e
    const video = await probeVideo(ids[0])
    return video ? [video] : []
  }
}

async function lookUpVideos(ids) {
  if (!ids.length) return []
  const data = await call('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') })
  const byId = new Map((data.items ?? []).map(i => [i.id, toVideo(i)]))
  return ids.filter(id => byId.has(id)).map(id => byId.get(id))
}

// Searching the same words again during a visit costs nothing.
const searched = new Map()
export async function searchVideos(q) {
  const words = q.trim().toLowerCase()
  if (!searched.has(words)) searched.set(words, await searchYouTube(q))
  return searched.get(words)
}

async function searchYouTube(q) {
  const data = await call('search', {
    part: 'snippet', q, type: 'video', videoEmbeddable: 'true', maxResults: '10',
  })
  const items = data.items ?? []
  try {
    return await lookUpVideos(items.map(i => i.id.videoId))
  } catch (e) {
    if (!noLookups(e)) throw e
    // Still worth showing: withLength() finds the length when a song is added.
    return items.map((i) => ({
      ...toVideo({ id: i.id.videoId, snippet: i.snippet }),
      title: plainText(i.snippet?.title), channelTitle: plainText(i.snippet?.channelTitle),
      durationSec: null, embeddable: true, // the search only asks for embeddable videos
    }))
  }
}

// Search answers have &amp; and &#39; in their titles; lookups don't.
const plainText = (s) => new DOMParser().parseFromString(s ?? '', 'text/html').documentElement.textContent

// A video ready to queue: asks the player for a length the search couldn't give.
export async function withLength(video) {
  if (video.durationSec != null) return video
  const found = await probeVideo(video.videoId)
  if (!found) return { ...video, embeddable: false }
  return { ...video, durationSec: found.durationSec, isLive: found.isLive }
}

// Why a search or lookup failed, in the chosen language.
export function lookupErrorMessage(e) {
  return e instanceof YouTubeSetupError ? t('search.refused', { reason: e.reason }) : t('search.noReach')
}

// The message to show when adding an existing song (favorite, history) fails:
// our own copy for known reasons, a generic line for anything unexpected.
export function addErrorMessage(e) {
  if (Object.hasOwn(REJECT_COPY, e?.code)) return REJECT_COPY[e.code]
  if (e?.code === 'rate_limited') return t('add.rateLimited')
  if (e instanceof QuotaError) return t('quota')
  if (e instanceof YouTubeSetupError) return lookupErrorMessage(e)
  console.error(e)
  return t('add.failed')
}

// ---- Music charts (Discover) ----
// YouTube has no worldwide chart: both lists are for one country.
export const CHART_REGIONS = [
  ['US', 'United States'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['AU', 'Australia'],
  ['IN', 'India'], ['PH', 'Philippines'], ['TH', 'Thailand'], ['JP', 'Japan'], ['KR', 'South Korea'],
  ['DE', 'Germany'], ['FR', 'France'], ['BR', 'Brazil'], ['MX', 'Mexico'],
]
const MUSIC_CATEGORY = '10'
const CHART_TTL_MS = 3 * 60 * 60 * 1000 // charts change slowly; saves YouTube quota

// The country to start with: the browser's own, if it's in the list.
export function defaultRegion(lang = globalThis.navigator?.language) {
  const r = String(lang ?? '').split('-')[1]?.toUpperCase()
  return CHART_REGIONS.some(([c]) => c === r) ? r : 'US'
}

function withViews(item) {
  const v = toVideo(item)
  v.viewCount = Number(item.statistics?.viewCount ?? 0)
  return v
}

const loadingNow = new Map() // two lists asking for the same chart at once share one request
async function cached(key, load, now = Date.now(), ttl = CHART_TTL_MS) {
  try {
    const hit = JSON.parse(localStorage.getItem(key) || 'null')
    if (hit && now - hit.at < ttl && Array.isArray(hit.items)) return hit.items
  } catch { /* ignore a bad cache entry */ }
  if (!loadingNow.has(key)) loadingNow.set(key, load().finally(() => loadingNow.delete(key)))
  const items = await loadingNow.get(key)
  try { localStorage.setItem(key, JSON.stringify({ at: now, items })) } catch { /* storage full or off */ }
  return items
}

// YouTube's "most popular" music chart for a country (up to 50 songs), minus
// Shorts and live streams. One cheap request serves both lists.
const CHART_SIZE = 50
const MIN_SONG_SEC = 61
export function musicChart(region) {
  return cached(`officeMix.chart.music.${region}`, async () => {
    const data = await call('videos', {
      part: 'snippet,contentDetails,status,statistics', chart: 'mostPopular',
      videoCategoryId: MUSIC_CATEGORY, regionCode: region, maxResults: String(CHART_SIZE),
    })
    return (data.items ?? []).map(withViews).filter((v) => !v.isLive && v.durationSec >= MIN_SONG_SEC)
  })
}

// Trending: the chart in YouTube's own order (what's hot right now).
export async function trendingMusic(region, max = 10) {
  return (await musicChart(region)).slice(0, max)
}

// Top 10: the chart's songs with the most views.
export async function topMusic(region, max = 10) {
  return [...(await musicChart(region))].sort((x, y) => y.viewCount - x.viewCount).slice(0, max)
}

// ---- Genres (Discover) ----
// YouTube has no genre chart. A genre is a search by YouTube's own music topic
// (its official genre list), most-viewed from the last year, in that country.
// A search costs 100 quota units, so a genre loads only when picked and is
// remembered for 12 hours on that device.
export const GENRES = [
  ['pop', 'Pop', '/m/064t9'],
  ['hiphop', 'Hip-hop', '/m/0glt670'],
  ['rnb', 'R&B', '/m/06j6l'],
  ['rock', 'Rock', '/m/06by7'],
  ['latin', 'Latin', '/m/0g293'],
  ['asian', 'K-pop & Asian', '/m/028sqc'],
  ['electronic', 'Electronic', '/m/02lkt'],
  ['country', 'Country', '/m/01lyv'],
  ['indie', 'Indie', '/m/05rwpb'],
  ['soul', 'Soul', '/m/0gywn'],
  ['reggae', 'Reggae', '/m/06cqb'],
  ['jazz', 'Jazz', '/m/03_d0'],
  ['classical', 'Classical', '/m/0ggq0m'],
  ['christian', 'Christian', '/m/02mscn'],
]
const GENRE_TTL_MS = 12 * 60 * 60 * 1000
const GENRE_WINDOW_DAYS = 365

export function genreMusic(region, key, max = 10, now = Date.now()) {
  const g = GENRES.find(([k]) => k === key)
  if (!g) return Promise.reject(new Error(`Unknown genre: ${key}`))
  return cached(`officeMix.genre3.${key}.${region}`, async () => {
    const data = await call('search', {
      part: 'snippet', topicId: g[2], type: 'video', videoCategoryId: MUSIC_CATEGORY, regionCode: region,
      videoEmbeddable: 'true', order: 'viewCount', maxResults: '50',
      publishedAfter: new Date(now - GENRE_WINDOW_DAYS * 864e5).toISOString(),
    })
    const ids = (data.items ?? []).map((i) => i.id?.videoId).filter(Boolean)
    if (!ids.length) return []
    const v = await call('videos', { part: 'snippet,contentDetails,status,statistics', id: ids.join(',') })
    const byId = new Map((v.items ?? []).map((i) => [i.id, withViews(i)]))
    return ids.map((id) => byId.get(id))
      .filter((x) => x && !x.isLive && x.durationSec >= MIN_SONG_SEC && x.durationSec <= MAX_DURATION_SEC)
      .sort((x, y) => y.viewCount - x.viewCount)
      .slice(0, max)
  }, now, GENRE_TTL_MS)
}

// 1234567 → "1.2M views" (Thai: "การดู 1.2 ล้าน ครั้ง")
export function formatViews(n) {
  const fmt = new Intl.NumberFormat(intlLocale(), { notation: 'compact', maximumFractionDigits: 1 })
  return t('charts.views', { n: fmt.format(n || 0) })
}

// A chart country's name in the chosen language.
export function regionName(code) {
  const en = CHART_REGIONS.find(([c]) => c === code)?.[1] ?? code
  if (intlLocale() === 'en') return en
  try { return new Intl.DisplayNames([intlLocale()], { type: 'region' }).of(code) || en } catch { return en }
}
export const genreLabel = (key) => t(`genre.${key}`)
