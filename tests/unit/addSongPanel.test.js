import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(async () => ({ user: { uid: 'anon-1' } })),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/queue.js', () => ({ addSong: vi.fn() }))
vi.mock('../../src/lib/youtubePlayer.js', () => ({ findVideo: vi.fn() }))

vi.mock('../../src/lib/youtubeSearch.js', async (real) => ({ ...(await real()), canSearch: vi.fn(() => true), searchVideos: vi.fn() }))

import AddSongPanel from '../../src/components/AddSongPanel.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { addSong } from '../../src/services/queue.js'
import { REJECT_COPY } from '../../src/lib/youtube.js'
import { findVideo } from '../../src/lib/youtubePlayer.js'
import { canSearch, searchVideos, SearchError } from '../../src/lib/youtubeSearch.js'

const vid = (id, extra = {}) => ({
  videoId: id, title: `Title ${id}`, channelTitle: 'Chan', thumbnail: `https://i.ytimg.com/vi/${id}/mq.jpg`,
  durationSec: 200, embeddable: true, isLive: false, ...extra,
})
const A = 'aaaaaaaaaaa'
const B = 'bbbbbbbbbbb'

let pinia
beforeEach(() => {
  pinia = createPinia(); setActivePinia(pinia)
  vi.clearAllMocks()
  useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
})

function mountPanel(props = {}) {
  return mount(AddSongPanel, {
    props: { groupId: 'g1', queuedIds: [], nowPlayingId: null, ...props },
    global: { plugins: [pinia], stubs: { FavoriteButton: true } },
  })
}
const input = (w) => w.find('input.add-input')
const link = (id) => `https://youtu.be/${id}`
const paste = async (w, s) => { await input(w).setValue(s); await flushPromises() }
const enter = async (w) => { await w.find('form').trigger('submit'); await flushPromises() }

describe('AddSongPanel', () => {
  it('a pasted link shows its song; + queues it and empties the box for the next one', async () => {
    findVideo.mockResolvedValue(vid(A)); addSong.mockResolvedValue()
    const w = mountPanel()
    await paste(w, `https://www.youtube.com/watch?v=${A}&t=30s`)
    expect(findVideo).toHaveBeenCalledWith(A)
    expect(w.text()).toContain(`Title ${A}`); expect(w.text()).toContain('Chan · 3:20')
    await w.find('button.add-button').trigger('click'); await flushPromises()
    expect(addSong).toHaveBeenCalledWith('g1', vid(A), useAuthStore().user)
    expect(w.text()).toContain('Added')
    expect(w.find('.result-row').exists()).toBe(false)
    expect(input(w).element.value).toBe('')
  })

  it('Enter queues the song too, once', async () => {
    findVideo.mockResolvedValue(vid(A)); addSong.mockResolvedValue()
    const w = mountPanel()
    await paste(w, link(A)); await enter(w); await enter(w)
    expect(addSong).toHaveBeenCalledTimes(1)
    expect(findVideo).toHaveBeenCalledTimes(1)
  })

  it('words are searched on Enter only; several found songs can be added', async () => {
    searchVideos.mockResolvedValue([vid(A), vid(B, { durationSec: null })]); addSong.mockResolvedValue()
    findVideo.mockResolvedValue(vid(B, { durationSec: 90 }))
    const w = mountPanel()
    expect(w.find('.link-hint').exists()).toBe(false)
    await paste(w, 'kanye west')
    expect(searchVideos).not.toHaveBeenCalled()
    expect(w.find('.search-button').attributes('aria-label')).toBe('Search')
    await enter(w)
    expect(searchVideos).toHaveBeenCalledWith('kanye west')
    const plus = w.findAll('button.add-button')
    expect(plus).toHaveLength(2)
    await plus[1].trigger('click'); await flushPromises()
    expect(addSong).toHaveBeenLastCalledWith('g1', expect.objectContaining({ videoId: B, durationSec: 90 }), expect.anything())
    expect(w.findAll('.result-row')).toHaveLength(2)
    expect(input(w).element.value).toBe('kanye west')
    await plus[0].trigger('click'); await flushPromises()
    expect(addSong).toHaveBeenCalledTimes(2)
  })

  it('a found song that turns out too long says so instead of being added', async () => {
    searchVideos.mockResolvedValue([vid(B, { durationSec: null })])
    findVideo.mockResolvedValue(vid(B, { durationSec: 1200 }))
    const w = mountPanel()
    await paste(w, 'long mix'); await enter(w)
    await w.find('button.add-button').trigger('click'); await flushPromises()
    expect(addSong).not.toHaveBeenCalled()
    expect(w.find('.reject-reason').text()).toBe(REJECT_COPY.too_long)
  })

  it.each([['quota', 'used up its free allowance'], ['refused', "isn't working"], ['unreachable', "Couldn't reach YouTube"]])(
    'search %s: says so, offers YouTube itself, and a link still works', async (reason, copy) => {
      vi.spyOn(console, 'error').mockImplementationOnce(() => {})
      searchVideos.mockRejectedValueOnce(new SearchError(reason, 'x')); findVideo.mockResolvedValue(vid(A))
      const w = mountPanel()
      await paste(w, 'a & b'); await enter(w)
      expect(w.find('.add-error').text()).toContain(copy)
      expect(w.find('.search-on-youtube').attributes('href')).toBe('https://www.youtube.com/results?search_query=a%20%26%20b')
      await paste(w, link(A))
      expect(w.find('.add-error').exists()).toBe(false)
      expect(w.find('button.add-button').exists()).toBe(true)
    })

  it('nothing found says so; other links are not searched', async () => {
    searchVideos.mockResolvedValue([])
    const w = mountPanel()
    await paste(w, 'zzz'); await enter(w)
    expect(w.text()).toContain('No songs found.')
    await paste(w, 'https://example.com/song'); await enter(w)
    expect(w.text()).toContain("isn't a link to a YouTube video")
    expect(searchVideos).toHaveBeenCalledTimes(1)
  })

  it('without a key words are not searched: Enter explains that it takes a link', async () => {
    canSearch.mockReturnValueOnce(false)
    const w = mountPanel()
    expect(w.find('.link-hint a').attributes('href')).toBe('https://www.youtube.com/')
    await paste(w, 'nightcore12')
    expect(w.find('.add-error').exists()).toBe(false) // quiet while typing
    await enter(w)
    expect(w.find('.add-error').text()).toContain("isn't a link to a YouTube video")
    expect(findVideo).not.toHaveBeenCalled()
    expect(searchVideos).not.toHaveBeenCalled()
  })

  it('X and Esc empty the box', async () => {
    const w = mountPanel()
    expect(w.find('.clear-search').exists()).toBe(false)
    await paste(w, 'abc')
    await w.find('.clear-search').trigger('click')
    expect(input(w).element.value).toBe('')
    await paste(w, 'abc')
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(input(w).element.value).toBe('')
  })

  it.each([
    ['too_long', { durationSec: 1200 }, {}],
    ['live', { isLive: true }, {}],
    ['already_queued', {}, { queuedIds: [A] }],
    ['now_playing', {}, { nowPlayingId: A }],
  ])('%s: says why instead of offering +, and Enter does nothing', async (reason, extra, props) => {
    findVideo.mockResolvedValue(vid(A, extra))
    const w = mountPanel(props)
    await paste(w, link(A)); await enter(w)
    expect(w.find('.reject-reason').text()).toBe(REJECT_COPY[reason])
    expect(w.find('.reject-reason').classes('has-text-danger')).toBe(!['already_queued', 'now_playing'].includes(reason))
    expect(w.find('button.add-button').exists()).toBe(false)
    expect(addSong).not.toHaveBeenCalled()
  })

  it('a video that cannot be played here says so', async () => {
    findVideo.mockResolvedValue(null)
    const w = mountPanel()
    await paste(w, link(A))
    expect(w.text()).toContain("can't be played here")
  })

  it('when YouTube does not answer, Enter tries again', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    findVideo.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(vid(A))
    const w = mountPanel()
    await paste(w, link(A))
    expect(w.text()).toContain("Couldn't reach YouTube")
    await enter(w)
    expect(w.find('button.add-button').exists()).toBe(true)
  })

  it('a slow answer for an earlier link is dropped', async () => {
    let first
    findVideo.mockImplementation((id) => (id === A ? new Promise((r) => (first = r)) : Promise.resolve(vid(B))))
    const w = mountPanel()
    await paste(w, link(A)); await paste(w, link(B))
    first(vid(A)); await flushPromises()
    expect(w.findAll('.result-row')).toHaveLength(1)
    expect(w.text()).toContain(`Title ${B}`)
  })

  it('an add error shows its message and keeps the link', async () => {
    findVideo.mockResolvedValue(vid(A))
    addSong.mockRejectedValue(Object.assign(new Error('x'), { code: 'rate_limited' }))
    const w = mountPanel()
    await paste(w, link(A)); await enter(w)
    expect(w.text()).toContain('You just added a song — try again in a few seconds.')
    expect(input(w).element.value).toBe(link(A))
  })

  it('signed out shows "Sign in to add" instead of the panel', () => {
    useAuthStore().user = null
    const w = mountPanel()
    expect(w.find('input.add-input').exists()).toBe(false)
    expect(w.text()).toContain('Sign in to add')
  })
})

