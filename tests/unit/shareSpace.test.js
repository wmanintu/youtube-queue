import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('qrcode', () => ({ toDataURL: vi.fn(async (text) => `data:image/png;base64,QR(${text})`) }))

import ShareSpace from '../../src/components/ShareSpace.vue'
import { spaceUrl } from '../../src/lib/share.js'
import { toDataURL } from 'qrcode'

const group = { id: 'x7k2pq', name: 'ห้องเพลง', slug: 'x7k2pq' }
const mountShare = (props = {}) =>
  mount(ShareSpace, { props: { group, ...props }, global: { stubs: { teleport: true } } })

beforeEach(() => { vi.clearAllMocks(); delete navigator.share })
afterEach(() => { delete navigator.share })

describe('spaceUrl', () => {
  it('builds the space link from the site address', () => {
    expect(spaceUrl('design-team', 'https://example.test')).toBe('https://example.test/g/design-team')
  })
})

describe('ShareSpace', () => {
  it('opens a QR code of the space link, with the link, copy and download', async () => {
    const w = mountShare()
    expect(w.find('.share-modal').exists()).toBe(false)
    expect(w.find('button.share-open').text()).toContain('Share')
    await w.find('button.share-open').trigger('click'); await flushPromises()
    const url = `${location.origin}/g/x7k2pq`
    expect(toDataURL).toHaveBeenCalledWith(url, expect.objectContaining({ margin: 2 }))
    expect(w.find('.share-modal').exists()).toBe(true)
    expect(w.find('.share-title').text()).toBe('ห้องเพลง')
    expect(w.find('img.qr-image').attributes('src')).toBe(`data:image/png;base64,QR(${url})`)
    expect(w.find('input.share-url').element.value).toBe(url)
    expect(w.find('.copy-button').exists()).toBe(true)
    expect(w.find('a.share-download').attributes('download')).toBe('music-space-x7k2pq-qr.png')
    expect(w.find('.share-native').exists()).toBe(false) // no share sheet in this browser
  })

  it('closes with the ✕, the background or Esc', async () => {
    const w = mountShare()
    await w.find('button.share-open').trigger('click'); await flushPromises()
    await w.find('.share-modal button.delete').trigger('click')
    expect(w.find('.share-modal').exists()).toBe(false)
    await w.find('button.share-open').trigger('click'); await flushPromises()
    await w.find('.modal-background').trigger('click')
    expect(w.find('.share-modal').exists()).toBe(false)
    await w.find('button.share-open').trigger('click'); await flushPromises()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await flushPromises()
    expect(w.find('.share-modal').exists()).toBe(false)
  })

  it("uses the phone's share sheet where there is one", async () => {
    navigator.share = vi.fn(async () => {})
    const w = mountShare()
    await w.find('button.share-open').trigger('click'); await flushPromises()
    await w.find('button.share-native').trigger('click'); await flushPromises()
    expect(navigator.share).toHaveBeenCalledWith(expect.objectContaining({ title: 'ห้องเพลง', url: `${location.origin}/g/x7k2pq` }))
  })

  it('if the QR code fails, says so and still offers the link', async () => {
    toDataURL.mockRejectedValueOnce(new Error('nope'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const w = mountShare()
    await w.find('button.share-open').trigger('click'); await flushPromises()
    expect(w.find('.share-failed').exists()).toBe(true)
    expect(w.find('input.share-url').exists()).toBe(true)
    expect(w.find('a.share-download').exists()).toBe(false)
  })

  it('compact: icon only, labelled for screen readers', () => {
    const w = mountShare({ compact: true })
    expect(w.find('button.share-open').text()).toBe('')
    expect(w.find('button.share-open').attributes('aria-label')).toContain('ห้องเพลง')
  })
})
