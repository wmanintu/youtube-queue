import { describe, it, expect, beforeEach } from 'vitest'
import { loadYouTubeApi, __resetForTests } from '../../src/lib/youtubePlayer.js'

beforeEach(() => {
  __resetForTests()
  delete window.YT
  delete window.onYouTubeIframeAPIReady
  document.head.querySelectorAll('script').forEach((s) => s.remove())
})

describe('loadYouTubeApi', () => {
  it('adds the script once and resolves with YT when the API calls back', async () => {
    const p1 = loadYouTubeApi()
    const p2 = loadYouTubeApi()
    expect(p1).toBe(p2)
    const scripts = document.head.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]')
    expect(scripts).toHaveLength(1)
    window.YT = { Player: function Player() {} }
    window.onYouTubeIframeAPIReady()
    await expect(p1).resolves.toBe(window.YT)
  })

  it('resolves at once when YT is already loaded', async () => {
    window.YT = { Player: function Player() {} }
    await expect(loadYouTubeApi()).resolves.toBe(window.YT)
    expect(document.head.querySelectorAll('script')).toHaveLength(0)
  })

  it('a failed load can be retried', async () => {
    const p = loadYouTubeApi()
    document.head.querySelector('script').onerror()
    await expect(p).rejects.toThrow('Could not load the YouTube player.')
    expect(loadYouTubeApi()).not.toBe(p)
  })
})
