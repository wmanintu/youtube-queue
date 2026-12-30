import { describe, it, expect, vi, afterEach } from 'vitest'
vi.mock('../../src/lib/youtubePlayer.js', () => ({ probeVideo: vi.fn() }))
import { probeVideo } from '../../src/lib/youtubePlayer.js'
import { searchVideos, getVideos, QuotaError, toVideo, parseYouTubeId, parseIsoDuration, validateVideo, REJECT_COPY, QUOTA_COPY, YouTubeSetupError, lookupErrorMessage, withLength,
} from '../../src/lib/youtube.js'

const ID = 'dQw4w9WgXcQ'

describe('parseYouTubeId', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?v=${ID}&t=30s&list=PL123`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}/`,
    `https://www.youtube.com/live/${ID}?si=x`,
    `https://music.youtube.com/watch?v=${ID}&feature=share`,
    `  ${ID}  `,
  ])('parses %s', s => expect(parseYouTubeId(s)).toBe(ID))

  it('rejects plain text', () => expect(parseYouTubeId('never gonna give')).toBeNull())
  it('rejects other hosts', () => expect(parseYouTubeId(`https://example.com/watch?v=${ID}`)).toBeNull())
  it('parses embed links', () => expect(parseYouTubeId(`https://www.youtube.com/embed/${ID}`)).toBe(ID))
})

describe('parseIsoDuration', () => {
  it('parses durations', () => {
    expect(parseIsoDuration('PT3M33S')).toBe(213)
    expect(parseIsoDuration('PT1H2M')).toBe(3720)
    expect(parseIsoDuration('P0D')).toBe(0)
  })
})

const v = { videoId: ID, durationSec: 200, embeddable: true, isLive: false }
const ctx = { queuedIds: new Set(), nowPlayingId: null }

describe('validateVideo', () => {
  it('validates', () => {
    expect(validateVideo(v, ctx)).toEqual({ ok: true })
    expect(validateVideo({ ...v, durationSec: 901 }, ctx).reason).toBe('too_long')
    expect(validateVideo({ ...v, durationSec: 900 }, ctx).ok).toBe(true)
    expect(validateVideo({ ...v, isLive: true }, ctx).reason).toBe('live')
    expect(validateVideo({ ...v, embeddable: false }, ctx).reason).toBe('not_embeddable')
    expect(validateVideo(v, { ...ctx, queuedIds: new Set([ID]) }).reason).toBe('already_queued')
    expect(validateVideo(v, { ...ctx, nowPlayingId: ID }).reason).toBe('now_playing')
  })
  it('has copy for every reason', () => {
    for (const r of ['not_embeddable', 'live', 'too_long', 'already_queued', 'now_playing']) {
      expect(REJECT_COPY[r]).toBeTruthy()
    }
    expect(QUOTA_COPY).toBe('Search is resting for today — paste a YouTube link instead.')
  })
})

describe('scheme-less links', () => {
  it.each([`youtube.com/watch?v=${ID}`, `www.youtube.com/watch?v=${ID}`, `youtu.be/${ID}`])('parses %s', s =>
    expect(parseYouTubeId(s)).toBe(ID))
})

describe('toVideo', () => {
  it('flags live', () => {
    expect(toVideo({ id: 'x', snippet: { liveBroadcastContent: 'live' } }).isLive).toBe(true)
  })
  it('survives missing fields', () => {
    expect(() => toVideo({ id: 'x' })).not.toThrow()
  })
})

describe('API calls', () => {
  const ok = body => ({ ok: true, status: 200, json: async () => body })
  const item = id => ({ id, snippet: { title: id, liveBroadcastContent: 'none' }, contentDetails: { duration: 'PT1M' }, status: { embeddable: true } })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('searchVideos uses the right params then fetches details', async () => {
    vi.stubEnv('VITE_YT_API_KEY', 'k')
    const f = vi.fn()
      .mockResolvedValueOnce(ok({ items: [{ id: { videoId: 'a' } }, { id: { videoId: 'b' } }] }))
      .mockResolvedValueOnce(ok({ items: [item('b'), item('a')] }))
    vi.stubGlobal('fetch', f)
    const res = await searchVideos('hello')
    const u1 = f.mock.calls[0][0]
    expect(u1).toContain('/search?')
    for (const p of ['type=video', 'videoEmbeddable=true', 'maxResults=10']) expect(u1).toContain(p)
    const u2 = f.mock.calls[1][0]
    expect(u2).toContain('/videos?')
    expect(decodeURIComponent(u2)).toContain('id=a,b')
    expect(res.map(x => x.videoId)).toEqual(['a', 'b'])
  })

  it('quota 403 rejects with QuotaError', async () => {
    vi.stubEnv('VITE_YT_API_KEY', 'k')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }) }))
    await expect(searchVideos('x')).rejects.toBeInstanceOf(QuotaError)
  })

  it('without lookups, search still lists songs and the player gives the length on adding', async () => {
    vi.stubEnv('VITE_YT_API_KEY', 'k')
    const found = { ok: true, json: async () => ({ items: [{ id: { videoId: 'a' }, snippet: { title: 'Rock &amp; Roll&#39;s', channelTitle: 'C', liveBroadcastContent: 'none' } }] }) }
    const spent = { ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }) }
    const fetch = vi.fn(async (u) => (u.includes('/search?') ? found : spent))
    vi.stubGlobal('fetch', fetch)
    const [v] = await searchVideos('Kanye')
    expect(v).toMatchObject({ videoId: 'a', title: "Rock & Roll's", durationSec: null, embeddable: true, isLive: false })
    const calls = fetch.mock.calls.length
    await searchVideos(' kanye ') // the same words cost nothing
    expect(fetch.mock.calls.length).toBe(calls)
    probeVideo.mockResolvedValueOnce({ videoId: 'a', title: 'x', durationSec: 201, isLive: false })
    expect(await withLength(v)).toMatchObject({ title: "Rock & Roll's", durationSec: 201 })
    probeVideo.mockResolvedValueOnce(null)
    expect((await withLength(v)).embeddable).toBe(false)
    probeVideo.mockResolvedValueOnce({ videoId: 'b', durationSec: 9 })
    expect(await getVideos(['b'])).toEqual([{ videoId: 'b', durationSec: 9 }]) // a pasted link
    probeVideo.mockResolvedValueOnce(null)
    expect(await getVideos(['b'])).toEqual([])
  })

  it("a refused key rejects with Google's reason, not as a connection problem", async () => {
    vi.stubEnv('VITE_YT_API_KEY', 'k')
    const refuse = (status, error) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ error }) }))
    refuse(403, { errors: [{ reason: 'forbidden' }], details: [{ '@type': 'x' }, { reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] })
    let err = await searchVideos('x').catch((e) => e)
    expect(err).toBeInstanceOf(YouTubeSetupError)
    expect(lookupErrorMessage(err)).toContain('API_KEY_HTTP_REFERRER_BLOCKED')
    refuse(400, { errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] })
    err = await searchVideos('x').catch((e) => e)
    expect(err.reason).toBe('API_KEY_INVALID')
    refuse(429, { errors: [{ reason: 'rateLimitExceeded' }] })
    await expect(searchVideos('x')).rejects.toBeInstanceOf(QuotaError)
    expect(lookupErrorMessage(new Error('x'))).toBe("Couldn't reach YouTube. Try again.")
  })

  it('500 rejects with a generic error', async () => {
    vi.stubEnv('VITE_YT_API_KEY', 'k')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) }))
    const err = await getVideos(['a']).catch(e => e)
    expect(err).toBeInstanceOf(Error)
    expect(err).not.toBeInstanceOf(QuotaError)
  })

  it('throws when the key is missing', async () => {
    vi.stubEnv('VITE_YT_API_KEY', '')
    const f = vi.fn(); vi.stubGlobal('fetch', f)
    await expect(getVideos(['a'])).rejects.toThrow('Missing VITE_YT_API_KEY')
    expect(f).not.toHaveBeenCalled()
  })
})
