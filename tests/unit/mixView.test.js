import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const h = vi.hoisted(() => ({ groupCb: null, queueCb: null, historyCb: null, offsetCb: null, unsubs: [] }))
const unsub = (name) => { const f = vi.fn(); f.label = name; h.unsubs.push(f); return f }
vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {}, rtdb: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(async () => ({ user: { uid: 'anon-1' } })),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
const routeState = vi.hoisted(() => ({ route: null, guards: [], push: vi.fn() }))
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  routeState.route = reactive({ params: { slug: 'eng' } })
  return {
    useRoute: () => routeState.route,
    useRouter: () => ({ push: routeState.push }),
    onBeforeRouteLeave: (g) => routeState.guards.push(g),
    onBeforeRouteUpdate: (g) => routeState.guards.push(g),
    RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  }
})
vi.mock('../../src/services/groups.js', () => ({
  watchGroupBySlug: vi.fn((slug, cb) => { h.groupCb = cb; return unsub('group') }),
  watchGroups: vi.fn((cb) => { h.groupsCb = cb; return () => {} }),
  isSiteOwner: vi.fn(async () => false), renameGroup: vi.fn(async () => {}), deleteGroup: vi.fn(async () => {}),
}))
vi.mock('../../src/services/queue.js', () => ({
  watchQueue: vi.fn((id, cb) => { h.queueCb = cb; return unsub('queue') }),
  watchHistory: vi.fn((id, cb) => { h.historyCb = cb; return unsub('history') }),
  moveSong: vi.fn(async () => {}),
  removeSong: vi.fn(async () => {}),
  addSong: vi.fn(),
}))
vi.mock('../../src/services/favorites.js', () => ({
  watchIsFavorite: vi.fn((u, v, cb) => { cb(false); return () => {} }), saveFavorite: vi.fn(), removeFavorite: vi.fn(),
}))
vi.mock('../../src/components/MixPlayer.vue', () => ({
  default: { name: 'MixPlayer', props: ['nowPlaying'], emits: ['ended', 'error'], template: '<div class="player-stub" />' },
}))
const drv = vi.hoisted(() => ({ args: null, onEnded: null, onError: null }))
vi.mock('../../src/composables/useMixDriver.js', () => ({
  useMixDriver: (args) => {
    drv.args = args
    drv.onEnded = vi.fn()
    drv.onError = vi.fn()
    return { driving: { value: false }, onEnded: (...a) => drv.onEnded(...a), onError: (...a) => drv.onError(...a) }
  },
}))
vi.mock('../../src/services/serverTime.js', () => ({
  watchServerOffset: vi.fn((cb) => { h.offsetCb = cb; cb(0); return () => {} }),
}))

import MixView from '../../src/views/MixView.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { deleteGroup } from '../../src/services/groups.js'
import { moveSong, removeSong, watchQueue } from '../../src/services/queue.js'

const group = {
  id: 'eng', name: 'Engineering', slug: 'eng', speaker: null,
  nowPlaying: { videoId: 'nnnnnnnnnnn', title: 'Now Song', thumbnail: 'https://t/n.jpg', durationSec: 200, addedByName: 'Zed', startedAt: Date.now() - 60_000 },
}
const q = (id, pos) => ({ id, videoId: id, title: `Song ${id}`, channelTitle: 'C', thumbnail: 'https://t/x.jpg', durationSec: 100, addedByName: 'Ann', addedByUid: 'u9', entryId: 'entry-aaaaaaaaaaaa', pos, addedAt: { seconds: 1, nanoseconds: 0 } })
const live = { uid: 's', deviceId: 'd', heartbeatAt: Date.now() - 5_000 }

let pinia
beforeEach(() => { pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks(); h.unsubs = []; routeState.guards = [] })
const mountMix = () => mount(MixView, { global: { plugins: [pinia], stubs: { TransitionGroup: { template: '<ul><slot /></ul>' } } } })

describe('MixView', () => {
  it('shows now playing with progress, the queue in order (no separate History page link)', async () => {
    const w = mountMix()
    h.groupCb({ ...group, speaker: { uid: 's', deviceId: 'd', heartbeatAt: Date.now() - 5_000 } }); await flushPromises()
    expect(watchQueue).toHaveBeenCalledWith('eng', expect.any(Function))
    h.queueCb([q('aaaaaaaaaaa', 2), q('bbbbbbbbbbb', 0)])
    await flushPromises()
    expect(w.text()).toContain('Now Song')
    expect(w.find('.np-time').text()).toBe('1:00 / 3:20')
    const rows = w.findAll('.song-row')
    expect(rows.map((r) => r.find('.song-title').text())).toEqual(['Song aaaaaaaaaaa', 'Song bbbbbbbbbbb'])
    expect(w.find('a.history-link').exists()).toBe(false)
  })

  it('signed out: a way to sign in to add, but no favorite, rearrange or remove buttons', async () => {
    window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) // a phone
    const w = mountMix()
    h.groupCb({ ...group, speaker: live }); h.queueCb([q('aaaaaaaaaaa', 1)]); await flushPromises()
    expect(w.find('button.add-open').exists()).toBe(false)
    expect(w.find('.add-panel').exists()).toBe(false)
    expect(w.find('.modal').exists()).toBe(false)
    expect(w.find('.favorite-button').exists()).toBe(false)
    expect(w.text()).not.toContain('Add a song')
    expect(w.text()).not.toContain('Sign in to') // not known yet whether they're signed in
    const auth = useAuthStore()
    auth.signIn = vi.fn(async () => {})
    auth.ready = true; await flushPromises()
    const btn = w.find('button.sign-in-add')
    expect(btn.text()).toBe('Sign in to add')
    expect(w.find('button.move-up').exists()).toBe(false)
    expect(w.find('button.remove-song').exists()).toBe(false)
    expect(w.text()).not.toContain('vote')
    // After signing in from here, the search opens ready to use.
    await btn.trigger('click')
    expect(auth.signIn).toHaveBeenCalledTimes(1)
    auth.user = { uid: 'u1', displayName: 'Ann' }; await flushPromises()
    expect(w.find('button.sign-in-add').exists()).toBe(false)
    expect(w.find('.queue-search input').exists()).toBe(true)
  })

  it('signed in: ↑ / ↓ move a song one place, ✕ removes it after confirming (space creator)', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountMix()
    h.groupCb({ ...group, createdBy: 'u1', speaker: live })
    h.queueCb([q('aaaaaaaaaaa', 100), q('bbbbbbbbbbb', 200), q('ccccccccccc', 300)]); await flushPromises()
    const rows = w.findAll('.song-row')
    expect(rows[0].find('button.move-up').attributes('disabled')).toBeDefined()
    expect(rows[2].find('button.move-down').attributes('disabled')).toBeDefined()
    await rows[2].find('button.move-up').trigger('click'); await flushPromises()
    expect(moveSong).toHaveBeenLastCalledWith('eng', 'ccccccccccc', 150)
    await rows[0].find('button.move-down').trigger('click'); await flushPromises()
    expect(moveSong).toHaveBeenLastCalledWith('eng', 'aaaaaaaaaaa', 250)
    // The first press asks in place; moving on takes it back; the second press removes.
    const remove = rows[1].find('button.remove-song')
    await remove.trigger('click')
    expect(remove.text()).toBe('Remove?')
    expect(remove.attributes('aria-label')).toContain('Song bbbbbbbbbbb')
    await remove.trigger('blur')
    expect(remove.text()).toBe('')
    await remove.trigger('click'); await flushPromises()
    expect(removeSong).not.toHaveBeenCalled()
    await remove.trigger('click'); await flushPromises()
    expect(removeSong).toHaveBeenCalledWith('eng', 'bbbbbbbbbbb')
  })

  it('others can move any song but remove only the songs they added', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountMix()
    h.groupCb({ ...group, createdBy: 'owner', nowPlaying: null, speaker: live })
    h.queueCb([q('aaaaaaaaaaa', 100), q('bbbbbbbbbbb', 200), { ...q('ccccccccccc', 300), addedByUid: 'u1' }]); await flushPromises()
    const rows = w.findAll('.song-row')
    expect(rows.map((r) => r.find('button.move-up').exists())).toEqual([true, true])
    expect(rows.map((r) => r.find('button.remove-song').exists())).toEqual([false, true])
    // The first song, waiting in Now playing, was added by someone else too.
    expect(w.find('.first-actions button.move-down').exists()).toBe(true)
    expect(w.find('.first-actions button.remove-song').exists()).toBe(false)
  })

  it('says how long the queue is and when each song plays; not while repeat is on', async () => {
    const w = mountMix()
    const now = { ...group, nowPlaying: { ...group.nowPlaying, startedAt: Date.now() - 80_000 }, speaker: live } // 2 min left
    h.groupCb(now); h.queueCb([q('aaaaaaaaaaa', 1), { ...q('bbbbbbbbbbb', 2), durationSec: 200 }]); await flushPromises()
    expect(w.find('.queue-total').text()).toBe('2 songs · 5 min')
    expect(w.findAll('.song-when').map((x) => x.text())).toEqual(['1:40 · plays in ~2 min', '3:20 · plays in ~4 min'])
    expect(document.title).toBe('▶ Now Song · Engineering · Music Space')
    h.groupCb({ ...now, repeat: 'one' }); await flushPromises()
    expect(w.findAll('.song-when').map((x) => x.text())).toEqual(['1:40', '3:20'])
  })

  it('the queue buttons do not wait for the server', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    moveSong.mockReturnValueOnce(new Promise(() => {})) // no answer yet
    const w = mountMix()
    h.groupCb({ ...group, speaker: live }); h.queueCb([q('aaaaaaaaaaa', 100), q('bbbbbbbbbbb', 200), q('ccccccccccc', 300)]); await flushPromises()
    await w.findAll('.song-row')[2].find('button.move-up').trigger('click')
    await w.findAll('.song-row')[1].find('button.move-up').trigger('click')
    expect(moveSong).toHaveBeenCalledTimes(2)
  })

  it('does not call the queue empty before it is known', async () => {
    const w = mountMix()
    h.groupCb({ ...group, speaker: live }); await flushPromises()
    expect(w.find('.up-next-list .skeleton-rows').exists()).toBe(true)
    expect(w.find('.queue-empty').exists()).toBe(false)
    h.queueCb([]); await flushPromises()
    expect(w.find('.up-next-list .skeleton-rows').exists()).toBe(false)
    expect(w.find('.queue-empty').exists()).toBe(true)
  })

  it('whoever made the space can delete it: home, with no "not found" on the way', async () => {
    useAuthStore().user = { uid: 'maker' }
    const w = mountMix()
    h.groupCb({ ...group, createdBy: 'maker' }); await flushPromises()
    await w.find('.room-settings-open').trigger('click'); await flushPromises()
    let done
    deleteGroup.mockImplementationOnce(() => new Promise((r) => (done = r)))
    const del = document.querySelector('.delete-room')
    del.click(); await flushPromises()
    expect(deleteGroup).not.toHaveBeenCalled() // asks first
    expect(document.querySelector('.delete-warning').textContent).toContain('Engineering')
    del.click(); await flushPromises()
    h.groupCb(null); await flushPromises()
    expect(w.find('.mix-missing').exists()).toBe(false)
    done(); await flushPromises()
    expect(routeState.push).toHaveBeenCalledWith('/')
    w.unmount()
  })

  it('a failed change shows an error instead of failing silently', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    moveSong.mockRejectedValueOnce(new Error('offline'))
    const w = mountMix()
    h.groupCb({ ...group, speaker: live }); h.queueCb([q('aaaaaaaaaaa', 100), q('bbbbbbbbbbb', 200)]); await flushPromises()
    await w.findAll('.song-row')[1].find('button.move-up').trigger('click'); await flushPromises()
    expect(w.find('.queue-error').text()).toContain("Couldn't change the queue")
  })

  it('nothing playing: the first queued song shows as Now playing right away; Up next lists the rest', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountMix()
    h.groupCb({ ...group, nowPlaying: null })
    h.queueCb([q('aaaaaaaaaaa', 100), q('bbbbbbbbbbb', 200)]); await flushPromises()
    expect(w.find('.np-title').text()).toBe('Song aaaaaaaaaaa')
    expect(w.find('.np-pending').text()).toContain('First in the queue')
    expect(w.find('.np-time').exists()).toBe(false)
    expect(w.findAll('.song-row').map((r) => r.find('.song-title').text())).toEqual(['Song bbbbbbbbbbb'])
    // The first song can still be moved down or removed from the Now playing box.
    await w.find('.first-actions button.move-down').trigger('click'); await flushPromises()
    expect(moveSong).toHaveBeenLastCalledWith('eng', 'aaaaaaaaaaa', 1200)
    // Once a song is really playing, the whole queue is Up next again.
    h.groupCb({ ...group, speaker: live }); await flushPromises()
    expect(w.find('.np-pending').exists()).toBe(false)
    expect(w.findAll('.song-row')).toHaveLength(2)
  })

  it('has no "Speaker offline" badge; a song counts as playing until it has had time to finish', async () => {
    const w = mountMix()
    h.groupCb(group); await flushPromises() // nobody keeping it going, 60 s into a 200 s song
    expect(w.text()).not.toContain('Speaker offline')
    expect(w.text()).toContain('Now Song')
    h.groupCb({ ...group, nowPlaying: { ...group.nowPlaying, startedAt: Date.now() - 600_000 } }); await flushPromises()
    expect(w.text()).not.toContain('Now Song')
  })

  it('unknown slug shows "Music space not found"; unmount unsubscribes', async () => {
    const w = mountMix()
    h.groupCb(null); await flushPromises()
    expect(w.text()).toContain('Music space not found')
    h.groupCb(group); await flushPromises()
    w.unmount()
    expect(h.unsubs.every((f) => f.mock.calls.length === 1)).toBe(true)
  })

  it("shows the room's music video on the page: the player gets what is playing; no separate player screen", async () => {
    const w = mountMix()
    h.groupCb({ ...group, speaker: live }); await flushPromises()
    const player = w.findComponent({ name: 'MixPlayer' })
    expect(player.exists()).toBe(true)
    expect(player.props('nowPlaying')).toMatchObject({ videoId: 'nnnnnnnnnnn' })
    expect(w.find('.play-here').exists()).toBe(false)
    expect(w.find('.listen-here').exists()).toBe(false)
    expect(w.text()).not.toContain('monitor')
    // No leave guards: leaving the page just stops the music on this device.
    expect(routeState.guards).toHaveLength(0)
  })

  it("the page keeps the room's queue moving: the player's ended and errors go to the queue mover", async () => {
    const w = mountMix()
    h.groupCb({ ...group, speaker: live }); await flushPromises()
    expect(drv.args.group.value.id).toBe('eng')
    expect(drv.args.serverNow()).toBeGreaterThan(0)
    const player = w.findComponent({ name: 'MixPlayer' })
    player.vm.$emit('ended', 'nnnnnnnnnnn')
    expect(drv.onEnded).toHaveBeenCalledWith('nnnnnnnnnnn')
    player.vm.$emit('error', { videoId: 'nnnnnnnnnnn', code: 150 })
    expect(drv.onError).toHaveBeenCalledWith('nnnnnnnnnnn', 150)
  })
})

describe('MixView layout', () => {
  const setWide = (matches) => { window.matchMedia = vi.fn(() => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() })) }
  const played = { id: 'h1', videoId: 'hhhhhhhhhhh', title: 'Played Song', thumbnail: 'https://t/h.jpg', addedByName: 'Bo', playedAt: Date.now() }

  it('the clock icon switches the list under the video between Up next and History; the player stays', async () => {
    setWide(true)
    const w = mountMix()
    h.groupCb(group); h.queueCb([q('aaaaaaaaaaa', 0)]); await flushPromises()
    expect(w.find('.list-title').text()).toBe('Up next')
    expect(w.find('.up-next-list').exists()).toBe(true)
    expect(w.find('.play-history').exists()).toBe(false)
    const btn = w.find('button.history-toggle')
    expect(btn.attributes('aria-pressed')).toBe('false')
    expect(btn.find('i').classes()).toContain('bi-clock-history')
    await btn.trigger('click'); await flushPromises()
    h.historyCb([played]); await flushPromises()
    expect(w.find('.list-title').text()).toBe('History')
    expect(w.find('.up-next-list').exists()).toBe(false)
    expect(w.find('.play-history .history-row').text()).toContain('Played Song')
    expect(w.find('button.history-toggle').attributes('aria-pressed')).toBe('true')
    expect(w.find('.player-stub').exists()).toBe(true)
    await w.find('button.history-toggle').trigger('click')
    expect(w.find('.up-next-list').exists()).toBe(true)
  })

  it('wide screens, signed in: song search in its own column on the right (no dropdown, no pop-up)', async () => {
    setWide(true)
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountMix()
    h.groupCb(group); await flushPromises()
    const cols = w.findAll('.mix-columns > .column')
    expect(cols).toHaveLength(2)
    expect(cols[1].classes()).toContain('search-side')
    expect(cols[1].find('input.add-input').exists()).toBe(true)
    expect(w.find('.search-dropdown').exists()).toBe(false)
    expect(w.find('.modal').exists()).toBe(false)
    expect(w.find('.search-toggle').exists()).toBe(false)
  })

  it('phones: "Add a song" shows the search in place of Up next and History', async () => {
    setWide(false)
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountMix()
    h.groupCb(group); h.queueCb([q('aaaaaaaaaaa', 0)]); await flushPromises()
    expect(w.find('.queue-search').exists()).toBe(false)
    expect(w.find('.search-toggle').text()).toBe('Add a song')
    // From History: search replaces it, and the clock icon goes dark.
    await w.find('.history-toggle').trigger('click'); await flushPromises()
    expect(w.find('.play-history').exists()).toBe(true)
    await w.find('.search-toggle').trigger('click'); await flushPromises()
    expect(w.find('.list-title').text()).toBe('Add a song')
    expect(w.find('.queue-search input').exists()).toBe(true)
    expect(w.find('.up-next-list').exists()).toBe(false)
    expect(w.find('.play-history').exists()).toBe(false)
    expect(w.find('.search-toggle').attributes('aria-expanded')).toBe('true')
    expect(w.find('.history-toggle').attributes('aria-pressed')).toBe('false')
    // The clock icon switches from search to History.
    await w.find('.history-toggle').trigger('click'); await flushPromises()
    expect(w.find('.list-title').text()).toBe('History')
    expect(w.find('.queue-search').exists()).toBe(false)
    expect(w.find('.search-toggle').attributes('aria-expanded')).toBe('false')
    // Search again, then the search icon again: back to Up next.
    await w.find('.search-toggle').trigger('click'); await flushPromises()
    await w.find('.search-toggle').trigger('click'); await flushPromises()
    expect(w.find('.list-title').text()).toBe('Up next')
    expect(w.find('.up-next-list').exists()).toBe(true)
  })

  it('phones: changing room hides the search', async () => {
    setWide(false)
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mountMix()
    h.groupCb(group); h.queueCb([q('aaaaaaaaaaa', 0)]); await flushPromises()
    await w.find('.search-toggle').trigger('click'); await flushPromises()
    expect(w.find('.queue-search input').exists()).toBe(true)
    routeState.route.params.slug = 'design'
    await flushPromises()
    h.groupCb({ ...group, id: 'design', slug: 'design' }); await flushPromises()
    expect(w.find('.queue-search').exists()).toBe(false)
    routeState.route.params.slug = 'eng'
  })

  it('wide screens, signed out: "Sign in to add" in the column, no search; the history toggle still works', async () => {
    setWide(true)
    const w = mountMix()
    h.groupCb(group); await flushPromises()
    expect(w.find('.search-side').exists()).toBe(false)
    useAuthStore().ready = true; await flushPromises()
    expect(w.find('.search-side .sign-in-prompt').text()).toBe('Sign in to add')
    expect(w.find('.search-side input').exists()).toBe(false)
    expect(w.find('.sign-in-add').exists()).toBe(false)
    expect(w.find('.search-toggle').exists()).toBe(false)
    expect(w.find('.history-toggle').exists()).toBe(true)
  })
})
