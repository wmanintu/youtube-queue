// Speaker ("monitor") writes: claim + heartbeat, advance, history
// cleanup, re-anchoring startedAt. Refs are built at call time (never at module
// scope) so `db` can be swapped in tests.
import {
  collection, doc, getDoc, getDocs, limit, onSnapshot, query, runTransaction, serverTimestamp, Timestamp,
  updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase.js'
import { isOverdue, isSpeakerOnline, skipIgnored, sortQueue, toMillis } from '../lib/queue.js'
import { getDeviceId as getDeviceIdFrom } from '../lib/speakerLogic.js'

export {
  resumeDecision, shouldSkipOnError, reanchorStartedAtMs, DEVICE_ID_KEY,
} from '../lib/speakerLogic.js'

export const HEARTBEAT_MS = 30_000
const HISTORY_MS = 24 * 60 * 60 * 1000
const CLOCK_SLACK_MS = 10 * 60 * 1000 // the rules go by the server's clock, not this device's
const BATCH_MAX = 500

const groupRef = (g) => doc(db, 'groups', g)
const queueCol = (g) => collection(db, 'groups', g, 'queue')
const queueRef = (g, vid) => doc(db, 'groups', g, 'queue', vid)
const historyCol = (g) => collection(db, 'groups', g, 'history')

// Per tab (sessionStorage): the deviceId.
const browserStorage = () => (typeof window !== 'undefined' ? window.sessionStorage : null)

export function getDeviceId() {
  return getDeviceIdFrom(browserStorage(), globalThis.crypto)
}

// ---- Claim / heartbeat ----

// 'busy' when another device holds a live claim (pre-read), or the rules refuse.
// nowMs should be server time (Date.now() + offset); the rules have the final word.
// stuckDeviceId: a device whose live claim may be taken anyway, because it left the
// queue standing still (closed without giving the claim up). Only while nothing is
// playing, the song is long over or a skip was ignored, and only if that device still holds the claim.
export async function claimSpeaker(groupId, uid, deviceId, { nowMs = Date.now(), stuckDeviceId = null } = {}) {
  const ref = groupRef(groupId)
  const snap = await getDoc(ref)
  const sp = snap.exists() ? snap.data().speaker : null
  if (sp && sp.deviceId !== deviceId && isSpeakerOnline(sp, nowMs)) {
    const np = snap.data().nowPlaying ?? null
    const stuck = !np || isOverdue(np, nowMs) || skipIgnored(snap.data(), nowMs)
    if (sp.deviceId !== stuckDeviceId || !stuck) return 'busy'
  }
  try {
    await updateDoc(ref, { speaker: { uid, deviceId, heartbeatAt: serverTimestamp() } })
    return 'claimed'
  } catch (e) {
    if (e?.code === 'permission-denied') return 'busy'
    throw e
  }
}

export function startHeartbeat(groupId) {
  const id = setInterval(() => {
    updateDoc(groupRef(groupId), { 'speaker.heartbeatAt': serverTimestamp() })
      .catch((e) => console.warn('speaker heartbeat failed', e))
  }, HEARTBEAT_MS)
  return () => clearInterval(id)
}

// Stop being the speaker: free the slot at once so another screen can start
// (otherwise it stays "online" until the 90 s heartbeat window runs out).
// Only if the claim is still this device's; nowPlaying is left for the next screen.
export async function releaseSpeaker(groupId, deviceId) {
  const ref = groupRef(groupId)
  const snap = await getDoc(ref)
  const sp = snap.exists() ? snap.data().speaker : null
  if (!sp || sp.deviceId !== deviceId) return
  await updateDoc(ref, { speaker: null })
}

// Calls onLost once when the claim no longer names this device.
export function watchClaim(groupId, deviceId, onLost) {
  let lost = false
  return onSnapshot(groupRef(groupId), (snap) => {
    const sp = snap.exists() ? snap.data().speaker : null
    if (!lost && (!sp || sp.deviceId !== deviceId)) {
      lost = true
      onLost()
    }
  })
}

// ---- Shared write helpers ----

const str = (s) => String(s ?? '')

function historyEntry(song, skipped) {
  return {
    videoId: str(song.videoId),
    title: str(song.title),
    thumbnail: str(song.thumbnail),
    addedByName: str(song.addedByName),
    playedAt: serverTimestamp(),
    skipped: !!skipped,
  }
}

// ---- Advance ----

function sameNowPlaying(cur, finished) {
  if (!finished) return !cur
  if (!cur || cur.videoId !== finished.videoId) return false
  if (finished.startedAt == null || cur.startedAt == null) return true // pending server time
  return toMillis(cur.startedAt) === toMillis(finished.startedAt)
}

async function pickTop(groupId) {
  const snap = await getDocs(queueCol(groupId))
  return sortQueue(snap.docs.map((d) => ({ id: d.id, ...d.data() })))[0] ?? null
}

const inFlightAdvance = new Map()

// finished = the nowPlaying that just ended (null when idle). Returns the new
// nowPlaying (startedAt null = pending server time) or null. If the group has
// already moved on from `finished`, nothing is written and the current one is returned.
export function advance(groupId, finished, { skipped = false } = {}) {
  if (inFlightAdvance.has(groupId)) return inFlightAdvance.get(groupId)
  const p = runAdvance(groupId, finished, skipped).finally(() => inFlightAdvance.delete(groupId))
  inFlightAdvance.set(groupId, p)
  return p
}

async function runAdvance(groupId, finished, skipped) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const top = await pickTop(groupId)
    const gRef = groupRef(groupId)
    const r = await runTransaction(db, async (tx) => {
      const gSnap = await tx.get(gRef)
      const topSnap = top ? await tx.get(queueRef(groupId, top.id)) : null
      if (!gSnap.exists()) throw Object.assign(new Error('Music space not found'), { code: 'not-found' })
      const cur = gSnap.data().nowPlaying ?? null
      if (!sameNowPlaying(cur, finished)) return { stale: true, nowPlaying: cur }
      if (top && (!topSnap.exists() || topSnap.data().entryId !== top.entryId)) return { retry: true }
      // Repeat applies to a song that played to its end (not a skip, not an idle start).
      // Repeat (on = any mode but "off"; older rooms may still say "all"): the song
      // that just played to its end starts again. Never a skipped song or an idle start.
      const repeat = !!(finished && cur && !skipped && (gSnap.data().repeat ?? 'off') !== 'off')

      if (cur) tx.set(doc(historyCol(groupId)), historyEntry(cur, skipped))
      if (repeat) {
        const { startedAt, ...again } = cur
        tx.update(gRef, { nowPlaying: { ...again, startedAt: serverTimestamp() } })
        return { nowPlaying: again }
      }
      const q = top ? topSnap.data() : null
      const next = q
        ? {
            videoId: q.videoId, title: q.title, thumbnail: q.thumbnail, durationSec: q.durationSec, addedByName: q.addedByName,
            channelTitle: str(q.channelTitle), addedByUid: str(q.addedByUid),
          }
        : null
      tx.update(gRef, { nowPlaying: next ? { ...next, startedAt: serverTimestamp() } : null })
      if (top) tx.delete(queueRef(groupId, top.id))
      return { nowPlaying: next }
    })
    if (r.retry) continue
    if (r.stale) return r.nowPlaying
    return r.nowPlaying ? { ...r.nowPlaying, startedAt: null } : null
  }
  throw Object.assign(new Error('The queue kept changing; try again.'), { code: 'aborted' })
}

// ---- History cleanup ----

export async function cleanupHistory(groupId) {
  const cutoff = Timestamp.fromMillis(Date.now() - HISTORY_MS - CLOCK_SLACK_MS)
  for (;;) {
    const snap = await getDocs(query(historyCol(groupId), where('playedAt', '<', cutoff), limit(BATCH_MAX)))
    if (snap.empty) return
    const b = writeBatch(db)
    snap.docs.forEach((d) => b.delete(d.ref))
    await b.commit()
    if (snap.size < BATCH_MAX) return
  }
}

// ---- Re-anchor (speaker paused / buffered / seeked) ----

// Moves nowPlaying.startedAt so listeners follow the speaker. No-op (false) when
// the song has changed meanwhile.
export async function reanchor(groupId, videoId, startedAtMs) {
  const gRef = groupRef(groupId)
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(gRef)
    const np = snap.exists() ? snap.data().nowPlaying : null
    if (!np || np.videoId !== videoId) return false
    tx.update(gRef, { 'nowPlaying.startedAt': Timestamp.fromMillis(startedAtMs) })
    return true
  })
}

export function __resetForTests() {
  inFlightAdvance.clear()
}
