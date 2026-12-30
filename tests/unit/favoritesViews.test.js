import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const h = vi.hoisted(() => ({ favCb: null, favErr: null, profCb: null, profErr: null, pubCb: null, groupsCb: null, route: { params: { uid: 'bob' } } }))
vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(async () => ({ user: { uid: 'anon-1' } })),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('vue-router', () => ({ useRoute: () => h.route, RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } }))
vi.mock('../../src/services/queue.js', () => ({ ADD_RATE_COPY: 'You just added a song — try again in a few seconds.' }))
vi.mock('../../src/services/groups.js', () => ({
  watchGroups: vi.fn((cb) => { h.groupsCb = cb; return () => {} }),
}))
vi.mock('../../src/services/favorites.js', () => ({
  watchFavorites: vi.fn((uid, cb, err) => { h.favCb = cb; h.favErr = err; return () => {} }),
  watchProfile: vi.fn((uid, cb, err) => { h.profCb = cb; h.profErr = err; return () => {} }),
  watchPublicProfiles: vi.fn((cb) => { h.pubCb = cb; return () => {} }),
  countFavorites: vi.fn(async () => 7),
  setFavoritesPublic: vi.fn(async () => {}),
  removeFavorite: vi.fn(async () => {}),
  addFavoriteToGroup: vi.fn(),
}))

import MeView from '../../src/views/MeView.vue'
import DiscoverView from '../../src/views/DiscoverView.vue'
import UserFavoritesView from '../../src/views/UserFavoritesView.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { addFavoriteToGroup, removeFavorite, setFavoritesPublic } from '../../src/services/favorites.js'
import { REJECT_COPY } from '../../src/lib/youtube.js'
import { ADD_RATE_COPY } from '../../src/services/queue.js'

const favs = [
  { videoId: 'aaaaaaaaaaa', title: 'Song A', channelTitle: 'Chan', thumbnail: 'https://t/a.jpg' },
  { videoId: 'bbbbbbbbbbb', title: 'Song B', channelTitle: 'Chan', thumbnail: 'https://t/b.jpg' },
]
let pinia
function signIn() {
  const auth = useAuthStore()
  auth.user = { uid: 'me', displayName: 'Me' }
}
beforeEach(() => {
  pinia = createPinia(); setActivePinia(pinia)
  vi.clearAllMocks()
  Object.assign(h, { favCb: null, favErr: null, profCb: null, profErr: null, pubCb: null, groupsCb: null })
  h.route.params.uid = 'bob'
  Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true })
})
const mountIt = (C) => mount(C, { global: { plugins: [pinia] } })

describe('UserFavoritesView', () => {
  it('says when there is no such profile, whatever the favorites answer', async () => {
    const w = mountIt(UserFavoritesView)
    h.profCb(null); h.favErr?.({ code: 'permission-denied' }); await flushPromises()
    expect(w.text()).toContain('Profile not found')
    expect(w.text()).not.toContain('private')
  })
  it('shows "This list is private." on permission error', async () => {
    const w = mountIt(UserFavoritesView)
    h.favErr({ code: 'permission-denied' }); await flushPromises()
    expect(w.text()).toContain('This list is private.')
  })
  it('renders a public list', async () => {
    const w = mountIt(UserFavoritesView)
    h.profCb({ uid: 'bob', displayName: 'Bob' }); h.favCb(favs); await flushPromises()
    expect(w.text()).toContain("Bob's favorites")
    expect(w.findAll('.fav-row')).toHaveLength(2)
    expect(w.find('button.add-to-mix').exists()).toBe(false)
    expect(w.text()).not.toContain('Sign in to add')
    expect(w.find('.add-to-mix').exists()).toBe(false)
  })
  it('Add to a mix shows success, and REJECT_COPY on rejection', async () => {
    signIn()
    const w = mountIt(UserFavoritesView)
    const g = { id: 'g1', name: 'Alpha', slug: 'a' }
    h.profCb({ uid: 'bob', displayName: 'Bob' }); h.favCb(favs); h.groupsCb([g]); await flushPromises()
    await w.find('.add-to-mix').trigger('click')
    addFavoriteToGroup.mockResolvedValueOnce()
    await w.find('.space-item').trigger('click'); await flushPromises()
    expect(addFavoriteToGroup).toHaveBeenCalledWith(g, favs[0], expect.objectContaining({ uid: 'me' }))
    expect(w.text()).toContain('Added to Alpha')

    await w.find('.add-to-mix').trigger('click')
    addFavoriteToGroup.mockRejectedValueOnce(Object.assign(new Error(REJECT_COPY.already_queued), { code: 'already_queued' }))
    await w.find('.space-item').trigger('click'); await flushPromises()
    expect(w.text()).toContain(REJECT_COPY.already_queued)
    expect(w.text()).not.toContain('Added to Alpha')
  })
  it('maps add errors: rate_limited copy, otherwise generic', async () => {
    signIn()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = mountIt(UserFavoritesView)
    h.profCb({ uid: 'bob', displayName: 'Bob' }); h.favCb(favs); h.groupsCb([{ id: 'g1', name: 'Alpha', slug: 'a' }]); await flushPromises()
    await w.find('.add-to-mix').trigger('click')
    const attempt = async (e) => {
      addFavoriteToGroup.mockRejectedValueOnce(e)
      await w.find('.space-item').trigger('click'); await flushPromises()
      return w.find('.space-menu').text()
    }
    expect(await attempt(Object.assign(new Error(ADD_RATE_COPY), { code: 'rate_limited' }))).toContain(ADD_RATE_COPY)
    expect(await attempt(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }))).toContain("Couldn't add that song. Try again.")
    // Only REJECT_COPY's own codes pass their message through (not inherited keys).
    expect(await attempt(Object.assign(new Error('raw internals'), { code: 'toString' }))).not.toContain('raw internals')
    const t = await attempt(new TypeError('Failed to fetch'))
    expect(t).toContain("Couldn't add that song. Try again.")
    expect(t).not.toContain('Failed to fetch')
    // menu open: the error shows once, inside it
    expect(w.findAll('.add-message')).toHaveLength(1)
    err.mockRestore()
  })
  it('closes the menu when the list flips private', async () => {
    signIn()
    const w = mountIt(UserFavoritesView)
    h.profCb({ uid: 'bob', displayName: 'Bob' }); h.favCb(favs); await flushPromises()
    await w.find('.add-to-mix').trigger('click')
    expect(w.find('.space-menu').exists()).toBe(true)
    h.favErr({ code: 'permission-denied' }); await flushPromises()
    expect(w.find('.space-menu').exists()).toBe(false)
  })
})

describe('MeView', () => {
  it('signed out shows the sign-in prompt', () => {
    useAuthStore().ready = true
    const w = mountIt(MeView)
    expect(w.text()).toContain('Sign in to save')
  })
  it('empty list copy points at the star', async () => {
    signIn()
    const w = mountIt(MeView)
    h.favCb([]); await flushPromises()
    expect(w.text()).toContain('on any song to save it')
    expect(w.find('i.bi-star').exists()).toBe(true)
    expect(w.text()).not.toContain('heart')
  })
  it('Add to a music space opens the menu; picking a space adds it there; errors stay in the menu', async () => {
    signIn()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = mountIt(MeView)
    const g = { id: 'g1', name: 'Alpha', slug: 'a' }
    h.favCb(favs); h.profCb({ favoritesPublic: false }); h.groupsCb([g]); await flushPromises()
    expect(w.find('.space-menu').exists()).toBe(false)
    await w.findAll('.add-to-mix')[1].trigger('click')
    expect(w.find('.space-menu').exists()).toBe(true)
    addFavoriteToGroup.mockRejectedValueOnce(Object.assign(new Error(REJECT_COPY.too_long), { code: 'too_long' }))
    await w.find('.space-item').trigger('click'); await flushPromises()
    expect(w.find('.space-menu').text()).toContain(REJECT_COPY.too_long)
    addFavoriteToGroup.mockResolvedValueOnce()
    await w.find('.space-item').trigger('click'); await flushPromises()
    expect(addFavoriteToGroup).toHaveBeenLastCalledWith(g, favs[1], expect.objectContaining({ uid: 'me' }))
    expect(w.find('.space-menu').exists()).toBe(false)
    expect(w.text()).toContain('Added to Alpha')
    err.mockRestore()
  })
  it('lists favorites, removes, toggles public and shows the share link', async () => {
    signIn()
    const w = mountIt(MeView)
    h.favCb(favs); h.profCb({ favoritesPublic: false }); await flushPromises()
    expect(w.findAll('.fav-row')).toHaveLength(2)
    expect(w.find('.share-link').exists()).toBe(false)
    await w.find('input.switch').setValue(true)
    expect(setFavoritesPublic).toHaveBeenCalledWith('me', true)
    h.profCb({ favoritesPublic: true }); await flushPromises()
    expect(w.find('.share-link input').element.value).toBe(`${location.origin}/u/me`)
    await w.find('.copy-link').trigger('click'); await flushPromises()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${location.origin}/u/me`)
    await w.find('.remove-fav').trigger('click')
    expect(removeFavorite).toHaveBeenCalledWith('me', 'aaaaaaaaaaa')
  })
})

describe('DiscoverView', () => {
  it('renders profile cards with counts linking to /u/:uid', async () => {
    const w = mountIt(DiscoverView)
    h.pubCb([{ uid: 'bob', displayName: 'Bob', photoURL: 'https://p/b.jpg' }]); await flushPromises()
    const card = w.find('.profile-card')
    expect(card.text()).toContain('Bob')
    expect(card.text()).toContain('7 songs')
    expect(card.find('a').attributes('href')).toBe('/u/bob')
    h.pubCb([{ uid: 'cy', displayName: 'cy', photoURL: '' }]); await flushPromises()
    expect(w.find('.profile-card img').exists()).toBe(false)
    expect(w.find('.avatar-fallback').text()).toBe('C')
    h.pubCb([]); await flushPromises()
    expect(w.findAll('.profile-card')).toHaveLength(0)
  })
})
