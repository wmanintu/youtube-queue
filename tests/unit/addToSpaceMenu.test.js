import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {}, rtdb: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(), signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/favorites.js', () => ({ addFavoriteToGroup: vi.fn(async () => {}) }))

import AddToSpaceMenu from '../../src/components/AddToSpaceMenu.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { addFavoriteToGroup } from '../../src/services/favorites.js'

const A = { id: 'a', name: 'Alpha' }, B = { id: 'b', name: 'Beta' }
const song = { videoId: 'vvvvvvvvvvv', title: 'A Song' }
let pinia, w
beforeEach(() => { pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks(); useAuthStore().user = { uid: 'me', displayName: 'Me' } })
afterEach(() => { w?.unmount(); vi.useRealTimers() })
const mountMenu = (props = {}) => (w = mount(AddToSpaceMenu, { props: { video: song, groups: [A, B], ...props }, global: { plugins: [pinia] }, attachTo: document.body }))

describe('AddToSpaceMenu', () => {
  it('the + opens a menu of music spaces under it; picking one adds the song there only, then closes with a note', async () => {
    vi.useFakeTimers()
    mountMenu()
    const btn = w.find('button.add-to-mix')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(w.find('.space-menu').exists()).toBe(false)
    await btn.trigger('click')
    expect(btn.attributes('aria-expanded')).toBe('true')
    expect(w.findAll('.space-item').map((b) => b.text())).toEqual(['Alpha', 'Beta'])
    expect(addFavoriteToGroup).not.toHaveBeenCalled()
    await w.findAll('.space-item')[1].trigger('click'); await flushPromises()
    expect(addFavoriteToGroup).toHaveBeenCalledTimes(1)
    expect(addFavoriteToGroup).toHaveBeenCalledWith(B, song, expect.objectContaining({ uid: 'me' }))
    expect(w.find('.space-menu').exists()).toBe(false)
    expect(w.find('.added-note').text()).toBe('Added to Beta')
    expect(w.emitted('added')[0]).toEqual([B])
    vi.advanceTimersByTime(3100); await flushPromises()
    expect(w.find('.added-note').exists()).toBe(false)
  })

  it('an error stays in the open menu', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    addFavoriteToGroup.mockRejectedValueOnce(Object.assign(new Error('That song is already in the queue.'), { code: 'already_queued' }))
    mountMenu()
    await w.find('button.add-to-mix').trigger('click')
    await w.find('.space-item').trigger('click'); await flushPromises()
    expect(w.find('.space-menu .menu-error').text()).toBe('That song is already in the queue.')
    err.mockRestore()
  })

  it('Esc or a click elsewhere closes it', async () => {
    mountMenu()
    await w.find('button.add-to-mix').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await flushPromises()
    expect(w.find('.space-menu').exists()).toBe(false)
    await w.find('button.add-to-mix').trigger('click')
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); await flushPromises()
    expect(w.find('.space-menu').exists()).toBe(false)
  })

  it('a label makes a text button; signed out shows nothing', async () => {
    mountMenu({ label: 'Add to a music space' })
    expect(w.find('button.add-to-mix').text()).toBe('Add to a music space')
    w.unmount()
    useAuthStore().user = null
    mountMenu()
    expect(w.find('button').exists()).toBe(false)
  })
})
