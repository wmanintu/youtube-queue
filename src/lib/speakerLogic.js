// Pure speaker helpers (no Firebase imports). Re-exported from services/speaker.js.
import { isPastEnd, needsSeek } from './clock.js'
import { toMillis } from './queue.js'

export const DEVICE_ID_KEY = 'officeMix.deviceId'
export const SKIP_ERROR_CODES = [100, 101, 150] // removed / not embeddable

// What a (re)started speaker does with the group's current nowPlaying.
// nowServerMs already includes the server-time offset.
export function resumeDecision(nowPlaying, nowServerMs) {
  if (!nowPlaying) return { action: 'idle' }
  const started = toMillis(nowPlaying.startedAt) // pending serverTimestamp → Infinity
  const pos = Number.isFinite(started) ? Math.max(0, (nowServerMs - started) / 1000) : 0
  if (isPastEnd(pos, nowPlaying.durationSec)) return { action: 'advance' }
  return { action: 'seek', atSec: pos }
}

export function shouldSkipOnError(code) {
  return SKIP_ERROR_CODES.includes(Number(code))
}

// After a pause / buffering / seek on the speaker: the new back-dated startedAt
// (ms) so listeners follow, or null when the player is within 2 s of startedAt.
// Kept at least 1 s before server now so the rules' startedAt <= request.time holds.
export function reanchorStartedAtMs(currentSec, nowServerMs, startedAtMs) {
  const expectedSec = (nowServerMs - startedAtMs) / 1000
  if (!needsSeek(currentSec, expectedSec)) return null
  return Math.round(Math.min(nowServerMs - currentSec * 1000, nowServerMs - 1000))
}

// RFC 4122 v4 id; works without crypto.randomUUID (non-secure contexts).
export function uuidV4(cryptoObj = globalThis.crypto) {
  if (typeof cryptoObj?.randomUUID === 'function') return cryptoObj.randomUUID()
  const b = new Uint8Array(16)
  if (typeof cryptoObj?.getRandomValues === 'function') cryptoObj.getRandomValues(b)
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

// Stable per-tab id (sessionStorage 'officeMix.deviceId'): survives a reload, but two
// tabs in one browser are different devices, so they can't both be the speaker.
export function getDeviceId(storage = globalThis.sessionStorage, cryptoObj = globalThis.crypto) {
  try {
    const existing = storage?.getItem(DEVICE_ID_KEY)
    if (existing) return existing
  } catch { /* storage blocked */ }
  const id = uuidV4(cryptoObj)
  try { storage?.setItem(DEVICE_ID_KEY, id) } catch { /* storage blocked */ }
  return id
}
