import { describe, it, expect } from 'vitest'
import { AVATAR_DATA_URL, checkImageFile, profilePhoto, squareCrop } from '../../src/lib/avatar.js'

describe('avatar helpers', () => {
  it('profilePhoto prefers the custom picture, then the Google one', () => {
    expect(profilePhoto(null)).toBe('')
    expect(profilePhoto({ photoURL: 'https://g/a.png' })).toBe('https://g/a.png')
    expect(profilePhoto({ photoURL: 'https://g/a.png', customPhoto: 'data:image/jpeg;base64,AA==' })).toBe('data:image/jpeg;base64,AA==')
    expect(profilePhoto({ photoURL: '', customPhoto: '' })).toBe('')
  })
  it('checkImageFile accepts images up to 15 MB only', () => {
    expect(checkImageFile(null)).toBe('Please choose a picture.')
    expect(checkImageFile({ type: 'application/pdf', size: 10 })).toContain('image file')
    expect(checkImageFile({ type: 'image/png', size: 16 * 1024 * 1024 })).toContain('too big')
    expect(checkImageFile({ type: 'image/heic', size: 2_000_000 })).toBe('')
  })
  it('squareCrop takes the centre square', () => {
    expect(squareCrop(400, 200)).toEqual({ sx: 100, sy: 0, side: 200 })
    expect(squareCrop(200, 401)).toEqual({ sx: 0, sy: 100, side: 200 })
  })
  it('the data URL pattern matches what the rules accept', () => {
    expect(AVATAR_DATA_URL.test('data:image/jpeg;base64,/9j/4AAQ+/=')).toBe(true)
    expect(AVATAR_DATA_URL.test('data:image/svg+xml;base64,AA==')).toBe(false)
    expect(AVATAR_DATA_URL.test('https://evil/x.png')).toBe(false)
  })
})
