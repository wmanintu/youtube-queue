import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetForTests, findVideo } from '../../src/lib/youtubePlayer.js'

let player
const oembed = (body, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })))
function stubPlayer(over = {}) {
  window.YT = { Player: vi.fn(function (el, opts) {
    player = {
      opts, mute: vi.fn(), playVideo: vi.fn(), destroy: vi.fn(),
      getDuration: () => 213.4, getVideoData: () => ({ title: 'Song', author: '' }), ...over,
    }
    return player
  }) }
}
beforeEach(() => { vi.useFakeTimers(); __resetForTests(); oembed({ author_name: 'Artist' }) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete window.YT })
const start = async (id = 'a') => { const p = findVideo(id); p.catch(() => {}); await vi.advanceTimersByTimeAsync(0); return { p } }

describe('findVideo (no API key)', () => {
  it('gets title and length from the player and the channel from oEmbed, then cleans up', async () => {
    stubPlayer()
    const { p } = await start()
    player.opts.events.onReady(); await vi.advanceTimersByTimeAsync(200)
    expect(await p).toEqual({
      videoId: 'a', title: 'Song', channelTitle: 'Artist', durationSec: 213,
      thumbnail: 'https://i.ytimg.com/vi/a/mqdefault.jpg', embeddable: true, isLive: false,
    })
    expect(player.playVideo).not.toHaveBeenCalled()
    expect(player.destroy).toHaveBeenCalled()
    expect(document.body.children).toHaveLength(0)
  })

  it('still works when the channel is not available', async () => {
    oembed(null, false); stubPlayer()
    const { p } = await start()
    player.opts.events.onReady(); await vi.advanceTimersByTimeAsync(200)
    expect(await p).toMatchObject({ title: 'Song', channelTitle: '' })
  })

  it('plays muted when the length is slow to come', async () => {
    let sec = 0
    stubPlayer({ getDuration: () => sec })
    const { p } = await start()
    player.opts.events.onReady(); await vi.advanceTimersByTimeAsync(2600)
    expect(player.mute).toHaveBeenCalled(); expect(player.playVideo).toHaveBeenCalled()
    sec = 60; await vi.advanceTimersByTimeAsync(200)
    expect((await p).durationSec).toBe(60)
  })

  it('gives up when the player script never loads', async () => {
    const p = findVideo('a'); p.catch(() => {})
    await vi.advanceTimersByTimeAsync(12_000)
    await expect(p).rejects.toThrow('did not answer')
  })

  it('null when the player refuses the video; an error when it never answers', async () => {
    stubPlayer()
    let r = await start()
    player.opts.events.onError({ data: 150 })
    expect(await r.p).toBeNull()
    r = await start()
    await vi.advanceTimersByTimeAsync(12_000)
    await expect(r.p).rejects.toThrow('did not answer')
    expect(document.body.children).toHaveLength(0)
  })
})
