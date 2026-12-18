import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import CopyButton from '../../src/components/CopyButton.vue'

afterEach(() => { vi.useRealTimers(); delete navigator.clipboard })

describe('CopyButton', () => {
  it('copies the text, shows a tick and "Copied", then goes back', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const w = mount(CopyButton, { props: { text: 'Big Buck Bunny', label: 'Copy title' } })
    expect(w.attributes('aria-label')).toBe('Copy title')
    expect(w.find('i').classes()).toContain('bi-copy')
    await w.trigger('click'); await flushPromises()
    expect(writeText).toHaveBeenCalledWith('Big Buck Bunny')
    expect(w.find('i').classes()).toContain('bi-check2')
    expect(w.find('[role=status]').text()).toBe('Copied')
    expect(w.attributes('title')).toBe('Copied!')
    vi.advanceTimersByTime(1600); await flushPromises()
    expect(w.find('i').classes()).toContain('bi-copy')
  })

  it('without clipboard access it falls back to the select-and-copy way', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => { throw new Error('denied') }) } })
    document.execCommand = vi.fn(() => true)
    const w = mount(CopyButton, { props: { text: 'Sintel' } })
    await w.trigger('click'); await flushPromises()
    expect(document.execCommand).toHaveBeenCalledWith('copy')
    expect(w.find('i').classes()).toContain('bi-check2')
  })

  it('says so when copying fails', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => { throw new Error('denied') }) } })
    document.execCommand = vi.fn(() => false)
    const w = mount(CopyButton, { props: { text: 'Sintel' } })
    await w.trigger('click'); await flushPromises()
    expect(w.find('[role=status]').text()).toBe("Couldn't copy")
  })
})
