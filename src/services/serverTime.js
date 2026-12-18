import { onValue, ref } from 'firebase/database'
import { rtdb } from '../firebase.js'

// Server clock minus device clock, in ms (Realtime Database's .info/serverTimeOffset).
// Returns the unsubscribe function.
export function watchServerOffset(cb) {
  return onValue(ref(rtdb, '.info/serverTimeOffset'), (snap) => cb(Number(snap.val()) || 0))
}
