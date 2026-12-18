import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'

vi.mock('../../src/services/serverTime.js', () => ({ watchServerOffset: vi.fn((cb) => { cb(0); return () => {} }) }))
vi.mock('../../src/services/groups.js', () => ({ watchQueueCount: vi.fn((id, cb) => { cb(0); return () => {} }) }))
vi.mock('../../src/services/favorites.js', () => ({
  watchIsFavorite: vi.fn((u, v, cb) => { cb(false); return () => {} }), saveFavorite: vi.fn(), removeFavorite: vi.fn(),
}))
vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {}, rtdb: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(), signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))

import { createPinia } from 'pinia'
import PlayingBars from '../../src/components/PlayingBars.vue'
import GroupCard from '../../src/components/GroupCard.vue'
import NowPlaying from '../../src/components/NowPlaying.vue'

const song = { videoId: 'vvvvvvvvvvv', title: 'S', thumbnail: '', durationSec: 200, addedByName: 'A', startedAt: Date.now() - 30_000 }
const RouterLink = { props: ['to'], template: '<a><slot /></a>' }

describe('PlayingBars', () => {
  it('is a labelled image of four bars', () => {
    const w = mount(PlayingBars)
    expect(w.attributes('role')).toBe('img')
    expect(w.attributes('aria-label')).toBe('Playing now')
    expect(w.findAll('.playing-bars > span')).toHaveLength(4)
  })

  it('group card: bars only while the group is playing', () => {
    const live = { heartbeatAt: Date.now() - 5_000 }
    const on = mount(GroupCard, { props: { group: { id: 'a', slug: 'a', name: 'A', speaker: live, nowPlaying: song } }, global: { stubs: { RouterLink } } })
    expect(on.findComponent(PlayingBars).exists()).toBe(true)
    const off = mount(GroupCard, { props: { group: { id: 'b', slug: 'b', name: 'B', speaker: null, nowPlaying: null } }, global: { stubs: { RouterLink } } })
    expect(off.findComponent(PlayingBars).exists()).toBe(false)
  })

  it('Now playing: bars while a song plays, none while the first song is still waiting to start', () => {
    const opts = { global: { plugins: [createPinia()] } }
    const on = mount(NowPlaying, { ...opts, props: { nowPlaying: song, groupId: 'g' } })
    expect(on.find('.np-heading').findComponent(PlayingBars).exists()).toBe(true)
    // A copy button right next to the title.
    expect(on.find('.np-title .copy-title').attributes('aria-label')).toBe('Copy title')
    const waiting = mount(NowPlaying, { ...opts, props: { nowPlaying: song, pending: true, groupId: 'g' } })
    expect(waiting.findComponent(PlayingBars).exists()).toBe(false)
    const none = mount(NowPlaying, { ...opts, props: { nowPlaying: null, groupId: 'g' } })
    expect(none.findComponent(PlayingBars).exists()).toBe(false)
  })
})
