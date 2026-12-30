// @vitest-environment node
import { describe, it, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, writeBatch, serverTimestamp, Timestamp,
} from 'firebase/firestore'
import { setup, as, seed } from './helpers.js'
import { SITE_OWNER_UID } from '../../src/services/groups.js'

vi.mock('../../src/firebase.js', () => ({ db: {} }))

let env
beforeAll(async () => { env = await setup() })
afterAll(async () => { await env.cleanup() })

const G = 'groups/g1'
const VID = 'dQw4w9WgXcQ'
const Q = `${G}/queue/${VID}`
const E1 = 'entry-1-aaaaaaaaaa'
const agoTs = (ms) => Timestamp.fromMillis(Date.now() - ms)

const group = (speaker, np = null) => ({
  name: 'Mix', slug: 'g1', createdBy: 'owner', createdAt: Timestamp.now(), nowPlaying: np, speaker,
})
const seedGroup = (speaker, np) => seed(env, (db) => setDoc(doc(db, G), group(speaker, np)))
const claim = (uid, deviceId = 'dev-' + uid) =>
  updateDoc(doc(as(env, uid), G), { speaker: { uid, deviceId, heartbeatAt: serverTimestamp() } })

const nowPlaying = () => ({
  videoId: VID, title: 'Song', thumbnail: 'https://i.ytimg.com/vi/x/mq.jpg', durationSec: 200,
  addedByName: 'Alice', startedAt: serverTimestamp(),
})
// A 200 s song that started this long ago.
const playingFor = (ms) => ({ ...nowPlaying(), startedAt: agoTs(ms) })
// The queued song seeded in 'speaker writes', as nowPlaying (same title, picture, length, adder).
const queued = {
  videoId: VID, title: 'Song', channelTitle: 'C', thumbnail: 'https://t', durationSec: 200,
  addedByUid: 'alice', addedByName: 'Alice', addedAt: agoTs(60000), entryId: E1, pos: 1,
}
const fromQueue = (extra = {}) => ({
  videoId: VID, title: 'Song', thumbnail: 'https://t', durationSec: 200, addedByName: 'Alice',
  channelTitle: 'C', addedByUid: 'alice', startedAt: serverTimestamp(), ...extra,
})
// Start the queued song: nowPlaying + take it out of the queue, in one write.
function start(db, np = fromQueue(), { del = true, extra = {} } = {}) {
  const b = writeBatch(db)
  b.update(doc(db, G), { nowPlaying: np, ...extra })
  if (del) b.delete(doc(db, Q))
  return b.commit()
}
const historyEntry = (extra = {}) => ({
  videoId: VID, title: 'Song', thumbnail: 'https://i.ytimg.com/vi/x/mq.jpg', addedByName: 'Alice',
  playedAt: serverTimestamp(), skipped: false, ...extra,
})

beforeEach(async () => { await env.clearFirestore() })

describe('speaker claim', () => {
  it('claim when speaker null succeeds', async () => {
    await seedGroup(null)
    await assertSucceeds(claim('alice'))
  })
  it('claim when heartbeat 30 s old fails while a song plays', async () => {
    await seedGroup({ uid: 'sam', deviceId: 'd1', heartbeatAt: agoTs(30000) }, playingFor(100_000))
    await assertFails(claim('alice'))
  })
  it('claim when heartbeat 91 s old succeeds while a song plays', async () => {
    await seedGroup({ uid: 'sam', deviceId: 'd1', heartbeatAt: agoTs(91000) }, playingFor(100_000))
    await assertSucceeds(claim('alice'))
  })
  it('same user can re-claim while their heartbeat is fresh', async () => {
    await seedGroup({ uid: 'sam', deviceId: 'd1', heartbeatAt: agoTs(30000) })
    await assertSucceeds(claim('sam', 'd2'))
  })
  it('unauthenticated cannot claim', async () => {
    await seedGroup(null)
    await assertFails(updateDoc(doc(as(env, null), G), {
      speaker: { uid: 'x', deviceId: 'd', heartbeatAt: serverTimestamp() },
    }))
  })
  it('claim for another uid, with a client heartbeat, extra keys, or touching nowPlaying fails', async () => {
    await seedGroup(null)
    const ref = doc(as(env, 'alice'), G)
    await assertFails(updateDoc(ref, { speaker: { uid: 'bob', deviceId: 'd', heartbeatAt: serverTimestamp() } }))
    await assertFails(updateDoc(ref, { speaker: { uid: 'alice', deviceId: 'd', heartbeatAt: Timestamp.now() } }))
    await assertFails(updateDoc(ref, {
      speaker: { uid: 'alice', deviceId: 'd', heartbeatAt: serverTimestamp(), admin: true },
    }))
    await assertFails(updateDoc(ref, {
      speaker: { uid: 'alice', deviceId: 'd', heartbeatAt: serverTimestamp() }, nowPlaying: nowPlaying(),
    }))
  })
})

describe('speaker writes', () => {
  beforeEach(async () => {
    await seedGroup({ uid: 'sam', deviceId: 'd1', heartbeatAt: agoTs(10000) })
    await seed(env, async (db) => {
      await setDoc(doc(db, Q), queued)
      await setDoc(doc(db, `${G}/history/h1`), { ...historyEntry(), playedAt: Timestamp.now() })
    })
  })

  it('speaker can start the queued song, then set nowPlaying to null', async () => {
    const db = as(env, 'sam')
    await assertSucceeds(start(db))
    await assertSucceeds(updateDoc(doc(db, G), { nowPlaying: null }))
  })
  it('speaker can start the queued song with a heartbeat in the same write', async () => {
    await assertSucceeds(start(as(env, 'sam'), fromQueue(), { extra: { 'speaker.heartbeatAt': serverTimestamp() } }))
  })
  it('the same song: back-date startedAt (resume/seek) or start it again now (repeat)', async () => {
    await seed(env, (db) => updateDoc(doc(db, G), { nowPlaying: fromQueue({ startedAt: agoTs(10000) }) }))
    const ref = doc(as(env, 'sam'), G)
    await assertSucceeds(updateDoc(ref, { 'nowPlaying.startedAt': agoTs(30000) }))
    await assertSucceeds(updateDoc(ref, { nowPlaying: fromQueue() }))
  })
  it("the same song can't change anything but startedAt", async () => {
    await seed(env, (db) => updateDoc(doc(db, G), { nowPlaying: fromQueue({ startedAt: agoTs(10000) }) }))
    const ref = doc(as(env, 'sam'), G)
    await assertFails(updateDoc(ref, { 'nowPlaying.title': 'Something else' }))
    await assertFails(updateDoc(ref, { nowPlaying: fromQueue({ durationSec: 30 }) }))
  })
  it("speaker can't play a video that isn't in the queue", async () => {
    const db = as(env, 'sam')
    await assertFails(updateDoc(doc(db, G), { nowPlaying: fromQueue({ videoId: 'aaaaaaaaaaa' }) }))
    await assertFails(updateDoc(doc(db, G), { nowPlaying: nowPlaying() })) // made-up details
  })
  it("speaker can't start a queued song without taking it out of the queue", async () => {
    await assertFails(start(as(env, 'sam'), fromQueue(), { del: false }))
  })
  it("speaker can't change the queued song's details while starting it", async () => {
    const db = as(env, 'sam')
    await assertFails(start(db, fromQueue({ title: 'Hacked' })))
    await assertFails(start(db, fromQueue({ thumbnail: 'https://i.ytimg.com/vi/other/mq.jpg' })))
    await assertFails(start(db, fromQueue({ durationSec: 30 })))
    await assertFails(start(db, fromQueue({ addedByName: 'Someone else' })))
    await assertFails(start(db, fromQueue({ addedByUid: 'sam' })))
  })
  it('nowPlaying with durationSec 901, durationSec 3.5 or a future startedAt fails', async () => {
    const ref = doc(as(env, 'sam'), G)
    await assertFails(updateDoc(ref, { nowPlaying: { ...nowPlaying(), durationSec: 901 } }))
    await assertFails(updateDoc(ref, { nowPlaying: { ...nowPlaying(), durationSec: 3.5 } }))
    await assertFails(updateDoc(ref, { nowPlaying: { ...nowPlaying(), durationSec: 0 } }))
    await assertFails(updateDoc(ref, {
      nowPlaying: { ...nowPlaying(), startedAt: Timestamp.fromMillis(Date.now() + 60000) },
    }))
  })
  // Ends what's playing and logs it: the song that plays is seeded `ago` ms back.
  const playing = { videoId: VID, title: 'Song', thumbnail: 'https://i.ytimg.com/vi/x/mq.jpg', durationSec: 200, addedByName: 'Alice' }
  const seedPlaying = () => seed(env, (db) => updateDoc(doc(db, G), { nowPlaying: { ...playing, startedAt: agoTs(200_000) } }))
  function end(db, entry, np = null) {
    const b = writeBatch(db)
    b.set(doc(collection(db, `${G}/history`)), entry)
    if (np !== undefined) b.update(doc(db, G), { nowPlaying: np })
    return b.commit()
  }
  it('end-to-end advance in one batch: history + nowPlaying + heartbeat + queue delete', async () => {
    await seedPlaying()
    const db = as(env, 'sam')
    const b = writeBatch(db)
    b.set(doc(collection(db, `${G}/history`)), historyEntry())
    b.update(doc(db, G), { nowPlaying: fromQueue(), 'speaker.heartbeatAt': serverTimestamp() })
    b.delete(doc(db, Q))
    await assertSucceeds(b.commit())
  })
  it('history takes the song that was playing as it ends (also on repeat), and nothing made up', async () => {
    const db = as(env, 'sam')
    await assertFails(end(db, historyEntry())) // nothing was playing
    await seedPlaying()
    await assertFails(addDoc(collection(db, `${G}/history`), historyEntry())) // still playing
    for (const made of [{ title: 'RUDE' }, { thumbnail: 'https://evil.example/x.gif' }, { addedByName: 'Wut' }, { videoId: 'aaaaaaaaaaa' }]) {
      await assertFails(end(db, historyEntry(made)))
    }
    await assertSucceeds(end(db, historyEntry(), { ...playing, startedAt: serverTimestamp() })) // repeat
    await assertSucceeds(end(db, historyEntry({ skipped: true })))
  })
  it('speaker nowPlaying update cannot touch other group fields', async () => {
    await assertFails(updateDoc(doc(as(env, 'sam'), G), { nowPlaying: nowPlaying(), name: 'Renamed' }))
    await assertFails(updateDoc(doc(as(env, 'sam'), G), { nowPlaying: { ...nowPlaying(), extra: 1 } }))
  })
  it("speaker can't just delete a queue song (only by starting it)", async () => {
    await assertFails(deleteDoc(doc(as(env, 'sam'), Q)))
  })
  it("speaker can't delete a song while starting a different one", async () => {
    const db = as(env, 'sam')
    const b = writeBatch(db)
    b.update(doc(db, G), { nowPlaying: fromQueue({ videoId: 'aaaaaaaaaaa' }) })
    b.delete(doc(db, Q))
    await assertFails(b.commit())
  })
  it("speaker can't delete a song by back-dating it as already playing", async () => {
    const db = as(env, 'sam')
    const b = writeBatch(db)
    b.update(doc(db, G), { nowPlaying: fromQueue({ startedAt: agoTs(30000) }) })
    b.delete(doc(db, Q))
    await assertFails(b.commit())
  })
  it('a page that is not the speaker cannot remove songs by starting them', async () => {
    const db = as(env, 'eve')
    const b = writeBatch(db)
    b.update(doc(db, G), { nowPlaying: fromQueue() })
    b.delete(doc(db, Q))
    await assertFails(b.commit())
  })
  it('history from before voting was removed (with finalScore) is still valid', async () => {
    await seedPlaying()
    await assertFails(end(as(env, 'sam'), historyEntry({ finalScore: 'x' })))
    await assertSucceeds(end(as(env, 'sam'), historyEntry({ finalScore: 2 })))
  })
  it('speaker can clear history older than a day, nothing newer', async () => {
    const db = as(env, 'sam')
    await assertFails(deleteDoc(doc(db, `${G}/history/h1`)))
    await seed(env, (sdb) => setDoc(doc(sdb, `${G}/history/h1`), { ...historyEntry(), playedAt: agoTs(25 * 3600_000) }))
    await assertSucceeds(deleteDoc(doc(db, `${G}/history/h1`)))
  })
  it('history with extra keys or wrong types fails, even for the speaker', async () => {
    await seedPlaying()
    const db = as(env, 'sam')
    await assertFails(end(db, historyEntry({ extra: 1 })))
    await assertFails(end(db, historyEntry({ skipped: 'no' })))
    await assertFails(end(db, historyEntry({ playedAt: Timestamp.now() })))
    await assertFails(end(db, historyEntry({ playedAt: agoTs(60000) })))
  })
  it('speaker cannot edit history', async () => {
    await assertFails(updateDoc(doc(as(env, 'sam'), `${G}/history/h1`), { skipped: true }))
  })
  it('anyone can read history', async () => {
    await assertSucceeds(getDoc(doc(as(env, null), `${G}/history/h1`)))
  })
  it('others cannot set nowPlaying or write history (removing a queued song is allowed, see queue rules)', async () => {
    const db = as(env, 'alice')
    await assertFails(updateDoc(doc(db, G), { nowPlaying: nowPlaying() }))
    await assertFails(addDoc(collection(db, `${G}/history`), historyEntry()))
    await assertFails(deleteDoc(doc(db, `${G}/history/h1`)))
  })
  it('speaker can update own heartbeatAt', async () => {
    await assertSucceeds(updateDoc(doc(as(env, 'sam'), G), { 'speaker.heartbeatAt': serverTimestamp() }))
  })
  it('heartbeat must be request.time', async () => {
    await assertFails(updateDoc(doc(as(env, 'sam'), G), { 'speaker.heartbeatAt': Timestamp.now() }))
  })
  it('non-speaker cannot update nowPlaying or the heartbeat', async () => {
    const db = as(env, 'alice')
    await assertFails(updateDoc(doc(db, G), { nowPlaying: nowPlaying() }))
    await assertFails(updateDoc(doc(db, G), { 'speaker.heartbeatAt': serverTimestamp() }))
  })
  it("rename and delete: the space's maker or the site's owner, nobody else", async () => {
    let n = 0 // a new name each time: writing the same one changes nothing
    const rename = (db, name = `New ${++n}`) => updateDoc(doc(db, G), { name })
    for (const db of [as(env, 'sam'), as(env, null), as(env, 'owner', { firebase: { sign_in_provider: 'anonymous' } })]) {
      await assertFails(rename(db)); await assertFails(deleteDoc(doc(db, G)))
      await assertFails(deleteDoc(doc(db, `${G}/history/h1`)))
    }
    await assertFails(rename(as(env, 'owner'), '')); await assertFails(rename(as(env, 'owner'), 'x'.repeat(61)))
    await assertFails(updateDoc(doc(as(env, 'owner'), G), { name: 'New', createdBy: 'eve' }))
    await assertSucceeds(rename(as(env, 'owner')))
    await assertFails(rename(as(env, 'boss')))
    await assertSucceeds(rename(as(env, SITE_OWNER_UID))) // page and rules name the same account
    await assertFails(rename(as(env, SITE_OWNER_UID, { firebase: { sign_in_provider: 'anonymous' } })))
    await seed(env, (db) => setDoc(doc(db, 'config/app'), { adminUid: 'boss' }))
    await assertSucceeds(rename(as(env, 'boss')))
    await assertFails(rename(as(env, 'sam')))
    await assertSucceeds(deleteDoc(doc(as(env, 'boss'), Q)))
    await assertSucceeds(deleteDoc(doc(as(env, 'boss'), `${G}/history/h1`)))
    await assertSucceeds(deleteDoc(doc(as(env, 'owner'), G)))
  })
})

// The monitor needs no Google account: an anonymous session may act as speaker
// (and only as speaker). Its email claims are absent, as for a real anonymous token.
const anonDb = (uid) => as(env, uid, { email: undefined, email_verified: false, firebase: { sign_in_provider: 'anonymous' } })

describe('anonymous monitor (speaker only)', () => {
  it('can claim, heartbeat, set nowPlaying and write history', async () => {
    await seedGroup(null)
    const db = anonDb('anon1')
    await assertSucceeds(updateDoc(doc(db, G), { speaker: { uid: 'anon1', deviceId: 'd', heartbeatAt: serverTimestamp() } }))
    await seed(env, (sdb) => setDoc(doc(sdb, Q), queued))
    await assertSucceeds(start(db, fromQueue(), { extra: { 'speaker.heartbeatAt': serverTimestamp() } }))
    const b = writeBatch(db)
    b.set(doc(collection(db, `${G}/history`)), historyEntry({ thumbnail: 'https://t' }))
    b.update(doc(db, G), { nowPlaying: null })
    await assertSucceeds(b.commit())
  })

  it('can claim even when sign-in is limited to a company domain', async () => {
    await seed(env, (db) => setDoc(doc(db, 'config/app'), { allowedEmailDomain: 'acme.com' }))
    await seedGroup(null)
    const db = anonDb('anon1')
    await assertSucceeds(updateDoc(doc(db, G), { speaker: { uid: 'anon1', deviceId: 'd', heartbeatAt: serverTimestamp() } }))
  })

  it('cannot take over a live speaker while a song plays', async () => {
    await seedGroup({ uid: 'sam', deviceId: 'd1', heartbeatAt: agoTs(30000) }, playingFor(100_000))
    const db = anonDb('anon1')
    await assertFails(updateDoc(doc(db, G), { speaker: { uid: 'anon1', deviceId: 'd', heartbeatAt: serverTimestamp() } }))
  })

  it('cannot add songs, vote or touch rate limits', async () => {
    await seedGroup(null)
    const db = anonDb('anon1')
    await assertFails(setDoc(doc(db, 'rateLimits/anon1'), { lastAddAt: serverTimestamp() }))
    await assertFails(setDoc(doc(db, `${Q}/votes/anon1`), { value: 1, entryId: E1, votedAt: serverTimestamp() }))
    await assertFails(setDoc(doc(db, 'users/anon1/favorites/' + VID), { title: 'x' }))
  })
})

describe('releasing the speaker slot', () => {
  it('the speaker can set speaker to null; anyone else cannot', async () => {
    await seedGroup({ uid: 'sam', deviceId: 'd1', heartbeatAt: agoTs(5000) })
    await assertFails(updateDoc(doc(as(env, 'alice'), G), { speaker: null }))
    await assertSucceeds(updateDoc(doc(as(env, 'sam'), G), { speaker: null }))
    await assertSucceeds(claim('alice'))
  })
})
