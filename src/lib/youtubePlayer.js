// Loads the YouTube IFrame Player API once. Resolves with window.YT.
let ready = null

export function loadYouTubeApi() {
  if (ready) return ready
  ready = new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT)
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') prev()
      resolve(window.YT)
    }
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.async = true
    s.onerror = () => {
      ready = null // allow a retry
      reject(new Error('Could not load the YouTube player.'))
    }
    document.head.appendChild(s)
  })
  return ready
}

// Creates a listener-style player (autoplay, inline) inside el.
export async function createYouTubePlayer(el, events) {
  const YT = await loadYouTubeApi()
  return new YT.Player(el, {
    width: '100%',
    height: '100%',
    playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
    events,
  })
}

// What YouTube says about a video, without an API key: title, channel and length, or null when it
// can't be played here (missing, private, not allowed outside YouTube). A small off-screen player
// gives the length; YouTube's public oEmbed address gives the channel, which the player leaves out.
const PROBE_PLAY_MS = 2500 // no length by then: play it muted, which makes YouTube load it
const PROBE_LIMIT_MS = 12_000
export async function findVideo(videoId) {
  const about = fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`, { signal: AbortSignal.timeout(4000) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null) // nice to have
  let limit
  const tooLong = new Promise((_, reject) => {
    limit = setTimeout(() => reject(new Error('The YouTube player did not answer.')), PROBE_LIMIT_MS)
  })
  const video = await Promise.race([askPlayer(videoId), tooLong]).finally(() => clearTimeout(limit))
  if (!video) return null
  return { ...video, channelTitle: (await about)?.author_name || video.channelTitle }
}

async function askPlayer(videoId) {
  const YT = await loadYouTubeApi()
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.inert = true
  box.style.cssText = 'position:fixed;left:-9999px;top:0;width:320px;height:180px'
  box.append(document.createElement('div'))
  document.body.append(box)
  let player, poll, nudge, limit
  try {
    return await new Promise((resolve, reject) => {
      limit = setTimeout(() => reject(new Error('The YouTube player did not answer.')), PROBE_LIMIT_MS)
      const read = () => {
        const durationSec = Math.round(player.getDuration?.() || 0)
        const data = player.getVideoData?.() ?? {}
        if (!data.title || (!durationSec && !data.isLive)) return
        resolve({
          videoId, title: data.title, channelTitle: data.author ?? '', durationSec,
          thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`, embeddable: true, isLive: !!data.isLive,
        })
      }
      player = new YT.Player(box.firstChild, {
        width: 320, height: 180, videoId, playerVars: { playsinline: 1 },
        events: {
          onReady: () => {
            poll = setInterval(read, 150)
            nudge = setTimeout(() => { player.mute(); player.playVideo() }, PROBE_PLAY_MS)
          },
          onError: () => resolve(null),
        },
      })
    })
  } finally {
    clearInterval(poll); clearTimeout(nudge); clearTimeout(limit)
    try { player?.destroy?.() } catch { /* already gone */ }
    box.remove()
  }
}

// YT.PlayerState values (stable API constants), for code that runs before YT loads.
export const PlayerState = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 }

export function __resetForTests() {
  ready = null
}
