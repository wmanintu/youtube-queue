import { intlLocale, t } from './i18n.js'

// Normalise Firestore Timestamp / {seconds,nanoseconds} / Date / number to ms.
// Missing (pending serverTimestamp) sorts last.
export function toMillis(v) {
  if (v == null) return Infinity
  if (typeof v === 'number') return v
  if (v instanceof Date) return v.getTime()
  if (typeof v.toMillis === 'function') return v.toMillis()
  if (typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6)
  return Infinity
}

// Play order: `pos` ascending (an add uses its add time, so first added plays
// first; moving a song changes only its pos). Older docs without pos use addedAt.
// Ties (and pending adds) fall back to addedAt. Returns a new array.
export function queuePos(s) {
  return typeof s.pos === 'number' ? s.pos : toMillis(s.addedAt)
}
export function sortQueue(songs) {
  return [...songs].sort((a, b) => {
    const x = queuePos(a), y = queuePos(b)
    if (x !== y) return x < y ? -1 : 1
    const ax = toMillis(a.addedAt), bx = toMillis(b.addedAt)
    return ax === bx ? 0 : ax < bx ? -1 : 1
  })
}

export function nextSong(songs) {
  return sortQueue(songs)[0] ?? null
}

// New pos that moves list[i] one place up (dir -1) or down (dir +1) in the
// sorted list: halfway between the two songs it passes into, or one step past
// the end. Null when it can't move that way.
export function movedPos(list, i, dir) {
  const j = i + dir
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return null
  const neighbour = queuePos(list[j])
  const beyond = list[j + dir]
  const pos = beyond ? (neighbour + queuePos(beyond)) / 2 : neighbour + dir * 1000
  return Number.isFinite(pos) ? pos : null // a neighbour still waiting for its server time
}

export const SPEAKER_STALE_MS = 90_000

// Online = a speaker exists and its heartbeat is at most 90 s old.
// A pending (null) heartbeat means the server time hasn't arrived yet: treat as online.
export function isSpeakerOnline(speaker, nowMs) {
  if (!speaker) return false
  return nowMs - toMillis(speaker.heartbeatAt) <= SPEAKER_STALE_MS
}

// The song should have been moved on by now: it ended this long ago and the page
// keeping the room going did nothing. Same number as claimOk() in firestore.rules;
// longer than that page's own fallback (END_GRACE_SEC + one tick in useMixDriver).
export const OVERDUE_SEC = 20
export function isOverdue(nowPlaying, nowMs) {
  if (!nowPlaying) return false
  return (nowMs - toMillis(nowPlaying.startedAt)) / 1000 > (nowPlaying.durationSec || 0) + OVERDUE_SEC
}

// Someone asked to skip this play of the current song (made after it started).
// `group` needs nowPlaying and skipRequest.
export function skipAsked(group) {
  const np = group?.nowPlaying
  const req = group?.skipRequest
  if (!np || !req || req.videoId !== np.videoId || req.at == null || np.startedAt == null) return false
  return toMillis(req.at) >= toMillis(np.startedAt)
}
// ...and the page keeping the room going hasn't done it in this long (a live one
// takes about a second). claimOk() in firestore.rules allows it a second earlier.
export const SKIP_STUCK_MS = 3_000
export function skipIgnored(group, nowMs) {
  return skipAsked(group) && nowMs - toMillis(group.skipRequest.at) >= SKIP_STUCK_MS
}

// What a viewer should show as "Now playing" (or null). While a page is keeping
// the room going (live speaker claim) it is the current song. Without one (the
// page that kept it going just closed or left, or its heartbeat is late) the
// song still counts as playing until it has had time to finish: other devices
// are still playing it, and another open page picks the job up.
export const NOW_PLAYING_GRACE_SEC = 10
export function visibleNowPlaying(group, nowMs) {
  const np = group?.nowPlaying
  if (!np) return null
  if (isSpeakerOnline(group.speaker, nowMs)) return np
  const started = toMillis(np.startedAt)
  if (!Number.isFinite(started)) return np // just started: server time pending
  return (nowMs - started) / 1000 < (np.durationSec || 0) + NOW_PLAYING_GRACE_SEC ? np : null
}


// For a played song (history entry): 'playing' if it is the group's current
// song, 'queued' if it is waiting in the queue, otherwise ''.
export function historyState(song, group, queuedIds) {
  if (song.videoId && song.videoId === group?.nowPlaying?.videoId) return 'playing'
  if (queuedIds?.has(song.videoId)) return 'queued'
  return ''
}

// "2:15 PM" for a history entry; one whose server time is still pending reads "just now".
export function playedTimeLabel(h) {
  const ms = toMillis(h?.playedAt)
  if (!Number.isFinite(ms)) return t('history.justNow')
  return new Date(ms).toLocaleTimeString(intlLocale() === 'en' ? [] : intlLocale(), { hour: 'numeric', minute: '2-digit' })
}

// History shows each video once, at its latest play. `list` is newest first
// (as watchHistory delivers it); a play without a videoId is kept as is.
export function latestPlays(list) {
  const seen = new Set()
  return (list || []).filter((h) => {
    if (!h?.videoId) return true
    if (seen.has(h.videoId)) return false
    seen.add(h.videoId)
    return true
  })
}

// Who may take a song out of the queue: the person who added it, or whoever
// made the music space (the rules check the same thing).
export function canRemoveSong(song, user, ownerUid) {
  if (!user?.uid || !song) return false
  return song.addedByUid === user.uid || (!!ownerUid && ownerUid === user.uid)
}

// Seconds until each song in `songs` starts, when the first starts in `waitSec`.
export function startsIn(songs, waitSec) {
  let at = waitSec
  return songs.map((s) => {
    const mine = at
    at += s.durationSec || 0
    return mine
  })
}
