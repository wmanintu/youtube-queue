import { describe, it, expect, vi } from 'vitest'
import {
  resumeDecision, shouldSkipOnError, reanchorStartedAtMs, getDeviceId, DEVICE_ID_KEY,
} from '../../src/lib/speakerLogic.js'

describe('resumeDecision', () => {
  it('resumes mid-song', () => {
    const np = { startedAt: 1_000_000, durationSec: 200 }
    expect(resumeDecision(np, 1_000_000 + 75_000)).toEqual({ action: 'seek', atSec: 75 })
  })
  it('advances if past end', () => {
    expect(resumeDecision({ startedAt: 0, durationSec: 200 }, 201_000)).toEqual({ action: 'advance' })
  })
  it('idle when nothing playing', () => { expect(resumeDecision(null, 5)).toEqual({ action: 'idle' }) })
  it('accepts Firestore Timestamp-like startedAt', () => {
    const np = { startedAt: { toMillis: () => 10_000 }, durationSec: 100 }
    expect(resumeDecision(np, 40_000)).toEqual({ action: 'seek', atSec: 30 })
  })
  it('pending (null) startedAt or a slightly-future one seeks to 0', () => {
    expect(resumeDecision({ startedAt: null, durationSec: 100 }, 5)).toEqual({ action: 'seek', atSec: 0 })
    expect(resumeDecision({ startedAt: 10_000, durationSec: 100 }, 9_000)).toEqual({ action: 'seek', atSec: 0 })
  })
})

describe('shouldSkipOnError', () => {
  it('player error codes trigger skip', () => {
    for (const code of [100, 101, 150]) expect(shouldSkipOnError(code)).toBe(true)
    expect(shouldSkipOnError(5)).toBe(false)
    expect(shouldSkipOnError(2)).toBe(false)
  })
})

describe('reanchorStartedAtMs', () => {
  it('null when the player is within 2 s of startedAt', () => {
    expect(reanchorStartedAtMs(50, 100_000, 51_000)).toBeNull()
    expect(reanchorStartedAtMs(50, 100_000, 48_000)).toBeNull()
  })
  it('back-dated startedAt when off by more than 2 s (paused / buffered / seeked)', () => {
    // Player at 40 s, server now 100 s → started at 60 s.
    expect(reanchorStartedAtMs(40, 100_000, 50_000)).toBe(60_000)
  })
  it('never later than 1 s before server now (rules: startedAt <= request.time)', () => {
    expect(reanchorStartedAtMs(0, 100_000, 50_000)).toBe(99_000)
  })
})

describe('getDeviceId', () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }
  it('creates a UUID once and reuses it', () => {
    const s = mem()
    const id = getDeviceId(s, { randomUUID: () => '11111111-2222-4333-8444-555555555555' })
    expect(id).toBe('11111111-2222-4333-8444-555555555555')
    expect(s.getItem(DEVICE_ID_KEY)).toBe(id)
    expect(DEVICE_ID_KEY).toBe('officeMix.deviceId')
    expect(getDeviceId(s, { randomUUID: () => 'other' })).toBe(id)
  })
  it('falls back to getRandomValues when randomUUID is unavailable (non-secure origin)', () => {
    const s = mem()
    const cryptoObj = { getRandomValues: vi.fn((a) => { a.fill(0xab); return a }) }
    const id = getDeviceId(s, cryptoObj)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(cryptoObj.getRandomValues).toHaveBeenCalled()
  })
  it('still returns an id when storage throws', () => {
    const bad = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') } }
    expect(getDeviceId(bad, { randomUUID: () => 'abc' })).toBe('abc')
  })
  it('defaults to sessionStorage (per tab, survives a reload), not localStorage', () => {
    sessionStorage.clear(); localStorage.clear()
    const id = getDeviceId()
    expect(sessionStorage.getItem(DEVICE_ID_KEY)).toBe(id)
    expect(localStorage.getItem(DEVICE_ID_KEY)).toBeNull()
    expect(getDeviceId()).toBe(id)
  })
})
