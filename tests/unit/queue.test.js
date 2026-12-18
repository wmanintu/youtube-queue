import { describe, it, expect } from 'vitest'
import { canRemoveSong, toMillis, sortQueue, nextSong, movedPos, queuePos } from '../../src/lib/queue.js'

const s = (id, pos, addedAt = pos) => ({ id, pos, addedAt })

describe('queue order (first in, first out)', () => {
  it('plays in pos order: first added first', () => {
    expect(sortQueue([s('a', 3), s('b', 5), s('c', 1)]).map(x => x.id)).toEqual(['c', 'a', 'b'])
  })
  it('a moved song (pos changed) takes its new place regardless of when it was added', () => {
    expect(sortQueue([s('a', 10, 1), s('b', 5, 9)]).map(x => x.id)).toEqual(['b', 'a'])
  })
  it('older docs without pos fall back to addedAt', () => {
    const old = { id: 'o', addedAt: { seconds: 2, nanoseconds: 0 } }
    expect(queuePos(old)).toBe(2000)
    expect(sortQueue([s('n', 3000), old]).map(x => x.id)).toEqual(['o', 'n'])
  })
  it('does not mutate input', () => {
    const input = [s('a', 3), s('b', 1)]
    sortQueue(input)
    expect(input.map(x => x.id)).toEqual(['a', 'b'])
  })
  it('nextSong is the first or null', () => {
    expect(nextSong([])).toBeNull()
    expect(nextSong([s('a', 3), s('b', 1)]).id).toBe('b')
  })
})

describe('movedPos', () => {
  const list = [s('a', 100), s('b', 200), s('c', 300), s('d', 400)]
  const order = (i, dir) => {
    const next = list.map((x, k) => (k === i ? { ...x, pos: movedPos(list, i, dir) } : x))
    return sortQueue(next).map(x => x.id).join('')
  }
  it('moving up swaps with the song above', () => {
    expect(movedPos(list, 2, -1)).toBe(150)
    expect(order(2, -1)).toBe('acbd')
    expect(order(1, -1)).toBe('bacd') // to the top
  })
  it('moving down swaps with the song below', () => {
    expect(movedPos(list, 1, 1)).toBe(350)
    expect(order(1, 1)).toBe('acbd')
    expect(order(2, 1)).toBe('abdc') // to the bottom
  })
  it('null at the ends or out of range', () => {
    expect(movedPos(list, 0, -1)).toBeNull()
    expect(movedPos(list, 3, 1)).toBeNull()
    expect(movedPos(list, 7, -1)).toBeNull()
  })
  it('null when a neighbour has no position yet (pending add)', () => {
    const pending = [s('a', 100), { id: 'p', addedAt: null }]
    expect(movedPos(pending, 0, 1)).toBeNull()
  })
})

describe('toMillis / addedAt shapes', () => {
  it('handles each shape', () => {
    expect(toMillis(5)).toBe(5)
    expect(toMillis(new Date(7))).toBe(7)
    expect(toMillis({ toMillis: () => 9 })).toBe(9)
    expect(toMillis({ seconds: 2, nanoseconds: 3_000_000 })).toBe(2003)
    expect(toMillis(null)).toBe(Infinity)
    expect(toMillis(undefined)).toBe(Infinity)
  })
  it('sorts null addedAt after equal-pos songs with a real time', () => {
    const q = sortQueue([s('p', 1, null), s('a', 1, { seconds: 5, nanoseconds: 0 }), s('b', 1, { seconds: 1, nanoseconds: 0 })])
    expect(q.map(x => x.id)).toEqual(['b', 'a', 'p'])
  })
})

import { historyState, playedTimeLabel } from '../../src/lib/queue.js'
describe('history helpers', () => {
  it('historyState: playing, queued or free', () => {
    const g = { nowPlaying: { videoId: 'p' } }
    expect(historyState({ videoId: 'p' }, g, new Set())).toBe('playing')
    expect(historyState({ videoId: 'q' }, g, new Set(['q']))).toBe('queued')
    expect(historyState({ videoId: 'x' }, g, new Set(['q']))).toBe('')
    expect(historyState({ videoId: 'x' }, null, null)).toBe('')
  })
  it('playedTimeLabel: pending time reads "just now"', () => {
    expect(playedTimeLabel({ playedAt: null })).toBe('just now')
    expect(playedTimeLabel({ playedAt: new Date(2026, 11, 16, 14, 5).getTime() })).toMatch(/2:05/)
  })
})

import { latestPlays } from '../../src/lib/queue.js'
describe('latestPlays', () => {
  it('keeps each video once, at its newest play, in order', () => {
    const h = [
      { id: '5', videoId: 'A' }, // newest
      { id: '4', videoId: 'B' },
      { id: '3', videoId: 'A' },
      { id: '2', videoId: 'C' },
      { id: '1', videoId: 'B' },
    ]
    expect(latestPlays(h).map((x) => x.id)).toEqual(['5', '4', '2'])
  })
  it('handles empty input and plays without a video id', () => {
    expect(latestPlays(null)).toEqual([])
    expect(latestPlays([{ id: 'x' }, { id: 'y' }]).map((x) => x.id)).toEqual(['x', 'y'])
  })
})

describe('canRemoveSong', () => {
  const song = { addedByUid: 'bob' }
  it('the adder or the space creator, nobody else', () => {
    expect(canRemoveSong(song, { uid: 'bob' }, 'sam')).toBe(true)
    expect(canRemoveSong(song, { uid: 'sam' }, 'sam')).toBe(true)
    expect(canRemoveSong(song, { uid: 'eve' }, 'sam')).toBe(false)
    expect(canRemoveSong(song, null, 'sam')).toBe(false)
    expect(canRemoveSong(song, { uid: 'eve' }, '')).toBe(false)
  })
})
