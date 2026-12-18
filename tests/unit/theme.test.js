import { describe, it, expect, beforeEach, vi } from 'vitest'
import { applyTheme, currentTheme, THEME_KEY, toggleTheme } from '../../src/lib/theme.js'

const prefersDark = (dark) => { window.matchMedia = vi.fn(() => ({ matches: dark })) }

beforeEach(() => { localStorage.clear(); delete document.documentElement.dataset.theme })

describe('theme', () => {
  it('follows the device setting until the user picks one', () => {
    prefersDark(true)
    expect(applyTheme()).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    prefersDark(false)
    expect(currentTheme()).toBe('light')
  })

  it('toggle flips, applies and remembers the choice', () => {
    prefersDark(true)
    expect(toggleTheme()).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    expect(currentTheme()).toBe('light') // saved choice beats the device setting
    expect(toggleTheme()).toBe('dark')
  })
})
