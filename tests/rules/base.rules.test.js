// @vitest-environment node
import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest'
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import {
  deleteDoc, doc, getDoc, setDoc, getDocs, collection, query, where, serverTimestamp, Timestamp, writeBatch,
} from 'firebase/firestore'
import { setup, as, seed } from './helpers.js'

let env
beforeAll(async () => { env = await setup() })
beforeEach(async () => { await env.clearFirestore() })
afterAll(async () => { await env.cleanup() })

// Doc id must equal slug: tests write to groups/g1 unless they pass another slug.
const newGroup = (uid, extra = {}) => ({
  name: 'Mix', slug: 'g1', createdBy: uid, createdAt: serverTimestamp(), nowPlaying: null, speaker: null, ...extra,
})
// Creating a space stamps rateLimits/{uid}.lastGroupAt in the same write.
function mkGroup(db, uid, path, data, { rl = true } = {}) {
  const b = writeBatch(db)
  b.set(doc(db, path), data)
  if (rl) b.set(doc(db, `rateLimits/${uid}`), { lastGroupAt: serverTimestamp() }, { merge: true })
  return b.commit()
}
const agoTs = (ms) => Timestamp.fromMillis(Date.now() - ms)

describe('groups', () => {
  it('unauthenticated can read groups', async () => {
    await seed(env, (db) => mkGroup(db, 'alice', 'groups/g1', newGroup('alice')))
    await assertSucceeds(getDoc(doc(as(env, null), 'groups/g1')))
  })
  it('unauthenticated cannot create group', async () => {
    await assertFails(setDoc(doc(as(env, null), 'groups/g1'), newGroup('alice')))
  })
  it('signed-in can create group with createdBy == uid, nowPlaying null, speaker null', async () => {
    await assertSucceeds(mkGroup(as(env, 'alice'), 'alice', 'groups/g1', newGroup('alice')))
  })
  it('create group with createdBy of someone else fails', async () => {
    await assertFails(mkGroup(as(env, 'alice'), 'alice', 'groups/g1', newGroup('bob')))
  })
  it('create group with a bad slug or a preset nowPlaying/speaker fails', async () => {
    const db = as(env, 'alice')
    await assertFails(mkGroup(db, 'alice', 'groups/g1', newGroup('alice', { slug: 'Bad Slug' })))
    await assertFails(mkGroup(db, 'alice', 'groups/g2', newGroup('alice', { slug: 'g2', nowPlaying: { videoId: 'x' } })))
    await assertFails(mkGroup(db, 'alice', 'groups/g3', newGroup('alice', { slug: 'g3', speaker: { uid: 'alice' } })))
  })
  it('create group with an extra key fails', async () => {
    await assertFails(mkGroup(as(env, 'alice'), 'alice', 'groups/g1', newGroup('alice', { admin: true })))
  })
  it('create group whose doc id differs from slug fails', async () => {
    await assertFails(mkGroup(as(env, 'alice'), 'alice', 'groups/other', newGroup('alice')))
  })
  it('create group with a client createdAt or a bad name fails; 60-char name succeeds', async () => {
    const db = as(env, 'alice')
    await assertFails(mkGroup(db, 'alice', 'groups/g1', newGroup('alice', { createdAt: Timestamp.now() })))
    await assertFails(mkGroup(db, 'alice', 'groups/g1', newGroup('alice', { name: '' })))
    await assertFails(mkGroup(db, 'alice', 'groups/g1', newGroup('alice', { name: 'x'.repeat(61) })))
    await assertSucceeds(mkGroup(db, 'alice', 'groups/g1', newGroup('alice', { name: 'x'.repeat(60) })))
  })
})

describe('groups: one new music space a minute', () => {
  it('creating without stamping the rate limit fails', async () => {
    await assertFails(mkGroup(as(env, 'alice'), 'alice', 'groups/g1', newGroup('alice'), { rl: false }))
  })
  it('a second space within 60 s fails; after 60 s it works', async () => {
    const db = as(env, 'alice')
    await assertSucceeds(mkGroup(db, 'alice', 'groups/g1', newGroup('alice')))
    await assertFails(mkGroup(db, 'alice', 'groups/g2', newGroup('alice', { slug: 'g2' })))
    await seed(env, (sdb) => setDoc(doc(sdb, 'rateLimits/alice'), { lastGroupAt: agoTs(61_000) }))
    await assertSucceeds(mkGroup(db, 'alice', 'groups/g2', newGroup('alice', { slug: 'g2' })))
  })
  it('the stamp must be server time, and cannot be dropped', async () => {
    const db = as(env, 'alice')
    await assertFails(setDoc(doc(db, 'rateLimits/alice'), { lastGroupAt: Timestamp.now() }, { merge: true }))
    await seed(env, (sdb) => setDoc(doc(sdb, 'rateLimits/alice'), { lastGroupAt: agoTs(5_000) }))
    await assertFails(setDoc(doc(db, 'rateLimits/alice'), { lastAddAt: serverTimestamp() }))
  })
  it('a Thai name with a random address is fine', async () => {
    await assertSucceeds(mkGroup(as(env, 'alice'), 'alice', 'groups/x7k2pq', newGroup('alice', { name: 'ห้องเพลง', slug: 'x7k2pq' })))
  })
})

describe('domain restriction', () => {
  beforeEach(async () => {
    await seed(env, (db) => setDoc(doc(db, 'config/app'), { allowedEmailDomain: 'acme.com' }))
  })
  it('rejects other domains, accepts verified company email, rejects unverified', async () => {
    await assertFails(mkGroup(as(env, 'bob', { email: 'bob@gmail.com' }), 'bob', 'groups/g1', newGroup('bob')))
    await assertSucceeds(mkGroup(as(env, 'alice'), 'alice', 'groups/g1', newGroup('alice')))
    await assertFails(
      mkGroup(as(env, 'alice', { email_verified: false }), 'alice', 'groups/g2', newGroup('alice', { slug: 'g2' })),
    )
  })
  it('config/app is not client-writable', async () => {
    await assertFails(setDoc(doc(as(env, 'alice'), 'config/app'), { allowedEmailDomain: '' }))
  })
})

describe('domain matching is exact', () => {
  const tryCreate = (domain, email, extra = {}) =>
    seed(env, (db) => setDoc(doc(db, 'config/app'), { allowedEmailDomain: domain })).then(() =>
      mkGroup(as(env, 'u', { email, ...extra }), 'u', 'groups/g1', newGroup('u')))
  it('acme.com: lookalikes and subdomains fail, case-insensitive match succeeds', async () => {
    await assertFails(tryCreate('acme.com', 'x@acmeXcom'))
    await assertFails(tryCreate('acme.com', 'x@evil-acme.com'))
    await assertFails(tryCreate('acme.com', 'x@sub.acme.com'))
    await assertSucceeds(tryCreate('acme.com', 'Alice@ACME.com'))
  })
  it('corp.acme.com: dot is literal', async () => {
    await assertFails(tryCreate('corp.acme.com', 'x@corpXacme.com'))
    await assertSucceeds(tryCreate('corp.acme.com', 'x@corp.acme.com'))
  })
})

describe('anonymous auth', () => {
  it('anonymous token cannot create a group even without domain config', async () => {
    const db = as(env, 'anon', { firebase: { sign_in_provider: 'anonymous' } })
    await assertFails(mkGroup(db, 'anon', 'groups/g1', newGroup('anon')))
  })
})

describe('deletes', () => {
  beforeEach(async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'users/alice'), { favoritesPublic: true })
      await setDoc(doc(db, 'users/alice/favorites/v1'), { videoId: 'v1', title: 'S' })
    })
  })
  it('owner can delete a favorite; another user cannot', async () => {
    await assertFails(deleteDoc(doc(as(env, 'bob'), 'users/alice/favorites/v1')))
    await assertSucceeds(deleteDoc(doc(as(env, 'alice'), 'users/alice/favorites/v1')))
  })
  it('owner can delete own users doc; another user cannot', async () => {
    await assertFails(deleteDoc(doc(as(env, 'bob'), 'users/alice')))
    await assertSucceeds(deleteDoc(doc(as(env, 'alice'), 'users/alice')))
  })
})

describe('users and favorites', () => {
  it('users doc rejects extra keys and non-bool favoritesPublic', async () => {
    const ref = doc(as(env, 'alice'), 'users/alice')
    await assertFails(setDoc(ref, { favoritesPublic: false, admin: true }))
    await assertFails(setDoc(ref, { favoritesPublic: 'yes' }))
    await assertSucceeds(setDoc(ref, { displayName: 'A', favoritesPublic: true }))
  })
  it("own profile picture: a small image data URL only, removable; never on someone else's profile", async () => {
    const ref = doc(as(env, 'alice'), 'users/alice')
    const jpeg = 'data:image/jpeg;base64,' + 'A'.repeat(40_000)
    await assertSucceeds(setDoc(ref, { displayName: 'A', favoritesPublic: false, customPhoto: jpeg }))
    await assertSucceeds(setDoc(ref, { customPhoto: 'data:image/png;base64,AA==' }, { merge: true }))
    await assertFails(setDoc(ref, { customPhoto: 'https://evil.example/x.png' }, { merge: true }))
    await assertFails(setDoc(ref, { customPhoto: 'data:image/svg+xml;base64,AA==' }, { merge: true }))
    await assertFails(setDoc(ref, { customPhoto: 'data:image/jpeg;base64,' + 'A'.repeat(200_000) }, { merge: true }))
    await assertFails(setDoc(ref, { customPhoto: 42 }, { merge: true }))
    await assertFails(setDoc(doc(as(env, 'bob'), 'users/alice'), { customPhoto: 'data:image/png;base64,AA==' }, { merge: true }))
    await assertFails(setDoc(doc(as(env, null), 'users/alice'), { customPhoto: 'data:image/png;base64,AA==' }, { merge: true }))
    const { deleteField } = await import('firebase/firestore')
    await assertSucceeds(setDoc(ref, { customPhoto: deleteField() }, { merge: true }))
  })
  it('profiles and favorites: sensible text and pictures from Google and YouTube only', async () => {
    const db = as(env, 'alice')
    const me = (d) => setDoc(doc(db, 'users/alice'), d)
    await assertSucceeds(me({ displayName: 'A', photoURL: 'https://lh3.googleusercontent.com/a/x=s96-c' }))
    await assertSucceeds(me({ displayName: '', photoURL: '' }))
    for (const bad of [{ displayName: 'x'.repeat(201) }, { displayName: 5 }, { photoURL: 'https://evil.example/a.gif' }, { photoURL: 'https://evil.example/.googleusercontent.com/' }]) await assertFails(me(bad))
    const fav = (d) => setDoc(doc(db, 'users/alice/favorites/v1'), { videoId: 'v1', title: 'S', ...d })
    await assertSucceeds(fav({ thumbnail: 'https://i.ytimg.com/vi/x/mq.jpg', channelTitle: 'C' }))
    for (const bad of [{ title: 'x'.repeat(501) }, { channelTitle: 5 }, { thumbnail: 'https://evil.example/a.gif' }]) await assertFails(fav(bad))
  })
  it('a missing profile can be told apart from a private one', async () => {
    await seed(env, (db) => setDoc(doc(db, 'users/alice'), { favoritesPublic: false }))
    await assertSucceeds(getDoc(doc(as(env, null), 'users/nobody')))
    await assertFails(getDoc(doc(as(env, null), 'users/alice')))
    await assertFails(getDocs(collection(as(env, 'bob'), 'users')))
  })
  it('favoritesUpdatedAt must be server time when it changes', async () => {
    const ref = doc(as(env, 'alice'), 'users/alice')
    const future = Timestamp.fromMillis(Date.now() + 365 * 24 * 3600 * 1000)
    await assertFails(setDoc(ref, { displayName: 'A', favoritesPublic: true, favoritesUpdatedAt: future }))
    await assertSucceeds(setDoc(ref, { displayName: 'A', favoritesPublic: true, favoritesUpdatedAt: serverTimestamp() }))
    await assertFails(setDoc(ref, { favoritesUpdatedAt: future }, { merge: true }))
    await assertFails(setDoc(ref, { favoritesUpdatedAt: agoTs(60000) }, { merge: true }))
    // Other fields can change while favoritesUpdatedAt stays as it is.
    await assertSucceeds(setDoc(ref, { displayName: 'B' }, { merge: true }))
    await assertSucceeds(setDoc(ref, { favoritesUpdatedAt: serverTimestamp() }, { merge: true }))
  })
  it('favorite rejects extra keys and mismatched videoId', async () => {
    const db = as(env, 'alice')
    await assertFails(setDoc(doc(db, 'users/alice/favorites/v1'), { videoId: 'v1', extra: 1 }))
    await assertFails(setDoc(doc(db, 'users/alice/favorites/v1'), { videoId: 'other', title: 'S' }))
  })
  it('user can write own users/{uid}, not another\'s', async () => {
    await assertSucceeds(setDoc(doc(as(env, 'alice'), 'users/alice'), { favoritesPublic: false }))
    await assertFails(setDoc(doc(as(env, 'bob'), 'users/alice'), { favoritesPublic: true }))
  })
  it('favorites: owner reads private; others fail; others read when favoritesPublic true', async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'users/alice'), { favoritesPublic: false })
      await setDoc(doc(db, 'users/alice/favorites/v1'), { videoId: 'v1', title: 'Song' })
    })
    await assertSucceeds(getDoc(doc(as(env, 'alice'), 'users/alice/favorites/v1')))
    await assertFails(getDoc(doc(as(env, 'bob'), 'users/alice/favorites/v1')))
    await seed(env, (db) => setDoc(doc(db, 'users/alice'), { favoritesPublic: true }))
    await assertSucceeds(getDoc(doc(as(env, 'bob'), 'users/alice/favorites/v1')))
    await assertSucceeds(getDoc(doc(as(env, null), 'users/alice/favorites/v1')))
  })
  it('owner can write own favorites, others cannot', async () => {
    await assertSucceeds(setDoc(doc(as(env, 'alice'), 'users/alice/favorites/v1'), { videoId: 'v1', title: 'S' }))
    await assertFails(setDoc(doc(as(env, 'bob'), 'users/alice/favorites/v2'), { videoId: 'v2', title: 'S' }))
  })
  it('switching favoritesPublic true->false blocks other readers immediately', async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'users/alice'), { favoritesPublic: true })
      await setDoc(doc(db, 'users/alice/favorites/v1'), { videoId: 'v1', title: 'Song' })
    })
    await assertSucceeds(getDoc(doc(as(env, 'bob'), 'users/alice/favorites/v1')))
    await assertSucceeds(setDoc(doc(as(env, 'alice'), 'users/alice'), { favoritesPublic: false }))
    await assertFails(getDoc(doc(as(env, 'bob'), 'users/alice/favorites/v1')))
  })
  it('query users where favoritesPublic==true does not return alice after the switch', async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'users/alice'), { favoritesPublic: true })
      await setDoc(doc(db, 'users/carol'), { favoritesPublic: true })
    })
    const q = query(collection(as(env, 'bob'), 'users'), where('favoritesPublic', '==', true))
    let snap = await assertSucceeds(getDocs(q))
    if (!snap.docs.map((d) => d.id).includes('alice')) throw new Error('alice should be listed while public')
    await assertSucceeds(setDoc(doc(as(env, 'alice'), 'users/alice'), { favoritesPublic: false }))
    snap = await assertSucceeds(getDocs(q))
    const ids = snap.docs.map((d) => d.id)
    if (ids.includes('alice') || !ids.includes('carol')) throw new Error(`unexpected ids: ${ids}`)
  })
})

describe('rateLimits cannot be reset by dropping fields', () => {
  it('setDoc(ref, {}) over an existing doc fails', async () => {
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastVoteAt: agoTs(100) }))
    await assertFails(setDoc(doc(as(env, 'alice'), 'rateLimits/alice'), {}))
  })
  it('non-merge write omitting an existing field fails', async () => {
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastVoteAt: agoTs(100) }))
    await assertFails(setDoc(doc(as(env, 'alice'), 'rateLimits/alice'), { lastAddAt: serverTimestamp() }))
  })
})

describe('rateLimits', () => {
  it('owner can set lastVoteAt == request.time', async () => {
    await assertSucceeds(
      setDoc(doc(as(env, 'alice'), 'rateLimits/alice'), { lastVoteAt: serverTimestamp() }, { merge: true }),
    )
  })
  it('setting lastVoteAt to a client time fails', async () => {
    await assertFails(
      setDoc(doc(as(env, 'alice'), 'rateLimits/alice'), { lastVoteAt: Timestamp.now() }, { merge: true }),
    )
  })
  it('others cannot read or write rateLimits/{uid}', async () => {
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastVoteAt: agoTs(60000) }))
    await assertFails(getDoc(doc(as(env, 'bob'), 'rateLimits/alice')))
    await assertFails(setDoc(doc(as(env, 'bob'), 'rateLimits/alice'), { lastVoteAt: serverTimestamp() }, { merge: true }))
    await assertSucceeds(getDoc(doc(as(env, 'alice'), 'rateLimits/alice')))
  })
  it('vote again within 2 s fails; after 2 s succeeds', async () => {
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastVoteAt: agoTs(500) }))
    const ref = doc(as(env, 'alice'), 'rateLimits/alice')
    await assertFails(setDoc(ref, { lastVoteAt: serverTimestamp() }, { merge: true }))
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastVoteAt: agoTs(3000) }))
    await assertSucceeds(setDoc(ref, { lastVoteAt: serverTimestamp() }, { merge: true }))
  })
  it('add again within 10 s fails; after 10 s succeeds', async () => {
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastAddAt: agoTs(5000) }))
    const ref = doc(as(env, 'alice'), 'rateLimits/alice')
    await assertFails(setDoc(ref, { lastAddAt: serverTimestamp() }, { merge: true }))
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastAddAt: agoTs(11000) }))
    await assertSucceeds(setDoc(ref, { lastAddAt: serverTimestamp() }, { merge: true }))
  })
  it('writing only lastAddAt leaves a recent lastVoteAt unchanged and allowed', async () => {
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastVoteAt: agoTs(100) }))
    await assertSucceeds(
      setDoc(doc(as(env, 'alice'), 'rateLimits/alice'), { lastAddAt: serverTimestamp() }, { merge: true }),
    )
  })
  it('lastAddKey / lastVoteKey must be short strings', async () => {
    const ref = doc(as(env, 'alice'), 'rateLimits/alice')
    await assertFails(setDoc(ref, { lastAddAt: serverTimestamp(), lastAddKey: 5 }, { merge: true }))
    await assertFails(setDoc(ref, { lastVoteAt: serverTimestamp(), lastVoteKey: 'x'.repeat(201) }, { merge: true }))
    await assertSucceeds(setDoc(ref, { lastVoteAt: serverTimestamp(), lastVoteKey: 'g1/dQw4w9WgXcQ' }, { merge: true }))
  })
  it('rejects unknown fields and backdating an existing field', async () => {
    const ref = doc(as(env, 'alice'), 'rateLimits/alice')
    await assertFails(setDoc(ref, { other: 1 }, { merge: true }))
    await seed(env, (db) => setDoc(doc(db, 'rateLimits/alice'), { lastVoteAt: agoTs(60000) }))
    await assertFails(setDoc(ref, { lastVoteAt: agoTs(120000) }, { merge: true }))
  })
})
