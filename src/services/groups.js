import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, updateDoc,
  where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase.js'
import { slugIsRandom, spaceSlug } from '../lib/slug.js'

function toGroup(d) {
  const x = d.data()
  return {
    id: d.id,
    name: x.name,
    slug: x.slug,
    createdBy: x.createdBy,
    nowPlaying: x.nowPlaying ?? null,
    speaker: x.speaker ?? null,
    repeat: x.repeat ?? 'off',
    skipRequest: x.skipRequest ?? null,
  }
}

// With no connection Firestore answers "nothing" from this device's copy. That only
// means it doesn't know yet, so it isn't passed on: the page keeps waiting instead of
// saying there are no spaces. (includeMetadataChanges: the server's own "nothing" still comes.)
const LIVE = { includeMetadataChanges: true }
const unknown = (snap) => snap.empty && !!snap.metadata?.fromCache
const onFail = (e) => console.error("couldn't load music spaces", e)

export function watchGroups(cb) {
  return onSnapshot(query(collection(db, 'groups'), orderBy('name')), LIVE, (snap) => {
    if (!unknown(snap)) cb(snap.docs.map(toGroup))
  }, onFail)
}

export function watchGroupBySlug(slug, cb) {
  return onSnapshot(query(collection(db, 'groups'), where('slug', '==', slug), limit(1)), LIVE, (snap) => {
    if (!unknown(snap)) cb(snap.empty ? null : toGroup(snap.docs[0]))
  }, onFail)
}

// Repeat for the whole room (signed in): on = the current song plays again
// each time it ends; off = the queue goes on. Stored as "one" / "off".
export function setRepeat(groupId, on) {
  return updateDoc(doc(db, 'groups', groupId), { repeat: on ? 'one' : 'off' })
}
export const isRepeatOn = (mode) => !!mode && mode !== 'off'

// Skip the song that's playing (signed in). The page keeping the room going
// sees the request and moves on; the song is logged as skipped.
export function requestSkip(groupId, videoId, uid) {
  return updateDoc(doc(db, 'groups', groupId), { skipRequest: { videoId, at: serverTimestamp(), byUid: uid } })
}

// ---- Rename / delete: whoever made the space, or the site's owner ----

export const SITE_OWNER_UID = 'QIQfIjHHiadxjKbSLwlnrBkt9DW2' // the same id as in firestore.rules (isAdmin)

export async function isSiteOwner(uid) {
  if (uid === SITE_OWNER_UID) return true
  const snap = await getDoc(doc(db, 'config', 'app'))
  return !!uid && snap.exists() && snap.data().adminUid === uid
}

// Only the name changes; the address (slug) stays, so shared links keep working.
export function renameGroup(groupId, name) {
  return updateDoc(doc(db, 'groups', groupId), { name: String(name).trim() })
}

// Firestore doesn't delete what's inside a document, so the songs go first. If it stops
// halfway the space is still there, and deleting it again finishes the job.
export async function deleteGroup(groupId) {
  for (const part of ['queue', 'history']) {
    for (;;) {
      const snap = await getDocs(query(collection(db, 'groups', groupId, part), limit(DELETE_BATCH)))
      if (snap.empty) break
      const b = writeBatch(db)
      snap.docs.forEach((d) => b.delete(d.ref))
      await b.commit()
    }
  }
  await deleteDoc(doc(db, 'groups', groupId))
}
const DELETE_BATCH = 200

export function watchQueueCount(groupId, cb) {
  return onSnapshot(collection(db, 'groups', groupId, 'queue'), (snap) => cb(snap.size))
}

// One new music space per person per minute (the rules check it with
// rateLimits/{uid}.lastGroupAt, written in the same transaction).
export const CREATE_GAP_MS = 60_000

const createError = (code) => Object.assign(new Error(code), { code })
const toMs = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : null)

export async function createGroup(name, user, { now = Date.now } = {}) {
  const trimmed = String(name).trim()
  if (!trimmed) throw createError('bad-name')
  const rateRef = doc(db, 'rateLimits', user.uid)
  // A random address (non-English names) could clash: try a few before giving up.
  const random = slugIsRandom(trimmed)
  for (let attempt = 0; attempt < (random ? 3 : 1); attempt++) {
    const slug = spaceSlug(trimmed)
    const ref = doc(db, 'groups', slug)
    try {
      await runTransaction(db, async (tx) => {
        const rate = await tx.get(rateRef)
        const last = toMs(rate.exists() ? rate.data().lastGroupAt : null)
        if (last != null && now() - last < CREATE_GAP_MS) throw createError('rate_limited')
        const snap = await tx.get(ref)
        if (snap.exists()) throw createError(random ? 'retry' : 'name-taken')
        tx.set(ref, {
          name: trimmed,
          slug,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          nowPlaying: null,
          speaker: null,
        })
        tx.set(rateRef, { lastGroupAt: serverTimestamp() }, { merge: true })
      })
      return { id: slug, slug }
    } catch (e) {
      if (e?.code !== 'retry') throw e
    }
  }
  throw createError('name-taken')
}
