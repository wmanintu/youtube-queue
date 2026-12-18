import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {}, rtdb: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(), signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/groups.js', () => ({ watchGroups: vi.fn((cb) => { cb([{ id: 'eng', name: 'Engineering' }]); return () => {} }) }))
vi.mock('../../src/services/favorites.js', () => ({ addFavoriteToGroup: vi.fn(async () => {}) }))

import { defaultRegion, formatViews, genreMusic, topMusic, trendingMusic } from '../../src/lib/youtube.js'
import MusicCharts from '../../src/components/MusicCharts.vue'
import { useAuthStore } from '../../src/stores/auth.js'

const item = (id, views) => ({
  id, snippet: { title: `Song ${id}`, channelTitle: 'Chan', liveBroadcastContent: 'none', thumbnails: { medium: { url: `https://i.ytimg.com/vi/${id}/mq.jpg` } } },
  contentDetails: { duration: 'PT3M' }, status: { embeddable: true }, statistics: { viewCount: String(views) },
})
let calls, chart, genreHits, genreVideos
function stubYouTube() {
  genreHits = ['gggggggggg1', 'short000001', 'gggggggggg2']
  genreVideos = [item('gggggggggg1', 5), Object.assign(item('short000001', 9), { contentDetails: { duration: 'PT30S' } }), item('gggggggggg2', 7)]
  chart = [item('aaaaaaaaaaa', 10), item('bbbbbbbbbbb', 2000000), item('ccccccccccc', 500)]
  calls = []
  globalThis.fetch = vi.fn(async (url) => {
    const u = new URL(url)
    calls.push(u)
    if (u.pathname.endsWith('/search')) return { ok: true, json: async () => ({ items: genreHits.map((id) => ({ id: { videoId: id } })) }) }
    if (u.searchParams.get('id')) return { ok: true, json: async () => ({ items: genreVideos }) }
    return { ok: true, json: async () => ({ items: chart }) }
  })
}
beforeEach(() => { vi.stubEnv('VITE_YT_API_KEY', 'test-key'); localStorage.clear(); stubYouTube(); setActivePinia(createPinia()) })
afterEach(() => vi.unstubAllEnvs())

describe('music chart lookups', () => {
  it('one request for the YouTube music chart in that country; trending keeps its order, top 10 sorts by views', async () => {
    const trending = await trendingMusic('GB')
    const top = await topMusic('GB')
    expect(calls).toHaveLength(1)
    const q = calls[0].searchParams
    expect([q.get('chart'), q.get('videoCategoryId'), q.get('regionCode'), q.get('maxResults')]).toEqual(['mostPopular', '10', 'GB', '50'])
    expect(trending.map((v) => v.videoId)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'])
    expect(top.map((v) => v.videoId)).toEqual(['bbbbbbbbbbb', 'ccccccccccc', 'aaaaaaaaaaa'])
  })

  it('leaves out Shorts and live streams, and keeps 10', async () => {
    chart = Array.from({ length: 14 }, (_, i) => item(`v${String(i).padStart(10, '0')}`, i))
    chart[0].contentDetails.duration = 'PT45S'
    chart[1].snippet.liveBroadcastContent = 'live'
    const list = await trendingMusic('US')
    expect(list).toHaveLength(10)
    expect(list[0].videoId).toBe('v0000000002')
  })

  it('remembers a chart for a few hours to save YouTube quota', async () => {
    await trendingMusic('US')
    await topMusic('US')
    expect(calls).toHaveLength(1)
    await trendingMusic('JP')
    expect(calls).toHaveLength(2)
  })

  it('formats views and picks the browser\'s country when listed', () => {
    expect(formatViews(1234567)).toBe('1.2M views')
    expect(defaultRegion('en-GB')).toBe('GB')
    expect(defaultRegion('th-TH')).toBe('TH')
    expect(defaultRegion('en')).toBe('US')
    expect(defaultRegion('xx-ZZ')).toBe('US')
  })
})

describe('MusicCharts', () => {
  it('shows both lists; signed out has no add buttons', async () => {
    const w = mount(MusicCharts, { global: { plugins: [] } })
    await flushPromises()
    expect(w.findAll('.chart-top .chart-row')).toHaveLength(3)
    expect(w.find('.chart-top .chart-row').text()).toContain('2M views')
    expect(w.findAll('.chart-trending .chart-row')).toHaveLength(3)
    expect(w.find('button.add-to-mix').exists()).toBe(false)
    expect(w.find('.chart-title .copy-button').exists()).toBe(true)
  })

  it('signed in: each song opens the Add to… menu of music spaces; changing the country reloads', async () => {
    useAuthStore().user = { uid: 'u1', displayName: 'Ann' }
    const w = mount(MusicCharts)
    await flushPromises()
    expect(w.findAll('button.add-to-mix').length).toBe(6)
    await w.find('button.add-to-mix').trigger('click')
    expect(w.find('.space-menu').text()).toContain('Engineering')
    const before = calls.length
    await w.find('select').setValue('JP'); await flushPromises()
    expect(calls.length).toBeGreaterThan(before)
    expect(localStorage.getItem('officeMix.chartRegion')).toBe('JP')
  })

  it('shows a calm message when YouTube is out of quota', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }) }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = mount(MusicCharts)
    await flushPromises()
    expect(w.find('.chart-trending .chart-error').text()).toContain('resting for today')
  })
})

describe('genres', () => {
  it('a genre is a search by the YouTube music topic in that country, by views, without Shorts, remembered on this device', async () => {
    const list = await genreMusic('GB', 'rock')
    expect(list.map((v) => v.videoId)).toEqual(['gggggggggg2', 'gggggggggg1']) // by views
    const q = calls[0].searchParams
    expect([q.get('topicId'), q.get('videoCategoryId'), q.get('regionCode'), q.get('order')]).toEqual(['/m/06by7', '10', 'GB', 'viewCount'])
    const n = calls.length
    await genreMusic('GB', 'rock')
    expect(calls.length).toBe(n)
    await expect(genreMusic('GB', 'nope')).rejects.toThrow()
  })

  it('the section loads nothing until a genre is picked; picking again closes it', async () => {
    const w = mount(MusicCharts)
    await flushPromises()
    const before = calls.filter((u) => u.pathname.endsWith('/search')).length
    expect(before).toBe(0)
    expect(w.findAll('.genre-chip').length).toBeGreaterThan(5)
    const rock = w.findAll('.genre-chip').find((b) => b.text() === 'Rock')
    await rock.trigger('click'); await flushPromises()
    expect(rock.attributes('aria-pressed')).toBe('true')
    expect(w.findAll('.genre-results .chart-row')).toHaveLength(2)
    expect(w.find('.genre-results').text()).toContain('Rock')
    await rock.trigger('click')
    expect(w.find('.genre-results').exists()).toBe(false)
  })
})
