import {
  collection, deleteDoc, doc, getDoc, onSnapshot, orderBy, query, serverTimestamp, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase.js'
import { latestPlays, sortQueue } from '../lib/queue.js'
import { REJECT_COPY } from '../lib/youtube.js'
import { t } from '../lib/i18n.js'
import { uuidV4 } from '../lib/speakerLogic.js'

export const ADD_RATE_COPY = 'You just added a song — try again in a few seconds.'
const ADD_GAP_MS = 10_000
const HISTORY_MS = 24 * 60 * 60 * 1000

const queueCol = (groupId) => collection(db, 'groups', groupId, 'queue')
const queueDoc = (groupId, videoId) => doc(db, 'groups', groupId, 'queue', videoId)
const rateDoc = (uid) => doc(db, 'rateLimits', uid)

function toSong(d) {
  return { id: d.id, ...d.data() }
}

// QueueSong[] in play order (pos asc; first added plays first unless moved).
// Sorted on the client so docs from before `pos` existed still appear.
export function watchQueue(groupId, cb) {
  return onSnapshot(queueCol(groupId), (snap) => cb(sortQueue(snap.docs.map(toSong))))
}

// Songs played in the last 24 h, newest first.
export function watchHistory(groupId, cb) {
  const since = Timestamp.fromMillis(Date.now() - HISTORY_MS)
  const q = query(
    collection(db, 'groups', groupId, 'history'),
    where('playedAt', '>', since),
    orderBy('playedAt', 'desc'),
  )
  // Each video once, at its latest play (repeats and replays are still stored).
  return onSnapshot(q, (snap) => cb(latestPlays(snap.docs.map(toSong))))
}

// ---- Add ----

let lastAddOkAt = -Infinity

export function clip(s, n) {
  return Array.from(String(s ?? '')).slice(0, n).join('')
}

// The rules only accept https://i.ytimg.com/ or https://iN.ytimg.com/ thumbnails.
const YTIMG_RE = /^https:\/\/i[0-9]?\.ytimg\.com\//

export function thumbnailFor(video) {
  const t = video.thumbnail
  if (typeof t === 'string' && YTIMG_RE.test(t) && t.length <= 500) return t
  return `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`
}

function newEntryId() {
  return uuidV4() // 36 chars of [0-9a-f-]: matches ^[A-Za-z0-9_-]{16,}$
}

const addError = (code, message) => Object.assign(new Error(message), { code })

function queueEntry(video, user) {
  return {
    videoId: video.videoId,
    title: clip(video.title, 200),
    channelTitle: clip(video.channelTitle, 200),
    thumbnail: thumbnailFor(video),
    durationSec: Math.round(video.durationSec),
    addedByUid: user.uid,
    addedByName: clip(user.displayName || 'Someone', 80),
    addedAt: serverTimestamp(),
    entryId: newEntryId(),
    pos: Date.now(), // end of the queue: plays after everything added before it
  }
}

export async function addSong(groupId, video, user) {
  const ref = queueDoc(groupId, video.videoId)
  const b = writeBatch(db)
  b.set(ref, queueEntry(video, user))
  // The key ties this rate-limit stamp to this one song (rules: one add per batch).
  b.set(rateDoc(user.uid), { lastAddAt: serverTimestamp(), lastAddKey: `${groupId}/${video.videoId}` }, { merge: true })
  try {
    await b.commit()
    lastAddOkAt = Date.now()
  } catch (e) {
    if (e?.code !== 'permission-denied') throw e
    // The rules don't say why; an existing doc makes the set an (invalid) update.
    let exists = false
    try { exists = (await getDoc(ref)).exists() } catch { /* fall through */ }
    if (exists) throw addError('already_queued', REJECT_COPY.already_queued)
    if (Date.now() - lastAddOkAt < ADD_GAP_MS) throw addError('rate_limited', t('add.rateLimited'))
    throw e
  }
}

// ---- Reorder / remove (any signed-in person) ----

// Move a song to a new place in the queue (pos from movedPos in lib/queue.js).
export function moveSong(groupId, songId, pos) {
  return updateDoc(queueDoc(groupId, songId), { pos })
}

export function removeSong(groupId, songId) {
  return deleteDoc(queueDoc(groupId, songId))
}

export function __resetForTests() {
  lastAddOkAt = -Infinity
}
