import { describe, it, expect } from 'vitest'
import { randomId, slugIsRandom, spaceSlug, toSlug } from '../../src/lib/slug.js'

const fixed = () => 0 // randomId -> 'aaaaaa'

describe('toSlug', () => {
  it('slugs', () => { expect(toSlug('  R&D — Team #2 ')).toBe('r-d-team-2') })
})

describe('spaceSlug', () => {
  it('English names keep a readable address', () => {
    expect(spaceSlug('Design Team')).toBe('design-team')
    expect(spaceSlug('x'.repeat(60))).toBe('x'.repeat(40))
  })
  it('Thai-only names get a short random address', () => {
    expect(spaceSlug('ห้องเพลง', fixed)).toBe('aaaaaa')
    expect(spaceSlug('ห้องเพลง')).toMatch(/^[a-z0-9]{6}$/)
  })
  it('mixed names keep the English part plus a random ending', () => {
    expect(spaceSlug('ทีม A', fixed)).toBe('a-aaaaaa')
    expect(spaceSlug('R&D — Team', fixed)).toBe('r-d-team') // punctuation is fine
  })
  it('symbol-only names still get an address', () => {
    expect(spaceSlug('!!!', fixed)).toBe('aaaaaa')
    expect(spaceSlug('🎵🎵', fixed)).toBe('aaaaaa')
  })
  it('always fits the rules: ^[a-z0-9-]{1,40}$', () => {
    for (const n of ['ห้องเพลง', 'ทีม ' + 'A'.repeat(80), 'a', '日本語 Music Room 2026']) {
      expect(spaceSlug(n)).toMatch(/^[a-z0-9-]{1,40}$/)
    }
  })
  it('slugIsRandom: only for names that need a random ending', () => {
    expect(slugIsRandom('Design Team')).toBe(false)
    expect(slugIsRandom('ห้องเพลง')).toBe(true)
    expect(slugIsRandom('!!!')).toBe(true)
  })
  it('randomId uses only unambiguous characters', () => {
    expect(randomId(50)).toMatch(/^[a-km-np-z2-9]{50}$/)
  })
})
