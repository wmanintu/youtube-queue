import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import AppFooter from '../../src/components/AppFooter.vue'

describe('AppFooter', () => {
  it('shows the MIT license and copyright, and credits the tools used', () => {
    const w = mount(AppFooter)
    const text = w.text()
    expect(text).toContain('Music Space')
    expect(text).toContain('Wut Manintu')
    expect(w.find('a[href="https://opensource.org/license/mit"]').text()).toBe('MIT License')
    for (const name of ['Vue', 'Vue Router', 'Pinia', 'Vite', 'Bulma', 'Bootstrap Icons', 'node-qrcode', 'IBM Plex', 'Silkscreen', 'Firebase', 'YouTube']) {
      expect(w.findAll('a').some((a) => a.text() === name)).toBe(true)
    }
    expect(text).toContain('Silkscreen and Firebase.')
    // Every outside link opens in a new tab without passing this page along.
    for (const a of w.findAll('a')) {
      expect(a.attributes('target')).toBe('_blank')
      expect(a.attributes('rel')).toContain('noopener')
    }
  })
})
