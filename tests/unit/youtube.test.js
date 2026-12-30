import { describe, it, expect } from 'vitest'
import { parseYouTubeId, validateVideo, REJECT_COPY } from '../../src/lib/youtube.js'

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
    `  https://youtu.be/${ID}  `,
  ])('parses %s', s => expect(parseYouTubeId(s)).toBe(ID))

  it.each(['never gonna give', ID, 'https://www.youtube.com/', 'https://www.youtube.com/@RickAstleyYT', ''])('%s is not a video link', s => expect(parseYouTubeId(s)).toBeNull())
  it('rejects other hosts', () => expect(parseYouTubeId(`https://example.com/watch?v=${ID}`)).toBeNull())
  it('parses embed links', () => expect(parseYouTubeId(`https://www.youtube.com/embed/${ID}`)).toBe(ID))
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
  })
})

describe('scheme-less links', () => {
  it.each([`youtube.com/watch?v=${ID}`, `www.youtube.com/watch?v=${ID}`, `youtu.be/${ID}`])('parses %s', s =>
    expect(parseYouTubeId(s)).toBe(ID))
})
