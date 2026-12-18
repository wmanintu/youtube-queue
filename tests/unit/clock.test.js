import { describe, it, expect } from 'vitest'
import { targetPositionSec, needsSeek, isPastEnd } from '../../src/lib/clock.js'

describe('clock', () => {
  it('target position uses server offset', () => {
    expect(targetPositionSec(10_000, 40_000, 2_000)).toBe(32)
  })
  it('seek tolerance 2s', () => {
    expect(needsSeek(30, 32)).toBe(false); expect(needsSeek(30, 32.5)).toBe(true)
  })
  it('past end', () => { expect(isPastEnd(201, 200)).toBe(true); expect(isPastEnd(199, 200)).toBe(false) })
})
