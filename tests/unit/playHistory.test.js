import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const h = vi.hoisted(() => ({ groupCb: null, historyCb: null, queueCb: null, unsubs: [] }))
const unsub = () => { const f = vi.fn(); h.unsubs.push(f); return f }
vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {}, rtdb: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/queue.js', () => ({
  watchHistory: vi.fn((id, cb) => { h.historyCb = cb; return unsub() }),
}))
vi.mock('../../src/services/favorites.js', () => ({
  watchIsFavorite: vi.fn((u, v, cb) => { cb(false); return () => {} }), saveFavorite: vi.fn(), removeFavorite: vi.fn(),
  addFavoriteToGroup: vi.fn(async () => {}),
}))

import PlayHistory from '../../src/components/PlayHistory.vue'
import { watchHistory } from '../../src/services/queue.js'
import { addFavoriteToGroup } from '../../src/services/favorites.js'
import { useAuthStore } from '../../src/stores/auth.js'
import { REJECT_COPY } from '../../src/lib/youtube.js'

const group = { id: 'eng', name: 'Engineering', slug: 'eng', speaker: null, nowPlaying: null }
const entry = (id, title, extra = {}) => ({
  id, videoId: 'ccccccccccc', title, thumbnail: 'https://i.ytimg.com/vi/c/mq.jpg', addedByName: 'Bo',
  finalScore: 1, skipped: false, playedAt: new Date(2026, 11, 16, 14, 5).getTime(), ...extra,
})

let pinia
beforeEach(() => { pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks(); h.unsubs = [] })
const mountHistory = (g = group, queued = []) => mount(PlayHistory, { props: { group: g, queuedIds: new Set(queued) }, global: { plugins: [pinia] } })

describe('PlayHistory', () => {
  it('lists played songs newest first with time, who added it and skipped', async () => {
    const w = mountHistory()
    expect(watchHistory).toHaveBeenCalledWith('eng', expect.any(Function))
    h.historyCb([entry('h2', 'Second Song', { skipped: true }), entry('h1', 'First Song', { playedAt: null })])
    await flushPromises()
    const rows = w.findAll('.history-row')
    expect(rows.map((r) => r.find('.history-title').text())).toEqual(['Second Song', 'First Song'])
    expect(rows[0].text()).toContain('added by Bo')
    expect(rows[0].text()).toContain('skipped')
    expect(rows[0].find('.played-at').text()).toMatch(/2:05/)
    expect(rows[1].find('.played-at').text()).toBe('just now')
  })

  it('shows an empty message; switching room re-subscribes; unmount unsubscribes', async () => {
    const w = mountHistory()
    h.historyCb([]); await flushPromises()
    expect(w.find('.history-empty').exists()).toBe(true)
    await w.setProps({ group: { ...group, id: 'sales' } }); await flushPromises()
    expect(watchHistory).toHaveBeenLastCalledWith('sales', expect.any(Function))
    w.unmount()
    expect(h.unsubs.every((f) => f.mock.calls.length === 1)).toBe(true)
  })

  it('signed out: no Queue again or favorite button', async () => {
    const w = mountHistory()
    h.historyCb([entry('h1', 'Old Song')]); await flushPromises()
    expect(w.find('button.queue-again').exists()).toBe(false)
    expect(w.find('.history-row .sign-in-prompt').exists()).toBe(false)
    expect(w.find('.history-row .favorite-button').exists()).toBe(false)
  })

  it('signed in: Queue again adds the played song back to this mix', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountHistory()
    h.historyCb([entry('h1', 'Old Song')]); await flushPromises()
    await w.find('button.queue-again').trigger('click'); await flushPromises()
    expect(addFavoriteToGroup).toHaveBeenCalledWith(group, expect.objectContaining({ videoId: 'ccccccccccc', title: 'Old Song' }), expect.objectContaining({ uid: 'u1' }))
    expect(w.find('.queue-again-ok').text()).toBe('Added to the end of the queue.')
  })

  it('a song already queued or playing shows that instead of the button', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountHistory({ ...group, nowPlaying: { videoId: 'ppppppppppp' } }, ['ccccccccccc'])
    h.historyCb([entry('h1', 'Queued'), entry('h2', 'Playing', { videoId: 'ppppppppppp' }), entry('h3', 'Free', { videoId: 'fffffffffff' })])
    await flushPromises()
    const rows = w.findAll('.history-row')
    expect(rows[0].find('.in-state').text()).toBe('In the queue')
    expect(rows[1].find('.in-state').text()).toBe('Playing now')
    // Plain text with the sound bars, not a tag.
    expect(rows[1].find('.state-text .playing-bars').exists()).toBe(true)
    expect(rows[1].find('.tag').exists()).toBe(false)
    // Queue again is an icon button.
    const btn = rows[2].find('button.queue-again')
    expect(btn.attributes('aria-label')).toBe('Queue again')
    expect(btn.text()).toBe('')
    expect(btn.find('i.bi-arrow-counterclockwise').exists()).toBe(true)
  })

  it('a refused add shows why (e.g. no longer embeddable)', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    addFavoriteToGroup.mockRejectedValueOnce(Object.assign(new Error(REJECT_COPY.not_embeddable), { code: 'not_embeddable' }))
    const w = mountHistory()
    h.historyCb([entry('h1', 'Old Song')]); await flushPromises()
    await w.find('button.queue-again').trigger('click'); await flushPromises()
    expect(w.find('.queue-again-error').text()).toBe(REJECT_COPY.not_embeddable)
  })
})
