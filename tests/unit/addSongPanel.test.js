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
vi.mock('../../src/lib/youtube.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getVideos: vi.fn(),
  searchVideos: vi.fn(),
  withLength: vi.fn(async (v) => v),
}))

import AddSongPanel from '../../src/components/AddSongPanel.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { addSong } from '../../src/services/queue.js'
import { getVideos, searchVideos, withLength, QuotaError, QUOTA_COPY, REJECT_COPY } from '../../src/lib/youtube.js'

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
const searchBtn = (w) => w.find('button.search-button')

describe('AddSongPanel', () => {
  it('an X in the box clears the text (only shown when there is text); Esc does too', async () => {
    searchVideos.mockResolvedValue([vid(A)])
    const w = mountPanel()
    expect(w.find('.clear-search').exists()).toBe(false)
    await input(w).setValue('lofi beats')
    await w.find('form').trigger('submit'); await flushPromises()
    const x = w.find('.clear-search')
    expect(x.attributes('aria-label')).toBe('Clear search')
    await x.trigger('click')
    expect(input(w).element.value).toBe('')
    expect(w.find('.clear-search').exists()).toBe(false)
    expect(w.findAll('.result-row')).toHaveLength(1) // results stay
    await input(w).setValue('more')
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(input(w).element.value).toBe('')
  })

  it('a pasted link looks the video up with getVideos (no search) and offers Add', async () => {
    getVideos.mockResolvedValue([vid(A)])
    const w = mountPanel()
    await input(w).setValue(`https://www.youtube.com/watch?v=${A}&t=30s`)
    await flushPromises()
    expect(getVideos).toHaveBeenCalledWith([A])
    expect(searchVideos).not.toHaveBeenCalled()
    expect(w.text()).toContain(`Title ${A}`)
    expect(w.find('button.add-button').exists()).toBe(true)
  })

  it('plain text only searches when Search is pressed', async () => {
    searchVideos.mockResolvedValue([vid(A), vid(B)])
    const w = mountPanel()
    await input(w).setValue('lofi beats')
    await flushPromises()
    expect(searchVideos).not.toHaveBeenCalled()
    expect(getVideos).not.toHaveBeenCalled()
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(searchVideos).toHaveBeenCalledTimes(1)
    expect(searchVideos).toHaveBeenCalledWith('lofi beats')
    expect(w.findAll('.result-row')).toHaveLength(2)
    expect(searchBtn(w).attributes('aria-label')).toBe('Search')
    expect(searchBtn(w).find('i.bi-search').exists()).toBe(true)
  })

  it('a song without a length yet: finds it on adding, and says so when it is too long', async () => {
    searchVideos.mockResolvedValue([vid(A, { durationSec: null }), vid(B, { durationSec: null })])
    withLength.mockImplementation(async (v) => ({ ...v, durationSec: v.videoId === A ? 200 : 4000 }))
    const w = mountPanel()
    await input(w).setValue('kanye')
    await w.find('form').trigger('submit'); await flushPromises()
    expect(w.text()).not.toContain('0:00')
    const [a, b] = w.findAll('button.add-button')
    await a.trigger('click'); await flushPromises()
    expect(addSong).toHaveBeenCalledWith('g1', expect.objectContaining({ videoId: A, durationSec: 200 }), expect.anything())
    await b.trigger('click'); await flushPromises()
    expect(addSong).toHaveBeenCalledTimes(1)
    expect(w.find('.reject-reason').text()).toBe(REJECT_COPY.too_long)
  })

  it('QuotaError shows the quota copy and pasting a link still works', async () => {
    searchVideos.mockRejectedValue(new QuotaError())
    getVideos.mockResolvedValue([vid(A)])
    const w = mountPanel()
    await input(w).setValue('lofi')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain(QUOTA_COPY)
    await input(w).setValue(`youtu.be/${A}`)
    await flushPromises()
    expect(getVideos).toHaveBeenCalledWith([A])
    expect(w.find('button.add-button').exists()).toBe(true)
  })

  it('a rejected video shows the REJECT_COPY reason instead of Add', async () => {
    searchVideos.mockResolvedValue([vid(A, { durationSec: 1200 }), vid(B)])
    const w = mountPanel({ queuedIds: [B] })
    await input(w).setValue('x')
    await w.find('form').trigger('submit')
    await flushPromises()
    const rows = w.findAll('.result-row')
    expect(rows[0].text()).toContain(REJECT_COPY.too_long)
    expect(rows[0].find('button.add-button').exists()).toBe(false)
    expect(rows[1].text()).toContain(REJECT_COPY.already_queued)
    expect(rows[1].find('.reject-reason').classes()).not.toContain('has-text-danger') // done, not an error
    expect(rows[1].find('button.add-button').exists()).toBe(false)
  })

  it('the song now playing is rejected too', async () => {
    getVideos.mockResolvedValue([vid(A)])
    const w = mountPanel({ nowPlayingId: A })
    await input(w).setValue(A)
    await flushPromises()
    expect(w.text()).toContain(REJECT_COPY.now_playing)
  })

  it('Add calls addSong with the group, video and user, then confirms', async () => {
    getVideos.mockResolvedValue([vid(A)])
    addSong.mockResolvedValue()
    const w = mountPanel()
    await input(w).setValue(A)
    await flushPromises()
    await w.find('button.add-button').trigger('click')
    await flushPromises()
    expect(addSong).toHaveBeenCalledWith('g1', vid(A), useAuthStore().user)
    expect(w.text()).toContain('Added')
  })

  it('an add error shows its message (rate limit / already queued)', async () => {
    getVideos.mockResolvedValue([vid(A)])
    addSong.mockRejectedValue(Object.assign(new Error('You just added a song — try again in a few seconds.'), { code: 'rate_limited' }))
    const w = mountPanel()
    await input(w).setValue(A)
    await flushPromises()
    await w.find('button.add-button').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('You just added a song — try again in a few seconds.')
  })

  it('a link to a missing video says so (and never searches)', async () => {
    getVideos.mockResolvedValue([])
    const w = mountPanel()
    await input(w).setValue(`https://youtu.be/${A}`)
    await flushPromises()
    expect(w.text()).toContain("We couldn't find that video.")
    await w.find('form').trigger('submit'); await flushPromises()
    expect(searchVideos).not.toHaveBeenCalled()
  })

  it('an 11-character word that is not a video is searched when Search is pressed', async () => {
    getVideos.mockResolvedValue([])
    searchVideos.mockResolvedValue([vid(B)])
    const w = mountPanel()
    await input(w).setValue('nightcore12')
    await flushPromises()
    expect(getVideos).toHaveBeenCalledWith(['nightcore12'])
    expect(searchVideos).not.toHaveBeenCalled() // typing never spends search quota
    expect(w.find('.add-error').exists()).toBe(false)
    await w.find('form').trigger('submit'); await flushPromises()
    expect(searchVideos).toHaveBeenCalledWith('nightcore12')
    expect(w.text()).toContain(`Title ${B}`)
  })

  it('a bare id that is a real video is not searched', async () => {
    getVideos.mockResolvedValue([vid(A)])
    const w = mountPanel()
    await input(w).setValue(A)
    await flushPromises()
    await w.find('form').trigger('submit'); await flushPromises()
    expect(searchVideos).not.toHaveBeenCalled()
    expect(w.find('button.add-button').exists()).toBe(true)
  })

  it('signed out shows "Sign in to add" instead of the panel', () => {
    useAuthStore().user = null
    const w = mountPanel()
    expect(w.find('input.add-input').exists()).toBe(false)
    expect(w.text()).toContain('Sign in to add')
  })
})

