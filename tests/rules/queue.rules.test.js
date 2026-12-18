// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp,
} from 'firebase/firestore'
import { setup, as, seed } from './helpers.js'

let env
beforeAll(async () => { env = await setup() })
afterAll(async () => { await env.cleanup() })

const G = 'groups/g1'
const VID = 'dQw4w9WgXcQ'
const Q = `${G}/queue/${VID}`
// entryIds must match ^[A-Za-z0-9_-]{16,}$
const E1 = 'entry-1-aaaaaaaaaa'
const NEW = 'entry-new-aaaaaaaa'
const agoTs = (ms) => Timestamp.fromMillis(Date.now() - ms)

// The add contract from the plan (Task 4 interfaces).
const entry = (uid, extra = {}) => ({
  videoId: VID, title: 'Song', channelTitle: 'Channel', thumbnail: 'https://i.ytimg.com/vi/x/mq.jpg',
  durationSec: 200, addedByUid: uid, addedByName: 'Alice', addedAt: serverTimestamp(),
  entryId: E1, pos: Date.now(), ...extra,
})

// The rateLimits write carries lastAddKey = '<groupId>/<videoId>' of the one song added.
function add(db, uid, data, { rl = true, vid = data.videoId, key = `g1/${vid}` } = {}) {
  const b = writeBatch(db)
  b.set(doc(db, `${G}/queue/${vid}`), data)
  if (rl) b.set(doc(db, `rateLimits/${uid}`), { lastAddAt: serverTimestamp(), lastAddKey: key }, { merge: true })
  return b.commit()
}

async function readQ() {
  let s
  await seed(env, async (db) => { const d = await getDoc(doc(db, Q)); s = d.exists() ? d.data() : null })
  return s
}

beforeEach(async () => {
  await env.clearFirestore()
  await seed(env, (db) => setDoc(doc(db, G), {
    name: 'Mix', slug: 'g1', createdBy: 'sam', createdAt: Timestamp.now(), nowPlaying: null,
    speaker: { uid: 'sam', deviceId: 'd1', heartbeatAt: Timestamp.now() },
  }))
})

// Entry added 60 s ago by bob.
const seedEntry = (extra = {}) =>
  seed(env, (db) => setDoc(doc(db, Q), { ...entry('bob'), addedAt: agoTs(60000), ...extra }))

describe('queue: add', () => {
  it('anyone can read the queue', async () => {
    await seedEntry()
    await assertSucceeds(getDoc(doc(as(env, null), Q)))
  })
  it('unauthenticated cannot add', async () => {
    await assertFails(setDoc(doc(as(env, null), Q), entry('alice')))
  })
  it('signed-in can add (valid batch)', async () => {
    await assertSucceeds(add(as(env, 'alice'), 'alice', entry('alice')))
  })
  it('add without a numeric pos, or with a score field, fails', async () => {
    await assertFails(add(as(env, 'alice'), 'alice', entry('alice', { pos: 'first' })))
    const { pos, ...noPos } = entry('alice')
    await assertFails(add(as(env, 'alice'), 'alice', noPos))
    await assertFails(add(as(env, 'alice'), 'alice', entry('alice', { score: 0 })))
  })
  it('add with durationSec 901 fails; 0 fails', async () => {
    await assertFails(add(as(env, 'alice'), 'alice', entry('alice', { durationSec: 901 })))
    await assertFails(add(as(env, 'alice'), 'alice', entry('alice', { durationSec: 0 })))
  })
  it('add with addedByUid of other fails', async () => {
    await assertFails(add(as(env, 'alice'), 'alice', entry('bob')))
  })
  it('add with extra key, wrong videoId, short entryId or client addedAt fails', async () => {
    const db = as(env, 'alice')
    await assertFails(add(db, 'alice', entry('alice', { extra: 1 })))
    await assertFails(add(db, 'alice', entry('alice', { videoId: 'otherVideo1' }), { vid: VID }))
    await assertFails(add(db, 'alice', entry('alice', { entryId: '' })))
    await assertFails(add(db, 'alice', entry('alice', { entryId: 'e1' })))
    await assertFails(add(db, 'alice', entry('alice', { entryId: 'has space aaaaaaaaaa' })))
    await assertFails(add(db, 'alice', entry('alice', { addedAt: Timestamp.now() })))
  })
  it('add with a bad video id format fails', async () => {
    const db = as(env, 'alice')
    await assertFails(add(db, 'alice', entry('alice', { videoId: 'short' })))
    await assertFails(add(db, 'alice', entry('alice', { videoId: 'dQw4w9WgXc!' })))
    await assertFails(add(db, 'alice', entry('alice', { videoId: 'dQw4w9WgXcQQ' })))
  })
  it('add with oversized fields or a non-https thumbnail fails', async () => {
    const db = as(env, 'alice')
    await assertFails(add(db, 'alice', entry('alice', { title: 'x'.repeat(201) })))
    await assertFails(add(db, 'alice', entry('alice', { channelTitle: 'x'.repeat(201) })))
    await assertFails(add(db, 'alice', entry('alice', { addedByName: 'x'.repeat(81) })))
    await assertFails(add(db, 'alice', entry('alice', { thumbnail: 'https://i.ytimg.com/' + 'x'.repeat(481) })))
    await assertFails(add(db, 'alice', entry('alice', { thumbnail: 'http://i.ytimg.com/x.jpg' })))
    await assertFails(add(db, 'alice', entry('alice', { thumbnail: 'javascript:alert(1)' })))
  })
  it('add with a thumbnail not on i.ytimg.com / iN.ytimg.com fails', async () => {
    const db = as(env, 'alice')
    await assertFails(add(db, 'alice', entry('alice', { thumbnail: 'https://evil.example/x.jpg' })))
    await assertFails(add(db, 'alice', entry('alice', { thumbnail: 'https://i.ytimg.com.evil.example/x.jpg' })))
    await assertFails(add(db, 'alice', entry('alice', { thumbnail: 'https://ixytimg.com/x.jpg' })))
  })
  it('add with an iN.ytimg.com thumbnail succeeds', async () => {
    await assertSucceeds(add(as(env, 'alice'), 'alice', entry('alice', { thumbnail: 'https://i9.ytimg.com/vi/x/mq.jpg' })))
  })
  it('add at the size caps succeeds', async () => {
    await assertSucceeds(add(as(env, 'alice'), 'alice', entry('alice', {
      title: 'x'.repeat(200), channelTitle: 'x'.repeat(200), addedByName: 'x'.repeat(80),
      thumbnail: 'https://i.ytimg.com/' + 'x'.repeat(480),
    })))
  })
  it('add to a group that does not exist fails', async () => {
    const db = as(env, 'alice')
    const b = writeBatch(db)
    b.set(doc(db, `groups/nope/queue/${VID}`), entry('alice'))
    b.set(doc(db, 'rateLimits/alice'), { lastAddAt: serverTimestamp(), lastAddKey: `nope/${VID}` }, { merge: true })
    await assertFails(b.commit())
  })
  it('add without the rateLimits write in the batch fails', async () => {
    await assertFails(add(as(env, 'alice'), 'alice', entry('alice'), { rl: false }))
  })
  it('add twice the same videoId fails', async () => {
    await seedEntry()
    await assertFails(add(as(env, 'alice'), 'alice', entry('alice', { entryId: NEW })))
  })
  it('add whose lastAddKey names another song, or is missing, fails', async () => {
    const db = as(env, 'alice')
    await assertFails(add(db, 'alice', entry('alice'), { key: 'g1/otherVideo1' }))
    await assertFails(add(db, 'alice', entry('alice'), { key: `g2/${VID}` }))
    const b = writeBatch(db)
    b.set(doc(db, Q), entry('alice'))
    b.set(doc(db, 'rateLimits/alice'), { lastAddAt: serverTimestamp() }, { merge: true })
    await assertFails(b.commit())
  })
  it('one batch adding two songs fails, whichever song the key names', async () => {
    const db = as(env, 'alice')
    const OTHER = 'otherVideo1'
    for (const key of [`g1/${VID}`, `g1/${OTHER}`]) {
      const b = writeBatch(db)
      b.set(doc(db, Q), entry('alice'))
      b.set(doc(db, `${G}/queue/${OTHER}`), entry('alice', { videoId: OTHER }))
      b.set(doc(db, 'rateLimits/alice'), { lastAddAt: serverTimestamp(), lastAddKey: key }, { merge: true })
      await assertFails(b.commit())
    }
  })
  it('second add within 10 s fails (rate limit)', async () => {
    const db = as(env, 'alice')
    await assertSucceeds(add(db, 'alice', entry('alice')))
    await assertFails(add(db, 'alice', entry('alice', { videoId: 'otherVideo1' })))
  })
})

describe('queue: reorder and remove', () => {
  beforeEach(() => seedEntry())

  it('any signed-in person can move a song (change pos), even one someone else added', async () => {
    await assertSucceeds(updateDoc(doc(as(env, 'alice'), Q), { pos: 123.5 }))
    expect((await readQ()).pos).toBe(123.5)
  })
  it('signed out, or with a non-number pos, cannot move a song', async () => {
    await assertFails(updateDoc(doc(as(env, null), Q), { pos: 1 }))
    await assertFails(updateDoc(doc(as(env, 'alice'), Q), { pos: 'top' }))
  })
  it('an anonymous monitor session cannot move songs', async () => {
    const anon = as(env, 'anon1', { email: undefined, email_verified: false, firebase: { sign_in_provider: 'anonymous' } })
    await assertFails(updateDoc(doc(anon, Q), { pos: 1 }))
  })
  it('moving cannot change anything else (title, addedBy, score)', async () => {
    await assertFails(updateDoc(doc(as(env, 'alice'), Q), { pos: 1, title: 'Hacked' }))
    await assertFails(updateDoc(doc(as(env, 'bob'), Q), { title: 'Edited' }))
    await assertFails(updateDoc(doc(as(env, 'alice'), Q), { addedByUid: 'alice' }))
    await assertFails(updateDoc(doc(as(env, 'alice'), Q), { score: 5 }))
  })
  it('the person who added a song can remove it; signed out cannot', async () => {
    await assertFails(deleteDoc(doc(as(env, null), Q)))
    await assertSucceeds(deleteDoc(doc(as(env, 'bob'), Q)))
    expect(await readQ()).toBeNull()
  })
  it("someone else can't remove a song they didn't add", async () => {
    await assertFails(deleteDoc(doc(as(env, 'alice'), Q)))
    expect(await readQ()).not.toBeNull()
  })
  it("the space's creator can remove anyone's song", async () => {
    await seed(env, (db) => updateDoc(doc(db, G), { createdBy: 'carol', speaker: null }))
    await assertSucceeds(deleteDoc(doc(as(env, 'carol'), Q)))
  })
  it('the page keeping the room going (speaker) removes a song only by starting it', async () => {
    await seed(env, (db) => updateDoc(doc(db, G), { createdBy: 'carol' })) // sam is only the speaker
    const db = as(env, 'sam')
    await assertFails(deleteDoc(doc(db, Q)))
    const b = writeBatch(db)
    b.update(doc(db, G), { nowPlaying: {
      videoId: VID, title: 'Song', thumbnail: 'https://i.ytimg.com/vi/x/mq.jpg', durationSec: 200,
      addedByName: 'Alice', channelTitle: 'Channel', addedByUid: 'bob', startedAt: serverTimestamp(),
    } })
    b.delete(doc(db, Q))
    await assertSucceeds(b.commit())
    expect(await readQ()).toBeNull()
  })
  it('votes are gone: nobody can write a vote doc', async () => {
    await assertFails(setDoc(doc(as(env, 'alice'), `${Q}/votes/alice`), { value: 1, entryId: E1, votedAt: serverTimestamp() }))
  })
})


describe('queue: one song, one space per add', () => {
  it("a wildcard key can't add a song (one space per write)", async () => {
    await assertFails(add(as(env, 'alice'), 'alice', entry('alice'), { key: `*/${VID}` }))
  })
})
