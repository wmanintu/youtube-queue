import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(async () => ({ user: { uid: 'anon-1' } })),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/favorites.js', () => ({
  watchIsFavorite: vi.fn((u, v, cb) => { cb(false); return () => {} }),
  saveFavorite: vi.fn(),
  removeFavorite: vi.fn(),
}))

import FavoriteButton from '../../src/components/FavoriteButton.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { saveFavorite } from '../../src/services/favorites.js'

const video = { videoId: 'aaaaaaaaaaa', title: 'Song', thumbnail: 'https://i.ytimg.com/vi/a/mq.jpg' }
let pinia
beforeEach(() => { pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks() })
const mountFav = () => mount(FavoriteButton, { props: { video, groupId: 'g1' }, global: { plugins: [pinia] } })

describe('FavoriteButton', () => {
  it('signed out: no favorite button at all', () => {
    const w = mountFav()
    expect(w.find('button').exists()).toBe(false)
    expect(w.find('.favorite-button').exists()).toBe(false)
  })

  it('signed in: a failed save shows the error inline', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    saveFavorite.mockRejectedValueOnce(new Error('offline'))
    const w = mountFav()
    expect(w.find('.fav-error').exists()).toBe(false)
    await w.find('button.fav-toggle').trigger('click'); await flushPromises()
    expect(saveFavorite).toHaveBeenCalledWith('u1', video, 'g1')
    expect(w.find('.fav-error').text()).toBe("Couldn't save that.")
    expect(w.find('.fav-error').classes()).toEqual(expect.arrayContaining(['help', 'is-danger']))
    err.mockRestore()
  })
})
