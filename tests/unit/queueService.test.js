import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Firestore is mocked: refs are path strings, sentinels are tagged objects, and
// each writeBatch records its operations so the tests can check batch contents.
const h = vi.hoisted(() => ({ batches: [], commit: null, getDoc: null, updateDoc: null, deleteDoc: null }))
vi.mock('../../src/firebase.js', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  doc: (_db, ...segs) => segs.join('/'),
  collection: (_db, ...segs) => segs.join('/'),
  serverTimestamp: () => ({ __sentinel: 'serverTimestamp' }),
  increment: (n) => ({ __sentinel: 'increment', n }),
  writeBatch: () => {
    const b = { ops: [] }
    b.set = (ref, data, opts) => { b.ops.push(opts ? ['set', ref, data, opts] : ['set', ref, data]); return b }
    b.update = (ref, data) => { b.ops.push(['update', ref, data]); return b }
    b.delete = (ref) => { b.ops.push(['delete', ref]); return b }
    b.commit = () => h.commit(b)
    h.batches.push(b)
    return b
  },
  getDoc: (ref) => h.getDoc(ref),
  updateDoc: (ref, data) => h.updateDoc(ref, data),
  deleteDoc: (ref) => h.deleteDoc(ref),
  onSnapshot: vi.fn(), query: vi.fn(), orderBy: vi.fn(), where: vi.fn(), Timestamp: { fromMillis: (ms) => ({ ms }) },
}))

import { addSong, moveSong, removeSong, ADD_RATE_COPY, __resetForTests } from '../../src/services/queue.js'
import { REJECT_COPY } from '../../src/lib/youtube.js'

const TS = { __sentinel: 'serverTimestamp' }
const VID = 'dQw4w9WgXcQ'
const Q = `groups/g1/queue/${VID}`
const denied = () => Object.assign(new Error('denied'), { code: 'permission-denied' })

let now
beforeEach(() => {
  h.batches = []
  h.commit = vi.fn(async () => {})
  h.getDoc = vi.fn(async () => ({ exists: () => false }))
  h.updateDoc = vi.fn(async () => {})
  h.deleteDoc = vi.fn(async () => {})
  now = 1_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  __resetForTests()
})
afterEach(() => vi.restoreAllMocks())

describe('moveSong / removeSong', () => {
  it('moveSong writes only the new pos', async () => {
    await moveSong('g1', VID, 150.5)
    expect(h.updateDoc).toHaveBeenCalledWith(Q, { pos: 150.5 })
  })
  it('removeSong deletes the queue doc', async () => {
    await removeSong('g1', VID)
    expect(h.deleteDoc).toHaveBeenCalledWith(Q)
  })
})

describe('addSong', () => {
  const user = { uid: 'u1', displayName: 'Ann' }
  const video = {
    videoId: VID, title: 'Song', channelTitle: 'Chan', thumbnail: 'https://i.ytimg.com/vi/x/mq.jpg',
    durationSec: 212, embeddable: true, isLive: false,
  }

  it('batches the queue doc with the exact rule fields and the lastAddAt write', async () => {
    await addSong('g1', video, user)
    expect(h.batches).toHaveLength(1)
    const [[op, ref, data], rl] = h.batches[0].ops
    expect(op).toBe('set')
    expect(ref).toBe(Q)
    expect(Object.keys(data).sort()).toEqual(
      ['addedAt', 'addedByName', 'addedByUid', 'channelTitle', 'durationSec', 'entryId', 'pos', 'thumbnail', 'title', 'videoId'],
    )
    expect(data).toMatchObject({
      videoId: VID, title: 'Song', channelTitle: 'Chan', thumbnail: video.thumbnail, durationSec: 212,
      addedByUid: 'u1', addedByName: 'Ann', addedAt: TS, pos: 1_000_000, // add time: end of the queue
    })
    expect(data.entryId).toMatch(/^[A-Za-z0-9_-]{16,}$/)
    expect(rl).toEqual(['set', 'rateLimits/u1', { lastAddAt: TS, lastAddKey: `g1/${VID}` }, { merge: true }])
  })

  it('each add gets a fresh entryId', async () => {
    await addSong('g1', video, user)
    now += 20_000
    await addSong('g1', video, user)
    expect(h.batches[0].ops[0][2].entryId).not.toBe(h.batches[1].ops[0][2].entryId)
  })

  it('truncates long strings and falls back to the ytimg thumbnail', async () => {
    await addSong('g1', {
      ...video, title: 'T'.repeat(250), channelTitle: 'C'.repeat(300), thumbnail: undefined,
    }, { uid: 'u1', displayName: 'N'.repeat(100) })
    const data = h.batches[0].ops[0][2]
    expect(data.title).toHaveLength(200)
    expect(data.channelTitle).toHaveLength(200)
    expect(data.addedByName).toHaveLength(80)
    expect(data.thumbnail).toBe(`https://i.ytimg.com/vi/${VID}/mqdefault.jpg`)
  })

  it('entryId does not need crypto.randomUUID (getRandomValues fallback)', async () => {
    // Non-secure contexts (plain http on a LAN IP) have no crypto.randomUUID.
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true })
    try {
      await addSong('g1', video, user)
    } finally {
      delete globalThis.crypto.randomUUID // back to the prototype's
    }
    expect(h.batches[0].ops[0][2].entryId).toMatch(/^[A-Za-z0-9_-]{16,}$/)
  })

  it('a thumbnail on another host falls back to i.ytimg.com (the rules only allow iN.ytimg.com)', async () => {
    await addSong('g1', { ...video, thumbnail: 'https://example.com/a.jpg' }, user)
    now += 20_000
    await addSong('g1', { ...video, thumbnail: 'https://i9.ytimg.com/vi/x/mq.jpg' }, user)
    expect(h.batches[0].ops[0][2].thumbnail).toBe(`https://i.ytimg.com/vi/${VID}/mqdefault.jpg`)
    expect(h.batches[1].ops[0][2].thumbnail).toBe('https://i9.ytimg.com/vi/x/mq.jpg')
  })

  it('non-https or oversized thumbnails also fall back', async () => {
    await addSong('g1', { ...video, thumbnail: 'http://x/y.jpg' }, user)
    now += 20_000
    await addSong('g1', { ...video, thumbnail: 'https://x/' + 'a'.repeat(600) }, user)
    expect(h.batches[0].ops[0][2].thumbnail).toBe(`https://i.ytimg.com/vi/${VID}/mqdefault.jpg`)
    expect(h.batches[1].ops[0][2].thumbnail).toBe(`https://i.ytimg.com/vi/${VID}/mqdefault.jpg`)
  })

  it('missing display name / titles become safe strings', async () => {
    await addSong('g1', { ...video, title: undefined, channelTitle: undefined }, { uid: 'u1', displayName: null })
    const data = h.batches[0].ops[0][2]
    expect(data.title).toBe('')
    expect(data.channelTitle).toBe('')
    expect(data.addedByName).toBe('Someone')
  })

  it('permission-denied on an existing doc → already_queued copy', async () => {
    h.commit = vi.fn(async () => { throw denied() })
    h.getDoc = vi.fn(async () => ({ exists: () => true }))
    const err = await addSong('g1', video, user).catch((e) => e)
    expect(err.code).toBe('already_queued')
    expect(err.message).toBe(REJECT_COPY.already_queued)
  })

  it('permission-denied < 10 s after the last add → rate-limit copy', async () => {
    await addSong('g1', video, user)
    now += 4000
    h.commit = vi.fn(async () => { throw denied() })
    const err = await addSong('g1', { ...video, videoId: 'aaaaaaaaaaa' }, user).catch((e) => e)
    expect(err.code).toBe('rate_limited')
    expect(err.message).toBe(ADD_RATE_COPY)
    expect(ADD_RATE_COPY).toBe('You just added a song — try again in a few seconds.')
  })

  it('other permission-denied errors are rethrown unchanged', async () => {
    h.commit = vi.fn(async () => { throw denied() })
    const err = await addSong('g1', video, user).catch((e) => e)
    expect(err.code).toBe('permission-denied')
  })
})
