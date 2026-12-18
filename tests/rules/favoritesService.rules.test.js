// @vitest-environment node
// Real favorites service against the emulator + firestore.rules.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, limit, orderBy, query, setDoc, where } from 'firebase/firestore'
import { setup, as, seed } from './helpers.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/firebase.js', () => ({
  get db() { return h.db },
}))

import { saveFavorite, setFavoritesPublic } from '../../src/services/favorites.js'

let env
beforeAll(async () => { env = await setup() })
afterAll(async () => { await env.cleanup() })
beforeEach(async () => {
  await env.clearFirestore()
  await seed(env, async (db) => {
    await setDoc(doc(db, 'users/a'), { displayName: 'A', photoURL: '', favoritesPublic: false })
    await setDoc(doc(db, 'users/b'), { displayName: 'B', photoURL: '', favoritesPublic: false })
  })
})

const publicProfiles = (db) =>
  getDocs(query(collection(db, 'users'), where('favoritesPublic', '==', true), orderBy('favoritesUpdatedAt', 'desc'), limit(50)))

describe('favorites visibility via the service', () => {
  it('public: B sees A in Discover and can read the list; private: both fail', async () => {
    h.db = as(env, 'a')
    await saveFavorite('a', { videoId: 'aaaaaaaaaaa', title: 'T', channelTitle: 'C', thumbnail: 'https://t/x.jpg' }, null)
    await setFavoritesPublic('a', true)

    const bDb = as(env, 'b')
    const snap = await assertSucceeds(publicProfiles(bDb))
    expect(snap.docs.map((d) => d.id)).toContain('a')
    const favs = await assertSucceeds(getDocs(collection(bDb, 'users/a/favorites')))
    expect(favs.size).toBe(1)

    h.db = as(env, 'a')
    await setFavoritesPublic('a', false)
    await assertFails(getDocs(collection(bDb, 'users/a/favorites')))
    await assertFails(getDoc(doc(bDb, 'users/a')))
    const after = await assertSucceeds(publicProfiles(bDb))
    expect(after.docs.map((d) => d.id)).not.toContain('a')

    // the owner can still read her own private list
    await assertSucceeds(getDocs(collection(as(env, 'a'), 'users/a/favorites')))
  })
})
