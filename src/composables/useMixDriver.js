// Keeps a room's queue moving. Every open mix page plays the music, but only
// one of them per room (the "driver", recorded as the group's speaker claim)
// moves to the next song, so a song is never skipped twice. The driver is
// picked by itself: an open page takes the job whenever no other page has
// checked in for 90 s, and gives it up when it closes or switches room. A closing
// tab often can't tell the server in time, so an open page also takes the job
// when songs wait and nobody starts them (STUCK_MS), a song is long over, or a skip is ignored.
// Signed-out visitors get an anonymous session just for this.
import { onBeforeUnmount, ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import {
  advance, claimSpeaker, cleanupHistory, getDeviceId, releaseSpeaker, startHeartbeat, watchClaim,
} from '../services/speaker.js'
import { shouldSkipOnError } from '../lib/speakerLogic.js'
import { isOverdue, isSpeakerOnline, skipAsked, skipIgnored, toMillis } from '../lib/queue.js'
import { isPastEnd } from '../lib/clock.js'

export const CLAIM_CHECK_MS = 15_000
export const TICK_MS = 5_000
// A live page starts a waiting song within about a second; after this long it is gone.
export const STUCK_MS = 3_000
export const STUCK_CHECK_MS = 1_000
// When taking the job fails (offline, refused), wait longer before each new try.
export const RETRY_MIN_MS = 2_000
export const RETRY_MAX_MS = 60_000
// Move on this long after a song's end even if no player reported it ended.
export const END_GRACE_SEC = 10
// A player's "ended" only counts this close to the song's real end, so someone
// dragging their own video to the end doesn't skip it for everyone.
export const ENDED_WINDOW_SEC = 15
const HOUR_MS = 60 * 60 * 1000

const startedMs = (np) => (np?.startedAt != null ? toMillis(np.startedAt) : null)

export function useMixDriver({ group, songs, serverNow }) {
  const auth = useAuthStore()
  const deviceId = getDeviceId()
  const driving = ref(false)
  let drivingId = null
  let claiming = false
  let advancing = false
  let disposed = false
  let stopHeartbeat = null
  let unsubClaim = null
  let cleanupTimer = null
  let tickTimer = null
  let failures = 0
  let retryAt = 0
  let waiting = null // { key, since }: songs wait, nothing plays, and this device should start them

  const gid = () => group.value?.id ?? null
  const nowPlaying = () => group.value?.nowPlaying ?? null

  // The other device that holds the job but left the queue standing still, or null.
  function stuckDevice() {
    const g = group.value
    const other = g?.speaker?.deviceId
    if (!other || other === deviceId) return (waiting = null)
    if (g.nowPlaying || !songs.value.length) {
      waiting = null
      return isOverdue(g.nowPlaying, serverNow()) || skipIgnored(g, serverNow()) ? other : null
    }
    // Restarts when someone else takes the job, so they get their turn to start the song.
    const key = `${g.id}/${other}`
    if (waiting?.key !== key) waiting = { key, since: Date.now() }
    return Date.now() - waiting.since >= STUCK_MS ? other : null
  }

  function claimFailed() {
    retryAt = Date.now() + Math.min(RETRY_MIN_MS * 2 ** failures, RETRY_MAX_MS)
    failures++
  }
  // The room or the page holding the job changed: whatever failed before may work now.
  function claimAfresh() {
    failures = retryAt = 0
    tryClaim()
  }

  async function tryClaim(stuckDeviceId = null) {
    const g = group.value
    if (disposed || driving.value || claiming || !g || Date.now() < retryAt) return
    const sp = g.speaker
    if (sp && sp.deviceId !== deviceId && sp.deviceId !== stuckDeviceId && isSpeakerOnline(sp, serverNow())) return
    claiming = true
    try {
      const uid = await auth.speakerUid()
      if (disposed || gid() !== g.id) return
      const r = await claimSpeaker(g.id, uid, deviceId, { nowMs: serverNow(), stuckDeviceId })
      if (r !== 'claimed') return claimFailed()
      failures = 0
      if (disposed || gid() !== g.id) return void releaseSpeaker(g.id, deviceId).catch(() => {})
      startDriving(g.id)
    } catch (e) {
      claimFailed()
      console.warn('could not take over moving the queue', e)
    } finally {
      claiming = false
    }
  }

  function startDriving(id) {
    drivingId = id
    driving.value = true
    stopHeartbeat = startHeartbeat(id)
    unsubClaim = watchClaim(id, deviceId, () => stopDriving(false))
    const cleanup = () => cleanupHistory(id).catch((e) => console.warn('history cleanup failed', e))
    cleanup()
    cleanupTimer = setInterval(cleanup, HOUR_MS)
    tickTimer = setInterval(tick, TICK_MS)
    tick()
  }

  function stopDriving(release) {
    if (stopHeartbeat) stopHeartbeat()
    if (unsubClaim) unsubClaim()
    stopHeartbeat = unsubClaim = null
    clearInterval(cleanupTimer)
    clearInterval(tickTimer)
    const id = drivingId
    drivingId = null
    driving.value = false
    if (release && id) releaseSpeaker(id, deviceId).catch(() => {})
  }

  async function doAdvance(finished, skipped) {
    if (advancing || !driving.value) return
    advancing = true
    try {
      await advance(drivingId, finished, { skipped })
    } catch (e) {
      console.warn("couldn't move to the next song", e)
    } finally {
      advancing = false
    }
  }

  // Start the queue when idle; move on once the song is well past its end, or skipped.
  function tick() {
    if (!driving.value || advancing) return
    const np = nowPlaying()
    if (!np) {
      if (songs.value.length) doAdvance(null, false)
      return
    }
    const sa = startedMs(np)
    if (sa == null) return // just started; server time still on its way
    if (skipAsked(group.value)) return doAdvance(np, true)
    if (isPastEnd((serverNow() - sa) / 1000, (np.durationSec || 0) + END_GRACE_SEC)) doAdvance(np, false)
  }

  // This device's player finished the song.
  function onEnded(videoId) {
    const np = nowPlaying()
    if (!driving.value || !np || np.videoId !== videoId) return
    const sa = startedMs(np)
    if (sa != null && (serverNow() - sa) / 1000 < (np.durationSec || 0) - ENDED_WINDOW_SEC) return
    doAdvance(np, false)
  }

  // This device's player can't play the song (removed / not embeddable): skip it.
  function onError(videoId, code) {
    const np = nowPlaying()
    if (!driving.value || !np || np.videoId !== videoId || !shouldSkipOnError(code)) return
    doAdvance(np, true)
  }

  watch(gid, (id) => {
    if (drivingId && id !== drivingId) stopDriving(true)
    claimAfresh()
  }, { immediate: true })
  // The page that kept the room going left (claim cleared) or another took over: check at once.
  watch(() => group.value?.speaker?.deviceId ?? null, claimAfresh)
  watch(() => [nowPlaying()?.videoId ?? null, startedMs(nowPlaying()), songs.value.length,
    group.value?.skipRequest?.at != null ? toMillis(group.value.skipRequest.at) : null], tick)
  const checkTimer = setInterval(() => tryClaim(), CLAIM_CHECK_MS)
  const stuckTimer = setInterval(() => {
    const stuck = driving.value ? null : stuckDevice()
    if (stuck) tryClaim(stuck)
  }, STUCK_CHECK_MS)

  // Closing the tab: free the job so another open page takes over at once.
  const onPageHide = () => stopDriving(true)
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onPageHide)

  onBeforeUnmount(() => {
    disposed = true
    clearInterval(checkTimer)
    clearInterval(stuckTimer)
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onPageHide)
    stopDriving(true)
  })

  return { driving, onEnded, onError, tryClaim }
}
