import {
  collection, deleteField, doc, getCountFromServer, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, where, writeBatch,
} from 'firebase/firestore'
import { db } from '../firebase.js'
import { addSong, clip, thumbnailFor } from './queue.js'
import { REJECT_COPY, validateVideo } from '../lib/youtube.js'
import { findVideo } from '../lib/youtubePlayer.js'

const favDoc = (uid, videoId) => doc(db, 'users', uid, 'favorites', videoId)
const userDoc = (uid) => doc(db, 'users', uid)

// Sets the signed-in user's own profile picture (a data URL from lib/avatar.js),
// or removes it (null) to go back to the Google account picture.
export function setProfilePhoto(uid, dataUrl) {
  return setDoc(userDoc(uid), { customPhoto: dataUrl || deleteField() }, { merge: true })
}

// Bumps users/{uid}.favoritesUpdatedAt in the same batch (Discover sorts by it).
function touchUser(b, uid) {
  b.set(userDoc(uid), { favoritesUpdatedAt: serverTimestamp() }, { merge: true })
}

// video: anything with videoId/title/thumbnail (a QueueSong, Video, nowPlaying or history row).
export async function saveFavorite(uid, video, fromGroupId) {
  const b = writeBatch(db)
  b.set(favDoc(uid, video.videoId), {
    videoId: video.videoId,
    title: clip(video.title, 200),
    channelTitle: clip(video.channelTitle, 200),
    thumbnail: thumbnailFor(video),
    savedAt: serverTimestamp(),
    fromGroupId: fromGroupId ?? null,
  })
  touchUser(b, uid)
  await b.commit()
}

export async function removeFavorite(uid, videoId) {
  const b = writeBatch(db)
  b.delete(favDoc(uid, videoId))
  touchUser(b, uid)
  await b.commit()
}

export function watchIsFavorite(uid, videoId, cb) {
  return onSnapshot(favDoc(uid, videoId), (snap) => cb(snap.exists()))
}

// ---- Read half (Me, Discover, /u/:uid) ----

// Favorites, newest first. onError gets permission-denied when the list is private.
export function watchFavorites(uid, cb, onError) {
  const q = query(collection(db, 'users', uid, 'favorites'), orderBy('savedAt', 'desc'))
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError)
}

export function setFavoritesPublic(uid, isPublic) {
  return setDoc(userDoc(uid), { favoritesPublic: !!isPublic, favoritesUpdatedAt: serverTimestamp() }, { merge: true })
}

// {uid, displayName, photoURL, favoritesPublic} or null when missing. A private
// profile someone else reads fails with permission-denied (onError).
export function watchProfile(uid, cb, onError) {
  return onSnapshot(userDoc(uid), { includeMetadataChanges: true }, (snap) => {
    if (snap.exists()) cb({ uid, ...snap.data() })
    else if (!snap.metadata?.fromCache) cb(null) // offline, "missing" only means not known yet
  }, onError)
}

export function watchPublicProfiles(cb, onError) {
  const q = query(
    collection(db, 'users'),
    where('favoritesPublic', '==', true),
    orderBy('favoritesUpdatedAt', 'desc'),
    limit(50),
  )
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ uid: d.id, ...d.data() }))), onError)
}

export async function countFavorites(uid) {
  const snap = await getCountFromServer(collection(db, 'users', uid, 'favorites'))
  return snap.data().count
}

const rejection = (code) => Object.assign(new Error(REJECT_COPY[code]), { code })

// Adds a saved favorite to a group's queue. Throws an Error whose message is
// user-facing copy (REJECT_COPY) when the song can't be added.
export async function addFavoriteToGroup(group, fav, user) {
  const video = await findVideo(fav.videoId)
  if (!video) throw rejection('not_embeddable')
  const snap = await getDocs(collection(db, 'groups', group.id, 'queue'))
  const res = validateVideo(video, {
    queuedIds: new Set(snap.docs.map((d) => d.id)),
    nowPlayingId: group.nowPlaying?.videoId ?? null,
  })
  if (!res.ok) throw rejection(res.reason)
  await addSong(group.id, {
    ...video,
    title: fav.title || video.title,
    channelTitle: fav.channelTitle || video.channelTitle,
    thumbnail: fav.thumbnail || video.thumbnail,
  }, user)
}

