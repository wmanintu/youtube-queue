import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../src/lib/youtubePlayer.js', () => ({ findVideo: vi.fn() }))
import { findVideo } from '../../src/lib/youtubePlayer.js'
import { canSearch, parseIsoDuration, searchVideos, withLength } from '../../src/lib/youtubeSearch.js'

const ok = (body) => ({ ok: true, status: 200, json: async () => body })
const no = (status, error) => ({ ok: false, status, json: async () => ({ error }) })
const spent = no(403, { errors: [{ reason: 'quotaExceeded' }] })
const found = ok({ items: [
  { id: { videoId: 'a' }, snippet: { title: 'Rock &amp; Roll&#39;s', channelTitle: 'C', liveBroadcastContent: 'none' } },
  { id: { videoId: 'b' }, snippet: { title: 'B', liveBroadcastContent: 'live' } },
] })
const answer = (search, videos) => {
  const f = vi.fn(async (u) => (u.includes('/search?') ? search : videos))
  vi.stubGlobal('fetch', f)
  return f
}
beforeEach(() => vi.stubEnv('VITE_YT_API_KEY', 'k'))
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('searchVideos', () => {
  it('asks for playable videos, adds lengths, and remembers the same words', async () => {
    const f = answer(found, ok({ items: [{ id: 'b', contentDetails: { duration: 'P0D' } }, { id: 'a', contentDetails: { duration: 'PT3M33S' } }] }))
    const res = await searchVideos('Hello  There')
    expect(res).toMatchObject([
      { videoId: 'a', title: "Rock & Roll's", channelTitle: 'C', durationSec: 213, embeddable: true, isLive: false, thumbnail: 'https://i.ytimg.com/vi/a/mqdefault.jpg' },
      { videoId: 'b', durationSec: null, isLive: true },
    ])
    for (const p of ['type=video', 'videoEmbeddable=true', 'key=k']) expect(f.mock.calls[0][0]).toContain(p)
    await searchVideos(' hello there ')
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('still lists songs when lengths are refused; the player gives them on adding', async () => {
    answer(found, spent)
    const [v] = await searchVideos('no lengths')
    expect(v.durationSec).toBeNull()
    findVideo.mockResolvedValueOnce({ durationSec: 201, isLive: false })
    expect(await withLength(v)).toMatchObject({ title: "Rock & Roll's", durationSec: 201 })
    findVideo.mockResolvedValueOnce(null)
    expect((await withLength(v)).embeddable).toBe(false)
  })

  it('says what kind of problem it was, and asks again next time', async () => {
    for (const [res, reason] of [
      [spent, 'quota'], [no(429, {}), 'quota'], [no(500), 'unreachable'],
      [no(403, { errors: [{ reason: 'forbidden' }], details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] }), 'refused'],
      [no(400, { errors: [{ reason: 'badRequest' }] }), 'refused'],
    ]) {
      answer(res)
      await expect(searchVideos('x')).rejects.toMatchObject({ reason })
    }
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    await expect(searchVideos('x')).rejects.toMatchObject({ reason: 'unreachable' })
    answer(ok({ items: [] }))
    expect(await searchVideos('x')).toEqual([])
  })
})

it('search needs a key', () => {
  expect(canSearch()).toBe(true)
  vi.stubEnv('VITE_YT_API_KEY', '')
  expect(canSearch()).toBe(false)
})

it('parses lengths', () => {
  expect(['PT3M33S', 'PT1H2M', 'P0D', undefined].map(parseIsoDuration)).toEqual([213, 3720, 0, 0])
})
