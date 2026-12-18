// @vitest-environment node
// Runs the real write services (src/services/queue.js, favorites.js) against the
// emulator + firestore.rules. src/firebase.js is mocked so `db` is whichever
// rules-test context the test picked (the services read it at call time).
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore'
import { setup, as, seed } from './helpers.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/firebase.js', () => ({
  get db() { return h.db },
}))

import { addSong, moveSong, removeSong, ADD_RATE_COPY, __resetForTests } from '../../src/services/queue.js'
import { saveFavorite, removeFavorite } from '../../src/services/favorites.js'
import { REJECT_COPY } from '../../src/lib/youtube.js'
import { createGroup } from '../../src/services/groups.js'

let env
beforeAll(async () => { env = await setup() })
afterAll(async () => { await env.cleanup() })

const G = 'g1'
const VID = 'dQw4w9WgXcQ'
const Q = `groups/${G}/queue/${VID}`
const video = (id = VID, extra = {}) => ({
  videoId: id, title: 'Song', channelTitle: 'Chan', thumbnail: undefined, durationSec: 212,
  embeddable: true, isLive: false, ...extra,
})
const ago = (ms) => Timestamp.fromMillis(Date.now() - ms)

async function read(path) {
  let d
  await seed(env, async (db) => { d = await getDoc(doc(db, path)) })
  return d.exists() ? d.data() : null
}
const asUser = (uid) => { h.db = as(env, uid); return h.db }

beforeEach(async () => {
  await env.clearFirestore()
  __resetForTests()
  await seed(env, (db) => setDoc(doc(db, `groups/${G}`), {
    name: 'Mix', slug: G, createdBy: 'sam', createdAt: Timestamp.now(), nowPlaying: null, speaker: null,
  }))
})

describe('addSong against the rules', () => {
  it('adds with valid fields; a re-add → already_queued; another add < 10 s → rate limited', async () => {
    asUser('alice')
    await addSong(G, video(VID, { title: 'T'.repeat(250) }), { uid: 'alice', displayName: 'Alice' })
    const d = await read(Q)
    expect(d.title).toHaveLength(200)
    expect(d.thumbnail).toBe(`https://i.ytimg.com/vi/${VID}/mqdefault.jpg`)
    expect(typeof d.pos).toBe('number')
    expect(d.score).toBeUndefined()
    expect(d.entryId).toMatch(/^[A-Za-z0-9_-]{16,}$/)

    const dup = await addSong(G, video(), { uid: 'alice', displayName: 'Alice' }).catch((e) => e)
    expect(dup.code).toBe('already_queued')
    expect(dup.message).toBe(REJECT_COPY.already_queued)

    const fast = await addSong(G, video('aaaaaaaaaaa'), { uid: 'alice', displayName: 'Alice' }).catch((e) => e)
    expect(fast.code).toBe('rate_limited')
    expect(fast.message).toBe(ADD_RATE_COPY)
  })

  it('signed out cannot add', async () => {
    h.db = as(env, null)
    const err = await addSong(G, video(), { uid: 'nobody', displayName: 'X' }).catch((e) => e)
    expect(err.code).toBe('permission-denied')
  })
})

describe('moveSong / removeSong against the rules', () => {
  beforeEach(async () => {
    asUser('alice')
    await addSong(G, video(), { uid: 'alice', displayName: 'Alice' })
  })

  it('someone else can move the song but not remove it', async () => {
    asUser('bob')
    await moveSong(G, VID, 42.5)
    expect((await read(Q)).pos).toBe(42.5)
    expect((await removeSong(G, VID).catch((e) => e)).code).toBe('permission-denied')
    expect(await read(Q)).not.toBeNull()
  })

  it('the adder and the space creator can remove it', async () => {
    asUser('alice')
    await removeSong(G, VID)
    expect(await read(Q)).toBeNull()
    await seed(env, (db) => setDoc(doc(db, Q), { videoId: VID, addedByUid: 'alice' }))
    asUser('sam') // made the space
    await removeSong(G, VID)
    expect(await read(Q)).toBeNull()
  })

  it('signed out cannot move or remove', async () => {
    h.db = as(env, null)
    expect((await moveSong(G, VID, 1).catch((e) => e)).code).toBe('permission-denied')
    expect((await removeSong(G, VID).catch((e) => e)).code).toBe('permission-denied')
  })
})

describe('createGroup against the rules', () => {
  it('a Thai name gets a random address; a second space within a minute is refused', async () => {
    asUser('alice')
    const made = await createGroup('ห้องเพลง', { uid: 'alice' })
    expect(made.slug).toMatch(/^[a-z0-9]{6}$/)
    expect(await read(`groups/${made.slug}`)).toMatchObject({ name: 'ห้องเพลง', createdBy: 'alice' })
    expect((await read('rateLimits/alice')).lastGroupAt).toBeInstanceOf(Timestamp)
    const again = await createGroup('Design Team', { uid: 'alice' }).catch((e) => e)
    expect(again.code).toBe('rate_limited')
    expect(await read('groups/design-team')).toBeNull()
  })
  it('an English name keeps its readable address; a taken one says so', async () => {
    asUser('bob')
    expect(await createGroup('Design Team', { uid: 'bob' })).toEqual({ id: 'design-team', slug: 'design-team' })
    asUser('carol')
    expect((await createGroup('Design Team', { uid: 'carol' }).catch((e) => e)).code).toBe('name-taken')
  })
})

describe('favorites against the rules', () => {
  it('save then remove; users/{uid}.favoritesUpdatedAt is set', async () => {
    asUser('bob')
    await saveFavorite('bob', { videoId: VID, title: 'Song', channelTitle: 'Chan', thumbnail: 'https://t/x.jpg' }, G)
    const f = await read(`users/bob/favorites/${VID}`)
    expect(f).toMatchObject({ videoId: VID, title: 'Song', fromGroupId: G })
    expect((await read('users/bob')).favoritesUpdatedAt).toBeInstanceOf(Timestamp)
    await removeFavorite('bob', VID)
    expect(await read(`users/bob/favorites/${VID}`)).toBeNull()
  })

  it('cannot save into someone else’s favorites', async () => {
    asUser('mallory')
    const err = await saveFavorite('bob', { videoId: VID, title: 'S', thumbnail: '' }, G).catch((e) => e)
    expect(err.code).toBe('permission-denied')
  })
})
