import { describe, it, expect } from 'vitest'
import { isSpeakerOnline } from '../../src/lib/queue.js'

const NOW = 1_000_000_000
describe('isSpeakerOnline', () => {
  it('null speaker is offline', () => {
    expect(isSpeakerOnline(null, NOW)).toBe(false)
    expect(isSpeakerOnline(undefined, NOW)).toBe(false)
  })
  it('89 s ago is online, 91 s ago is offline', () => {
    expect(isSpeakerOnline({ heartbeatAt: NOW - 89_000 }, NOW)).toBe(true)
    expect(isSpeakerOnline({ heartbeatAt: NOW - 91_000 }, NOW)).toBe(false)
  })
  it('accepts Firestore Timestamp-like values', () => {
    expect(isSpeakerOnline({ heartbeatAt: { toMillis: () => NOW - 10_000 } }, NOW)).toBe(true)
    expect(isSpeakerOnline({ heartbeatAt: { seconds: (NOW - 200_000) / 1000, nanoseconds: 0 } }, NOW)).toBe(false)
  })
  it('missing heartbeat (pending server time) is treated as online', () => {
    expect(isSpeakerOnline({ uid: 'a', heartbeatAt: null }, NOW)).toBe(true)
  })
})

import { visibleNowPlaying } from '../../src/lib/queue.js'

describe('visibleNowPlaying', () => {
  const NOW2 = 1_800_000_000_000
  const np = (startedAgoSec, durationSec = 200) => ({ title: 'S', durationSec, startedAt: NOW2 - startedAgoSec * 1000 })
  const live = { heartbeatAt: NOW2 - 5_000 }
  const late = { heartbeatAt: NOW2 - 120_000 }
  it('nothing when there is no song', () => {
    expect(visibleNowPlaying({ nowPlaying: null, speaker: live }, NOW2)).toBe(null)
    expect(visibleNowPlaying(null, NOW2)).toBe(null)
  })
  it('the page that kept the room going left (speaker null): still playing until the song has had time to finish', () => {
    expect(visibleNowPlaying({ nowPlaying: np(30), speaker: null }, NOW2)?.title).toBe('S')
    expect(visibleNowPlaying({ nowPlaying: np(215), speaker: null }, NOW2)).toBe(null)
  })
  it('shows the song while the monitor is online', () => {
    expect(visibleNowPlaying({ nowPlaying: np(30), speaker: live }, NOW2)?.title).toBe('S')
  })
  it('a late heartbeat keeps the song until it has had time to finish (+10 s)', () => {
    expect(visibleNowPlaying({ nowPlaying: np(150), speaker: late }, NOW2)?.title).toBe('S')
    expect(visibleNowPlaying({ nowPlaying: np(209), speaker: late }, NOW2)?.title).toBe('S')
    expect(visibleNowPlaying({ nowPlaying: np(211), speaker: late }, NOW2)).toBe(null)
  })
  it('a just-started song (startedAt pending) shows', () => {
    expect(visibleNowPlaying({ nowPlaying: { title: 'S', durationSec: 200, startedAt: null }, speaker: late }, NOW2)?.title).toBe('S')
  })
})
