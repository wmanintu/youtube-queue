// @vitest-environment node
// Runs the real speaker service (src/services/speaker.js) against the emulator +
// firestore.rules. src/firebase.js is mocked so `db` is whichever rules-test
// context the test picked (the service reads it at call time).
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore'
import { setup, as, seed } from './helpers.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/firebase.js', () => ({
  get db() { return h.db },
}))

import {
  claimSpeaker, watchClaim, advance, cleanupHistory, reanchor, resumeDecision, shouldSkipOnError, __resetForTests,
} from '../../src/services/speaker.js'

let env
beforeAll(async () => { env = await setup() })
afterAll(async () => { await env.cleanup() })

const G = 'g1'
const A = 'aaaaaaaaaaa'
const B = 'bbbbbbbbbbb'
const ago = (ms) => Timestamp.fromMillis(Date.now() - ms)
const asUser = (uid) => { h.db = as(env, uid); return h.db }

async function read(path) {
  let d
  await seed(env, async (db) => { d = await getDoc(doc(db, path)) })
  return d.exists() ? d.data() : null
}
async function list(path) {
  let s
  await seed(env, async (db) => { s = await getDocs(collection(db, path)) })
  return s.docs.map((d) => ({ id: d.id, ...d.data() }))
}
const seedGroup = (speaker, nowPlaying = null) => seed(env, (db) => setDoc(doc(db, `groups/${G}`), {
  name: 'Mix', slug: G, createdBy: 'sam', createdAt: Timestamp.now(), nowPlaying, speaker,
}))
const seedSong = (id, pos, extra = {}) => seed(env, (db) => setDoc(doc(db, `groups/${G}/queue/${id}`), {
  videoId: id, title: `Song ${id}`, channelTitle: 'Chan', thumbnail: `https://i.ytimg.com/vi/${id}/mq.jpg`,
  durationSec: 200, addedByUid: 'u1', addedByName: 'Ann', addedAt: ago(60_000), entryId: `entry-${id}-xx`,
  pos, ...extra,
}))
// A 100 s song that started this long ago.
const playingFor = (ms) => ({
  videoId: A, title: 'T', thumbnail: 'https://t/x.jpg', durationSec: 100, addedByName: 'Ann', startedAt: ago(ms),
})
const aliceSpeaker = () => ({ uid: 'alice', deviceId: 'dev-alice', heartbeatAt: Timestamp.now() })

beforeEach(async () => {
  await env.clearFirestore()
  __resetForTests()
})

it('re-exports the pure helpers', () => {
  expect(resumeDecision(null, 0)).toEqual({ action: 'idle' })
  expect(shouldSkipOnError(150)).toBe(true)
})

describe('claimSpeaker', () => {
  it('claims an empty slot', async () => {
    await seedGroup(null)
    asUser('alice')
    expect(await claimSpeaker(G, 'alice', 'dev-alice')).toBe('claimed')
    const sp = (await read(`groups/${G}`)).speaker
    expect(sp).toMatchObject({ uid: 'alice', deviceId: 'dev-alice' })
    expect(sp.heartbeatAt).toBeInstanceOf(Timestamp)
  })

  it('is busy while another screen is live', async () => {
    await seedGroup({ uid: 'bob', deviceId: 'dev-bob', heartbeatAt: ago(10_000) })
    asUser('alice')
    expect(await claimSpeaker(G, 'alice', 'dev-alice')).toBe('busy')
    expect((await read(`groups/${G}`)).speaker.uid).toBe('bob')
  })

  it('is busy when the rules refuse (pre-read fooled by a fast device clock)', async () => {
    await seedGroup({ uid: 'bob', deviceId: 'dev-bob', heartbeatAt: ago(10_000) }, playingFor(50_000))
    asUser('alice')
    expect(await claimSpeaker(G, 'alice', 'dev-alice', { nowMs: Date.now() + 600_000 })).toBe('busy')
    expect((await read(`groups/${G}`)).speaker.uid).toBe('bob')
  })

  it('takes over once the heartbeat is older than 90 s', async () => {
    await seedGroup({ uid: 'bob', deviceId: 'dev-bob', heartbeatAt: ago(120_000) }, playingFor(50_000))
    asUser('alice')
    expect(await claimSpeaker(G, 'alice', 'dev-alice')).toBe('claimed')
    expect((await read(`groups/${G}`)).speaker.uid).toBe('alice')
  })

  describe('a live claim whose page left the queue standing still', () => {
    const bob = () => ({ uid: 'bob', deviceId: 'dev-bob', heartbeatAt: ago(5_000) })
    const take = (stuckDeviceId = 'dev-bob') => claimSpeaker(G, 'alice', 'dev-alice', { stuckDeviceId })

    it('is taken over when nothing is playing, and the queue then starts', async () => {
      await seedGroup(bob())
      await seedSong(A, 0)
      asUser('alice')
      expect(await take()).toBe('claimed')
      expect((await advance(G, null)).videoId).toBe(A)
    })
    it('is taken over when the song is long over', async () => {
      await seedGroup(bob(), playingFor(125_000))
      asUser('alice')
      expect(await take()).toBe('claimed')
    })
    it('is not taken over mid-song, nor just after the end; the rules refuse it too', async () => {
      for (const startedAgo of [50_000, 110_000]) {
        await seedGroup(bob(), playingFor(startedAgo))
        const db = asUser('alice')
        expect(await take()).toBe('busy')
        await expect(updateDoc(doc(db, `groups/${G}`), {
          speaker: { uid: 'alice', deviceId: 'dev-alice', heartbeatAt: serverTimestamp() },
        })).rejects.toMatchObject({ code: 'permission-denied' })
      }
    })
    it('is taken over mid-song only when a skip of this play was ignored', async () => {
      const db = asUser('alice')
      const raw = () => updateDoc(doc(db, `groups/${G}`), {
        speaker: { uid: 'alice', deviceId: 'dev-alice', heartbeatAt: serverTimestamp() },
      })
      const withSkip = async (req) => {
        await seedGroup(bob(), playingFor(50_000))
        await seed(env, (d) => updateDoc(doc(d, `groups/${G}`), { skipRequest: { byUid: 'u1', ...req } }))
      }
      for (const req of [
        { videoId: A, at: ago(0) }, // only just asked
        { videoId: B, at: ago(10_000) }, // another song
        { videoId: A, at: ago(60_000) }, // an earlier play of it
      ]) {
        await withSkip(req)
        expect(await take()).toBe('busy')
        await expect(raw()).rejects.toMatchObject({ code: 'permission-denied' })
      }
      await withSkip({ videoId: A, at: ago(10_000) })
      expect(await take()).toBe('claimed')
      expect(await advance(G, (await read(`groups/${G}`)).nowPlaying, { skipped: true })).toBeNull()
    })
    it('is not taken from a device that only just took over', async () => {
      await seedGroup(bob())
      asUser('alice')
      expect(await take('dev-older')).toBe('busy')
    })
  })

  it('same uid, another device (tab) with a live heartbeat → busy', async () => {
    await seedGroup({ uid: 'alice', deviceId: 'tab-1', heartbeatAt: ago(5_000) })
    asUser('alice')
    expect(await claimSpeaker(G, 'alice', 'tab-2')).toBe('busy')
    expect((await read(`groups/${G}`)).speaker.deviceId).toBe('tab-1')
  })

  it('the same device re-claims after a reload', async () => {
    await seedGroup({ uid: 'alice', deviceId: 'dev-alice', heartbeatAt: ago(5_000) })
    asUser('alice')
    expect(await claimSpeaker(G, 'alice', 'dev-alice')).toBe('claimed')
  })
})

describe('advance', () => {
  it('promotes the first song in queue order (lowest pos) and deletes it; then history on the next advance', async () => {
    await seedGroup(aliceSpeaker())
    await seedSong(A, 200)
    await seedSong(B, 100) // B is first even though it sorts after A by id
    asUser('alice')

    const np = await advance(G, null, { skipped: false })
    expect(np.videoId).toBe(B)
    const g = await read(`groups/${G}`)
    expect(g.nowPlaying).toMatchObject({
      videoId: B, title: `Song ${B}`, thumbnail: `https://i.ytimg.com/vi/${B}/mq.jpg`, durationSec: 200, addedByName: 'Ann',
    })
    expect(g.nowPlaying.startedAt).toBeInstanceOf(Timestamp)
    expect(await read(`groups/${G}/queue/${B}`)).toBeNull()
    expect(await list(`groups/${G}/history`)).toEqual([])

    const np2 = await advance(G, g.nowPlaying, { skipped: false })
    expect(np2.videoId).toBe(A)
    const hist = await list(`groups/${G}/history`)
    expect(hist).toHaveLength(1)
    expect(hist[0]).toMatchObject({ videoId: B, title: `Song ${B}`, addedByName: 'Ann', skipped: false })
    expect(hist[0].playedAt).toBeInstanceOf(Timestamp)
  })

  it('a stale "finished" (someone already advanced) is a no-op', async () => {
    await seedGroup(aliceSpeaker())
    await seedSong(A, 0)
    asUser('alice')
    const np = await advance(G, null, { skipped: false })
    await seedSong(B, 0)
    const again = await advance(G, null, { skipped: false }) // already playing A
    expect(again.videoId).toBe(np.videoId)
    expect(await read(`groups/${G}/queue/${B}`)).not.toBeNull()
  })

  it('on an empty queue: finished song → history (skipped), nowPlaying null', async () => {
    const playing = {
      videoId: A, title: 'Old', thumbnail: 'https://t/x.jpg', durationSec: 100, addedByName: 'Ann', startedAt: ago(50_000),
    }
    await seedGroup(aliceSpeaker(), playing)
    asUser('alice')
    expect(await advance(G, (await read(`groups/${G}`)).nowPlaying, { skipped: true })).toBeNull()
    expect((await read(`groups/${G}`)).nowPlaying).toBeNull()
    const hist = await list(`groups/${G}/history`)
    expect(hist).toHaveLength(1)
    expect(hist[0]).toMatchObject({ videoId: A, skipped: true })
  })

  it('a non-speaker cannot advance', async () => {
    await seedGroup(aliceSpeaker())
    await seedSong(A, 0)
    asUser('mallory')
    await expect(advance(G, null, { skipped: false })).rejects.toMatchObject({ code: 'permission-denied' })
  })
})

describe('cleanupHistory', () => {
  it('deletes history older than 24 h only', async () => {
    await seedGroup(aliceSpeaker())
    const hist = (playedAt) => ({ videoId: A, title: 'T', thumbnail: 'x', addedByName: 'A', playedAt, finalScore: 0, skipped: false })
    await seed(env, async (db) => {
      await setDoc(doc(db, `groups/${G}/history/old`), hist(ago(25 * 3600_000)))
      await setDoc(doc(db, `groups/${G}/history/new`), hist(ago(3600_000)))
    })
    asUser('alice')
    await cleanupHistory(G)
    expect((await list(`groups/${G}/history`)).map((d) => d.id)).toEqual(['new'])
  })
})

describe('reanchor', () => {
  it('moves startedAt back for the current song; ignores a song that already changed', async () => {
    const playing = {
      videoId: A, title: 'T', thumbnail: 'https://t/x.jpg', durationSec: 100, addedByName: 'Ann', startedAt: ago(10_000),
    }
    await seedGroup(aliceSpeaker(), playing)
    asUser('alice')
    const ms = Date.now() - 30_000
    expect(await reanchor(G, A, ms)).toBe(true)
    expect((await read(`groups/${G}`)).nowPlaying.startedAt.toMillis()).toBe(ms)
    expect(await reanchor(G, B, ms - 5000)).toBe(false)
    expect((await read(`groups/${G}`)).nowPlaying.startedAt.toMillis()).toBe(ms)
  })
})

describe('watchClaim', () => {
  it('fires onLost once when speaker.deviceId changes to another device under the same uid', async () => {
    await seedGroup(null)
    asUser('alice')
    expect(await claimSpeaker(G, 'alice', 'tab-1')).toBe('claimed')
    const onLost = vi.fn()
    let unsub
    await new Promise((resolve) => {
      unsub = watchClaim(G, 'tab-1', onLost)
      setTimeout(resolve, 500)
    })
    expect(onLost).not.toHaveBeenCalled()
    await seed(env, (db) => setDoc(doc(db, `groups/${G}`), { speaker: { uid: 'alice', deviceId: 'tab-2', heartbeatAt: Timestamp.now() } }, { merge: true }))
    await vi.waitFor(() => expect(onLost).toHaveBeenCalledTimes(1), { timeout: 5000 })
    unsub()
  })
})

describe('repeat', () => {
  const setMode = (mode) => seed(env, (db) => setDoc(doc(db, `groups/${G}`), { repeat: mode }, { merge: true }))
  const asAnon = (uid) => {
    h.db = env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore()
    return h.db
  }

  it('on: the same song starts again (history still logs the play); the queue is left alone', async () => {
    await seedGroup(aliceSpeaker())
    await seedSong(A, 0)
    await seedSong(B, 1)
    asAnon('alice') // the page moving the queue may be signed out (anonymous session)
    await advance(G, null, { skipped: false })
    await setMode('one')
    const g = await read(`groups/${G}`)
    const np = await advance(G, g.nowPlaying, { skipped: false })
    expect(np.videoId).toBe(A)
    const g2 = await read(`groups/${G}`)
    expect(g2.nowPlaying.videoId).toBe(A)
    expect(g2.nowPlaying.startedAt.toMillis()).toBeGreaterThanOrEqual(g.nowPlaying.startedAt.toMillis())
    expect((await list(`groups/${G}/queue`)).map((s) => s.id)).toEqual([B])
    expect(await list(`groups/${G}/history`)).toHaveLength(1)
  })

  it('a room still set to the old "all" repeats the current song too (nothing is put back in the queue)', async () => {
    await seedGroup(aliceSpeaker())
    await seedSong(A, 0)
    await seedSong(B, 1)
    asUser('alice')
    await advance(G, null, { skipped: false })
    await setMode('all')
    const g = await read(`groups/${G}`)
    expect((await advance(G, g.nowPlaying, { skipped: false })).videoId).toBe(A)
    expect((await list(`groups/${G}/queue`)).map((s) => s.id)).toEqual([B])
  })

  it('off: the queue goes on', async () => {
    await seedGroup(aliceSpeaker())
    await seedSong(A, 0)
    await seedSong(B, 1)
    asUser('alice')
    await advance(G, null, { skipped: false })
    await setMode('off')
    const g = await read(`groups/${G}`)
    expect((await advance(G, g.nowPlaying, { skipped: false })).videoId).toBe(B)
  })

  it('a skipped song (cannot play) is never repeated', async () => {
    await seedGroup(aliceSpeaker())
    await seedSong(A, 0)
    await seedSong(B, 1)
    asUser('alice')
    await advance(G, null, { skipped: false })
    await setMode('one')
    const g = await read(`groups/${G}`)
    expect((await advance(G, g.nowPlaying, { skipped: true })).videoId).toBe(B)
  })

  it('the page moving the queue cannot put songs back in the queue (no sign-in, no rate limit)', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing')
    await seedGroup(aliceSpeaker(), { videoId: A, title: 'x', thumbnail: 'https://i.ytimg.com/vi/a/mq.jpg', durationSec: 200, addedByName: 'Ann', startedAt: ago(1000) })
    await setMode('all')
    const entry = {
      videoId: A, title: 't', channelTitle: 'c', thumbnail: `https://i.ytimg.com/vi/${A}/mq.jpg`, durationSec: 200,
      addedByUid: 'u1', addedByName: 'Ann', addedAt: serverTimestamp(), entryId: 'entry-requeue-xxxx', pos: 1,
    }
    await assertFails(setDoc(doc(as(env, 'alice'), `groups/${G}/queue/${A}`), entry))
    await assertFails(setDoc(doc(asAnon('alice'), `groups/${G}/queue/${A}`), entry))
  })

  it('signed-in people can turn it on ("one") or off; nothing else, and not anonymously', async () => {
    const { assertFails, assertSucceeds } = await import('@firebase/rules-unit-testing')
    await seedGroup(null)
    await assertSucceeds(updateDoc(doc(as(env, 'bob'), `groups/${G}`), { repeat: 'one' }))
    await assertSucceeds(updateDoc(doc(as(env, 'bob'), `groups/${G}`), { repeat: 'off' }))
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), { repeat: 'all' }))
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), { repeat: 'forever' }))
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), { repeat: 'one', name: 'Hijacked' }))
    await assertFails(updateDoc(doc(asAnon('anon'), `groups/${G}`), { repeat: 'one' }))
    await assertFails(updateDoc(doc(as(env, null), `groups/${G}`), { repeat: 'one' }))
  })
})

describe('skip', () => {
  const playing = () => ({ videoId: A, title: 'x', thumbnail: 'https://i.ytimg.com/vi/a/mq.jpg', durationSec: 200, addedByName: 'Ann', startedAt: ago(1000) })
  const req = (over = {}) => ({ skipRequest: { videoId: A, at: serverTimestamp(), byUid: 'bob', ...over } })

  it('a signed-in person can ask to skip the song that is playing', async () => {
    const { assertSucceeds } = await import('@firebase/rules-unit-testing')
    await seedGroup(aliceSpeaker(), playing())
    await assertSucceeds(updateDoc(doc(as(env, 'bob'), `groups/${G}`), req()))
  })

  it('not signed out or anonymous, not another song, not a made-up time or someone else, nothing else with it, not when nothing plays', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing')
    await seedGroup(aliceSpeaker(), playing())
    const anon = env.authenticatedContext('anon', { firebase: { sign_in_provider: 'anonymous' } }).firestore()
    await assertFails(updateDoc(doc(anon, `groups/${G}`), req({ byUid: 'anon' })))
    await assertFails(updateDoc(doc(as(env, null), `groups/${G}`), req()))
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), req({ videoId: B })))
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), req({ at: ago(60_000) })))
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), req({ byUid: 'carol' })))
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), req({ extra: 1 })))
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), { ...req(), name: 'Hijacked' }))
    await seedGroup(aliceSpeaker(), null)
    await assertFails(updateDoc(doc(as(env, 'bob'), `groups/${G}`), req()))
  })

  it('the page keeping the room going can still move on after a skip request', async () => {
    await seedGroup(aliceSpeaker(), playing())
    await seedSong(B, 1)
    await updateDoc(doc(as(env, 'bob'), `groups/${G}`), req())
    asUser('alice')
    const g = await read(`groups/${G}`)
    const np = await advance(G, g.nowPlaying, { skipped: true })
    expect(np.videoId).toBe(B)
    const hist = await list(`groups/${G}/history`)
    expect(hist[0].skipped).toBe(true)
  })
})
