// Position (seconds) the player should be at, using the server-time offset.
export function targetPositionSec(startedAtMs, nowMs, offsetMs) {
  return (nowMs + offsetMs - startedAtMs) / 1000
}

export function needsSeek(currentSec, targetSec, toleranceSec = 2) {
  return Math.abs(currentSec - targetSec) > toleranceSec
}

export function isPastEnd(targetSec, durationSec) {
  return targetSec >= durationSec
}
