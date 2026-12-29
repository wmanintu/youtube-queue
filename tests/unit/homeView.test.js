import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'

const h = vi.hoisted(() => ({ groupsCb: null, counts: {}, route: null, push: null, replace: null }))
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  h.route = reactive({ query: {} })
  return {
    useRoute: () => h.route,
    useRouter: () => ({ push: h.push, replace: h.replace }),
    RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  }
})
vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(async () => ({ user: { uid: 'anon-1' } })),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/groups.js', () => ({
  watchGroups: vi.fn((cb) => { h.groupsCb = cb; return () => {} }),
  watchQueueCount: vi.fn((id, cb) => { cb(h.counts[id] ?? 0); return () => {} }),
  createGroup: vi.fn(),
}))

import HomeView from '../../src/views/HomeView.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { createGroup } from '../../src/services/groups.js'

const stubs = { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } }
const NOW = Date.now()
const groups = [
  { id: 'a', name: 'Alpha', slug: 'a', nowPlaying: null, speaker: null },
  { id: 'b', name: 'Beta', slug: 'b', nowPlaying: { title: 'Song B', thumbnail: 'http://t/b.jpg' }, speaker: { uid: 'u', heartbeatAt: NOW - 10_000 } },
  // Gamma: a song was playing but its screen went away (heartbeat stale).
  { id: 'c', name: 'Gamma', slug: 'c', nowPlaying: { title: 'Song C', thumbnail: 'http://t/c.jpg', durationSec: 200, startedAt: NOW - 1_000_000 }, speaker: { uid: 'u', heartbeatAt: NOW - 200_000 } },
]
let pinia
function mountHome() {
  return mount(HomeView, { global: { plugins: [pinia], stubs } })
}
beforeEach(() => {
  h.route.query = {}
  h.push = vi.fn()
  h.replace = vi.fn((loc) => { h.route.query = loc.query || {} })
  pinia = createPinia(); setActivePinia(pinia)
  h.counts = { a: 0, b: 3, c: 1 }
  vi.clearAllMocks()
})

describe('HomeView', () => {
  it('renders the groups as a list', async () => {
    const w = mountHome()
    h.groupsCb(groups); await flushPromises()
    const cards = w.findAll('.group-card')
    expect(cards).toHaveLength(3)
    expect(cards[0].text()).toContain('Alpha')
    expect(cards[0].text()).toContain('Quiet right now')
    expect(cards[1].text()).toContain('Song B')
    expect(cards[1].text()).toContain('3 queued')
    // No speaker status badge; a mix whose screen went away reads as quiet.
    expect(w.text()).not.toContain('Speaker offline')
    expect(cards[2].text()).not.toContain('Song C')
    expect(cards[2].text()).toContain('Quiet right now')
    expect(cards[1].find('a').attributes('href')).toBe('/g/b')
    expect(cards[1].element.tagName).toBe('LI') // a plain list row, not a card
    expect(w.find('ul.group-list').exists()).toBe(true)
    w.unmount()
  })

  it('signed out shows no create button or sign-in prompt; signed in shows + New music space', async () => {
    let w = mountHome(); h.groupsCb([]); await flushPromises()
    expect(w.text()).not.toContain('Sign in to create a group')
    expect(w.find('.sign-in-prompt').exists()).toBe(false)
    expect(w.find('button.new-group').exists()).toBe(false)
    w.unmount()
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    w = mountHome(); h.groupsCb([]); await flushPromises()
    expect(w.find('button.new-group').text()).toBe('New music space')
    expect(w.text()).toContain('Discover favorites')
  })

  it('duplicate name shows "That name is taken."', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    createGroup.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'name-taken' }))
    const w = mountHome(); h.groupsCb([]); await flushPromises()
    await w.find('button.new-group').trigger('click')
    await w.find('input.group-name').setValue('Alpha')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('That name is taken.')
  })

  it('a Thai-only name is allowed (it gets a random address)', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    createGroup.mockResolvedValueOnce({ id: 'x7k2pq', slug: 'x7k2pq' })
    const w = mountHome(); h.groupsCb([]); await flushPromises()
    await w.find('button.new-group').trigger('click')
    await w.find('input.group-name').setValue('ห้องเพลง')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(createGroup).toHaveBeenCalledWith('ห้องเพลง', expect.objectContaining({ uid: 'u1' }))
    expect(w.find('.create-error').exists()).toBe(false)
  })

  it('shows placeholders until the list arrives; the dialog takes the cursor and Esc closes it', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mount(HomeView, { attachTo: document.body, global: { plugins: [pinia], stubs } })
    expect(w.find('.skeleton-rows').exists()).toBe(true)
    h.groupsCb(groups); await flushPromises()
    expect(w.find('.skeleton-rows').exists()).toBe(false)
    const btn = w.find('button.new-group')
    btn.element.focus()
    await btn.trigger('click'); await flushPromises()
    expect(document.activeElement.id).toBe('group-name')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await flushPromises()
    expect(w.find('.modal').classes()).not.toContain('is-active')
    expect(document.activeElement).toBe(btn.element)
    w.unmount()
  })

  it('making spaces too fast says to wait a minute', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    createGroup.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'rate_limited' }))
    const w = mountHome(); h.groupsCb([]); await flushPromises()
    await w.find('button.new-group').trigger('click')
    await w.find('input.group-name').setValue('Another')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.find('.create-error').text()).toContain('wait a minute')
  })

  it('creating a group opens its mix page', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    createGroup.mockResolvedValueOnce({ id: 'design-team', slug: 'design-team' })
    const w = mountHome(); h.groupsCb([]); await flushPromises()
    await w.find('button.new-group').trigger('click')
    await w.find('input.group-name').setValue('  Design Team ')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(createGroup).toHaveBeenCalledWith('Design Team', expect.objectContaining({ uid: 'u1' }))
    expect(h.push).toHaveBeenCalledWith('/g/design-team')
  })

  it('?new=1 (the Groups menu link) opens the New group dialog; signed out it starts sign-in', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    h.route.query = { new: '1' }
    const w = mountHome(); h.groupsCb([]); await flushPromises()
    expect(w.find('.modal').classes()).toContain('is-active')
    expect(h.replace).toHaveBeenCalledWith({ path: '/', query: {} })
    w.unmount()

    const auth = useAuthStore()
    auth.user = null
    auth.signIn = vi.fn()
    h.route.query = { new: '1' }
    const w2 = mountHome(); await flushPromises()
    expect(w2.find('.modal').classes()).not.toContain('is-active')
    expect(auth.signIn).toHaveBeenCalled()
  })
})
