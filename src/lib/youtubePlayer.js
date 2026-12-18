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

// YT.PlayerState values (stable API constants), for code that runs before YT loads.
export const PlayerState = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 }

export function __resetForTests() {
  ready = null
}
