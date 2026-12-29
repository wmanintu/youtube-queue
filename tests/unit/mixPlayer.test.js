import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const h = vi.hoisted(() => ({ events: null, player: null }))
vi.mock('../../src/services/serverTime.js', () => ({ watchServerOffset: vi.fn((cb) => { cb(0); return () => {} }) }))
vi.mock('../../src/lib/youtubePlayer.js', () => ({
  PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
  createYouTubePlayer: vi.fn(async (el, events) => {
    h.events = events
    let isMuted = false
    h.player = {
      state: 1,
      time: 0,
      loadVideoById: vi.fn(),
      stopVideo: vi.fn(),
      seekTo: vi.fn(),
      getPlayerState: () => h.player.state,
      getCurrentTime: () => h.player.time,
      mute: vi.fn(() => { isMuted = true }),
      unMute: vi.fn(() => { isMuted = false }),
      isMuted: () => isMuted,
      setVolume: vi.fn(),
      destroy: vi.fn(),
    }
    return h.player
  }),
}))

import MixPlayer from '../../src/components/MixPlayer.vue'

const song = (over = {}) => ({ videoId: 'vvvvvvvvvvv', title: 'S', durationSec: 200, startedAt: Date.now() - 30_000, ...over })

async function mountPlayer(nowPlaying, { active = true } = {}) {
  Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { hasBeenActive: active } })
  const w = mount(MixPlayer, { props: { nowPlaying } })
  await flushPromises()
  h.events.onReady()
  await flushPromises()
  return w
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
})
afterEach(() => { delete navigator.userActivation })

describe('MixPlayer', () => {
  it('plays the current song at the room\'s spot, with sound', async () => {
    const w = await mountPlayer(song())
    const arg = h.player.loadVideoById.mock.calls[0][0]
    expect(arg.videoId).toBe('vvvvvvvvvvv')
    expect(arg.startSeconds).toBeGreaterThan(28)
    expect(arg.startSeconds).toBeLessThan(32)
    expect(h.player.unMute).toHaveBeenCalled()
    expect(w.find('.sound-on').exists()).toBe(false)
    expect(w.find('.player-idle').exists()).toBe(false)
  })

  it('nothing playing: shows "Nothing playing" and loads nothing', async () => {
    const w = await mountPlayer(null)
    expect(w.find('.player-idle').text()).toContain('Nothing playing')
    expect(h.player.loadVideoById).not.toHaveBeenCalled()
  })

  it('while the player is still loading, a playing song never reads as "Nothing playing"', async () => {
    const w = mount(MixPlayer, { props: { nowPlaying: song() } })
    expect(w.find('.player-idle').exists()).toBe(false)
    await w.setProps({ nowPlaying: null })
    expect(w.find('.player-idle').exists()).toBe(true)
  })

  it('a just-started song (server time pending) starts from 0 and is not reloaded when the time arrives', async () => {
    const w = await mountPlayer(song({ startedAt: null }))
    expect(h.player.loadVideoById).toHaveBeenCalledWith({ videoId: 'vvvvvvvvvvv', startSeconds: 0 })
    await w.setProps({ nowPlaying: song({ startedAt: Date.now() }) })
    expect(h.player.loadVideoById).toHaveBeenCalledTimes(1)
    // The next song loads.
    await w.setProps({ nowPlaying: song({ videoId: 'wwwwwwwwwww', startedAt: Date.now() }) })
    const last = h.player.loadVideoById.mock.lastCall[0]
    expect(last.videoId).toBe('wwwwwwwwwww')
    expect(last.startSeconds).toBeLessThan(1)
  })

  it('reports when the song ends and when it cannot play', async () => {
    const w = await mountPlayer(song())
    h.events.onStateChange({ data: 0 })
    expect(w.emitted('ended')[0]).toEqual(['vvvvvvvvvvv'])
    h.events.onError({ data: 150 })
    expect(w.emitted('error')[0]).toEqual([{ videoId: 'vvvvvvvvvvv', code: 150 }])
    await flushPromises()
    expect(w.find('.player-failed').text()).toContain('Skipping')
  })

  it('without a tap on the page yet, starts silent and offers "Tap for sound"', async () => {
    const w = await mountPlayer(song(), { active: false })
    expect(h.player.mute).toHaveBeenCalled()
    await w.find('.sound-on').trigger('click')
    expect(h.player.unMute).toHaveBeenCalled()
    expect(w.find('.sound-on').exists()).toBe(false)
  })

  it('mute is the person\'s choice and is remembered on this device (no "Tap for sound" then)', async () => {
    let w = await mountPlayer(song())
    await w.find('.mute-toggle').trigger('click')
    expect(h.player.mute).toHaveBeenCalled()
    expect(w.find('.sound-on').exists()).toBe(false)
    w.unmount()
    w = await mountPlayer(song())
    expect(h.player.mute).toHaveBeenCalled()
    expect(w.find('.mute-toggle').attributes('aria-label')).toBe('Unmute')
    expect(w.find('.sound-on').exists()).toBe(false)
  })

  it('volume is kept on this device', async () => {
    const w = await mountPlayer(song())
    await w.find('input.volume').setValue('40')
    expect(h.player.setVolume).toHaveBeenLastCalledWith(40)
    expect(localStorage.getItem('officeMix.volume')).toBe('40')
  })

  it('nudges the video back in line when it drifts more than 3 s', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      await mountPlayer(song())
      h.player.time = 5 // should be ~30
      vi.advanceTimersByTime(5000)
      expect(h.player.seekTo).toHaveBeenCalled()
      expect(h.player.seekTo.mock.calls[0][0]).toBeGreaterThan(28)
    } finally {
      vi.useRealTimers()
    }
  })
})
