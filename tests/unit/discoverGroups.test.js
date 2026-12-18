import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const h = vi.hoisted(() => ({ groupsCb: null, historyCbs: {}, queueCbs: {} }))
vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('vue-router', () => ({ RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } }))
vi.mock('../../src/services/groups.js', () => ({ watchGroups: vi.fn((cb) => { h.groupsCb = cb; return () => {} }) }))
vi.mock('../../src/services/queue.js', () => ({
  watchHistory: vi.fn((id, cb) => { h.historyCbs[id] = cb; return () => {} }),
  watchQueue: vi.fn((id, cb) => { h.queueCbs[id] = cb; return () => {} }),
}))
vi.mock('../../src/services/favorites.js', () => ({
  watchPublicProfiles: vi.fn(() => () => {}), countFavorites: vi.fn(async () => 0),
  watchIsFavorite: vi.fn((u, v, cb) => { cb(false); return () => {} }), saveFavorite: vi.fn(), removeFavorite: vi.fn(),
  addFavoriteToGroup: vi.fn(async () => {}),
}))

import DiscoverView from '../../src/views/DiscoverView.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { addFavoriteToGroup } from '../../src/services/favorites.js'

const live = { uid: 's', deviceId: 'd', heartbeatAt: Date.now() - 5_000 }
const eng = { id: 'eng', slug: 'eng', name: 'Engineering', speaker: live, nowPlaying: { videoId: 'nnnnnnnnnnn', title: 'Now Song', durationSec: 200, startedAt: Date.now() - 10_000 } }
const sales = { id: 'sales', slug: 'sales', name: 'Sales', speaker: null, nowPlaying: null }
const played = (i, videoId = `v${String(i).padStart(10, '0')}`) => ({
  id: `h${i}`, videoId, title: `Played ${i}`, thumbnail: 'https://i.ytimg.com/x.jpg', addedByName: 'Bo', playedAt: Date.now() - i * 60_000,
})

let pinia
beforeEach(() => { pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks(); h.historyCbs = {}; h.queueCbs = {} })
// The YouTube charts have their own tests (musicCharts.test.js).
const mountIt = () => mount(DiscoverView, { global: { plugins: [pinia], stubs: { MusicCharts: true } } })

describe('Discover: what each group played', () => {
  it('one card per group: now playing, the last 5 played, and See all', async () => {
    const w = mountIt()
    h.groupsCb([eng, sales]); await flushPromises()
    h.historyCbs.eng(Array.from({ length: 7 }, (_, i) => played(i + 1)))
    h.historyCbs.sales([])
    h.queueCbs.eng([]); h.queueCbs.sales([])
    await flushPromises()
    const cards = w.findAll('.group-history-card')
    expect(cards).toHaveLength(2)
    expect(cards[0].find('.group-link').attributes('href')).toBe('/g/eng')
    expect(cards[0].find('.card-now-playing').text()).toContain('Now Song')
    expect(cards[0].findAll('.card-history-row')).toHaveLength(5)
    expect(cards[0].find('.see-all').attributes('href')).toBe('/g/eng')
    expect(cards[0].find('.see-all').text()).toContain('See all 7')
    expect(cards[1].find('.card-empty').text()).toContain('Nothing played')
    expect(cards[1].find('.card-now-playing').exists()).toBe(false)
    // Signed out: prompts instead of Queue again.
    expect(cards[0].find('button.queue-again').exists()).toBe(false)
    expect(cards[0].find('.sign-in-prompt').exists()).toBe(false)
    expect(cards[0].find('.favorite-button').exists()).toBe(false)
  })

  it('signed in: Queue again adds to that group; queued songs say so', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountIt()
    h.groupsCb([sales]); await flushPromises()
    h.historyCbs.sales([played(1, 'qqqqqqqqqqq'), played(2)])
    h.queueCbs.sales([{ id: 'qqqqqqqqqqq', videoId: 'qqqqqqqqqqq' }])
    await flushPromises()
    const rows = w.findAll('.card-history-row')
    expect(rows[0].find('.in-state').text()).toBe('In the queue')
    await rows[1].find('button.queue-again').trigger('click'); await flushPromises()
    expect(addFavoriteToGroup).toHaveBeenCalledWith(sales, expect.objectContaining({ title: 'Played 2' }), expect.objectContaining({ uid: 'u1' }))
    expect(rows[1].find('.queue-again-ok').exists()).toBe(true)
  })
})
