import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h as hv, ref } from 'vue'

const s = vi.hoisted(() => ({ lost: null }))
vi.mock('../../src/stores/auth.js', () => ({ useAuthStore: () => ({ speakerUid: async () => 'uid-1' }) }))
vi.mock('../../src/services/speaker.js', () => ({
  getDeviceId: () => 'me',
  claimSpeaker: vi.fn(async () => 'claimed'),
  releaseSpeaker: vi.fn(async () => {}),
  startHeartbeat: vi.fn(() => vi.fn()),
  watchClaim: vi.fn((g, d, onLost) => { s.lost = onLost; return vi.fn() }),
  advance: vi.fn(async () => null),
  cleanupHistory: vi.fn(async () => {}),
}))

import { useMixDriver, CLAIM_CHECK_MS, TICK_MS } from '../../src/composables/useMixDriver.js'
import { advance, claimSpeaker, releaseSpeaker, startHeartbeat } from '../../src/services/speaker.js'

const NOW = 1_800_000_000_000
const np = (over = {}) => ({ videoId: 'vvvvvvvvvvv', durationSec: 200, startedAt: NOW - 30_000, ...over })

function setup(g) {
  const group = ref(g)
  const songs = ref([])
  let api
  const C = defineComponent({ setup() { api = useMixDriver({ group, songs, serverNow: () => Date.now() }); return () => hv('div') } })
  const w = mount(C)
  return { w, group, songs, api: () => api }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ now: NOW, toFake: ['setInterval', 'clearInterval', 'Date'] })
})
afterEach(() => vi.useRealTimers())

describe('useMixDriver', () => {
  it('no other page is keeping the room going: this page takes the job and starts the queue', async () => {
    const t = setup({ id: 'eng', speaker: null, nowPlaying: null })
    await flushPromises()
    expect(claimSpeaker).toHaveBeenCalledWith('eng', 'uid-1', 'me', expect.any(Object))
    expect(startHeartbeat).toHaveBeenCalledWith('eng')
    expect(t.api().driving.value).toBe(true)
    expect(advance).not.toHaveBeenCalled() // queue empty
    t.songs.value = [{ id: 'a' }]
    await flushPromises()
    expect(advance).toHaveBeenCalledWith('eng', null, { skipped: false })
  })

  it('another page is keeping it going: this one only plays; it takes over once that page goes quiet', async () => {
    const t = setup({ id: 'eng', speaker: { deviceId: 'other', heartbeatAt: NOW - 5_000 }, nowPlaying: null })
    await flushPromises()
    expect(claimSpeaker).not.toHaveBeenCalled()
    t.api().onEnded('vvvvvvvvvvv')
    expect(advance).not.toHaveBeenCalled()
    vi.advanceTimersByTime(90_000 + CLAIM_CHECK_MS)
    await flushPromises()
    expect(claimSpeaker).toHaveBeenCalled()
    expect(t.api().driving.value).toBe(true)
  })

  it('songs wait and the page holding the job does nothing (it closed): this one takes over in seconds', async () => {
    const t = setup({ id: 'eng', speaker: { deviceId: 'gone', heartbeatAt: NOW - 1_000 }, nowPlaying: null })
    await flushPromises()
    vi.advanceTimersByTime(10_000)
    expect(claimSpeaker).not.toHaveBeenCalled() // nothing queued: nothing to rescue
    t.songs.value = [{ id: 'a' }]
    await flushPromises()
    vi.advanceTimersByTime(2_000)
    expect(claimSpeaker).not.toHaveBeenCalled() // a live page gets its chance first
    vi.advanceTimersByTime(3_000)
    await flushPromises()
    expect(claimSpeaker).toHaveBeenCalledWith('eng', 'uid-1', 'me', expect.objectContaining({ stuckDeviceId: 'gone' }))
    expect(advance).toHaveBeenCalledWith('eng', null, { skipped: false })
  })

  it('a live page starts the song in time: no takeover; a song long over is taken over', async () => {
    const speaker = { deviceId: 'other', heartbeatAt: NOW }
    const t = setup({ id: 'eng', speaker, nowPlaying: null })
    t.songs.value = [{ id: 'a' }, { id: 'b' }]
    vi.advanceTimersByTime(1_000)
    t.group.value = { ...t.group.value, nowPlaying: np({ startedAt: NOW + 1_000, durationSec: 30 }) }
    await flushPromises()
    vi.advanceTimersByTime(48_000)
    expect(claimSpeaker).not.toHaveBeenCalled()
    vi.advanceTimersByTime(4_000) // over 20 s past its end
    await flushPromises()
    expect(claimSpeaker).toHaveBeenCalledTimes(1)
  })

  it('a skip nobody carries out: this page takes over and skips', async () => {
    const cur = np()
    const t = setup({ id: 'eng', speaker: { deviceId: 'gone', heartbeatAt: NOW }, nowPlaying: cur, skipRequest: { videoId: cur.videoId, at: NOW } })
    await flushPromises()
    vi.advanceTimersByTime(2_000)
    expect(claimSpeaker).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2_000)
    await flushPromises()
    expect(claimSpeaker).toHaveBeenCalledWith('eng', 'uid-1', 'me', expect.objectContaining({ stuckDeviceId: 'gone' }))
    expect(advance).toHaveBeenCalledWith('eng', cur, { skipped: true })
    t.w.unmount()
  })

  it('waits longer after each failed takeover, and starts afresh when the job changes hands', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    claimSpeaker.mockRejectedValue(new Error('offline'))
    const t = setup({ id: 'eng', speaker: { deviceId: 'gone', heartbeatAt: NOW }, nowPlaying: null })
    t.songs.value = [{ id: 'a' }]
    for (let i = 0; i < 60; i++) { vi.advanceTimersByTime(1_000); await flushPromises() }
    expect(claimSpeaker.mock.calls.length).toBeGreaterThanOrEqual(4)
    expect(claimSpeaker.mock.calls.length).toBeLessThanOrEqual(6)
    claimSpeaker.mockReset().mockResolvedValue('claimed')
    t.group.value = { ...t.group.value, speaker: null }
    await flushPromises()
    expect(t.api().driving.value).toBe(true)
    warn.mockRestore()
  })

  it('when the page keeping the room going leaves, an open page takes over at once', async () => {
    const t = setup({ id: 'eng', speaker: { deviceId: 'other', heartbeatAt: NOW - 5_000 }, nowPlaying: null })
    await flushPromises()
    expect(claimSpeaker).not.toHaveBeenCalled()
    t.group.value = { ...t.group.value, speaker: null }
    await flushPromises()
    expect(claimSpeaker).toHaveBeenCalledTimes(1)
    expect(t.api().driving.value).toBe(true)
  })

  it('moves on when the song ends near its end, but not when someone drags their own video to the end', async () => {
    const t = setup({ id: 'eng', speaker: null, nowPlaying: np() })
    await flushPromises()
    t.api().onEnded('vvvvvvvvvvv') // 30 s into a 200 s song
    expect(advance).not.toHaveBeenCalled()
    t.group.value = { ...t.group.value, nowPlaying: np({ startedAt: NOW - 195_000 }) }
    await flushPromises()
    t.api().onEnded('vvvvvvvvvvv')
    await flushPromises()
    expect(advance).toHaveBeenCalledWith('eng', expect.objectContaining({ videoId: 'vvvvvvvvvvv' }), { skipped: false })
  })

  it('moves on by the clock when no player reports the end', async () => {
    setup({ id: 'eng', speaker: null, nowPlaying: np({ startedAt: NOW - 205_000 }) })
    await flushPromises()
    expect(advance).not.toHaveBeenCalled()
    vi.advanceTimersByTime(TICK_MS)
    await flushPromises()
    expect(advance).toHaveBeenCalledWith('eng', expect.objectContaining({ videoId: 'vvvvvvvvvvv' }), { skipped: false })
  })

  it('skips a song that cannot be played outside YouTube', async () => {
    const t = setup({ id: 'eng', speaker: null, nowPlaying: np() })
    await flushPromises()
    t.api().onError('vvvvvvvvvvv', 5) // other errors: no skip
    expect(advance).not.toHaveBeenCalled()
    t.api().onError('vvvvvvvvvvv', 150)
    await flushPromises()
    expect(advance).toHaveBeenCalledWith('eng', expect.objectContaining({ videoId: 'vvvvvvvvvvv' }), { skipped: true })
  })

  it('switching room or leaving gives the job up; losing it stops this page moving the queue', async () => {
    const t = setup({ id: 'eng', speaker: null, nowPlaying: null })
    await flushPromises()
    t.group.value = { id: 'sales', speaker: null, nowPlaying: null }
    await flushPromises()
    expect(releaseSpeaker).toHaveBeenCalledWith('eng', 'me')
    expect(claimSpeaker).toHaveBeenLastCalledWith('sales', 'uid-1', 'me', expect.any(Object))
    s.lost()
    expect(t.api().driving.value).toBe(false)
    t.w.unmount()
    expect(releaseSpeaker).toHaveBeenCalledTimes(1) // already lost: nothing left to give up
  })

  it('a skip request for this play of the song moves on, logged as skipped; an older one is ignored', async () => {
    const cur = np()
    const t = setup({ id: 'eng', speaker: null, nowPlaying: cur, skipRequest: { videoId: cur.videoId, at: NOW - 60_000 } })
    await flushPromises()
    expect(advance).not.toHaveBeenCalled() // asked before this play started (e.g. an earlier repeat)
    t.group.value = { ...t.group.value, skipRequest: { videoId: 'othervideoo', at: NOW } }
    await flushPromises()
    expect(advance).not.toHaveBeenCalled() // a different song
    t.group.value = { ...t.group.value, skipRequest: { videoId: cur.videoId, at: NOW } }
    await flushPromises()
    expect(advance).toHaveBeenCalledWith('eng', cur, { skipped: true })
  })

  it('a page that is not keeping the room going does not act on a skip request', async () => {
    const cur = np()
    setup({ id: 'eng', speaker: { deviceId: 'other', heartbeatAt: NOW - 5_000 }, nowPlaying: cur, skipRequest: { videoId: cur.videoId, at: NOW } })
    await flushPromises()
    expect(advance).not.toHaveBeenCalled()
  })
})
