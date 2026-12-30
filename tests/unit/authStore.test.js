import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const h = vi.hoisted(() => ({ cb: null, authObj: { currentUser: null } }))
vi.mock('../../src/firebase.js', () => ({ auth: h.authObj, db: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class { setCustomParameters() {} },
  onAuthStateChanged: vi.fn((_a, cb) => { h.cb = cb }),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  signInAnonymously: vi.fn(async () => ({ user: { uid: 'anon-1' } })),
  signOut: vi.fn(() => Promise.resolve()),
}))
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, c, id) => ({ path: `${c}/${id}` })),
  getDoc: vi.fn(),
  setDoc: vi.fn(() => Promise.resolve()),
}))

import { signOut, signInWithPopup, signInWithRedirect, signInAnonymously } from 'firebase/auth'
import { getDoc, setDoc } from 'firebase/firestore'

const flush = () => new Promise((r) => setTimeout(r, 0))
const fbUser = { uid: 'u1', displayName: 'Ann', photoURL: 'https://lh3.googleusercontent.com/a.png', email: 'a@b.c' }

async function freshStore() {
  vi.resetModules()
  setActivePinia(createPinia())
  const { useAuthStore } = await import('../../src/stores/auth.js')
  const s = useAuthStore()
  s.init()
  return s
}

beforeEach(() => {
  vi.clearAllMocks()
  h.authObj.currentUser = fbUser
})

describe('auth store', () => {
  it('new doc: setDoc includes favoritesPublic:false; ready true immediately', async () => {
    getDoc.mockResolvedValue({ exists: () => false })
    const s = await freshStore()
    h.cb(fbUser)
    expect(s.ready).toBe(true)
    expect(s.user.uid).toBe('u1')
    await flush()
    expect(setDoc).toHaveBeenCalledTimes(1)
    expect(setDoc.mock.calls[0][1]).toMatchObject({ favoritesPublic: false, displayName: 'Ann' })
  })

  it('existing unchanged doc: no setDoc', async () => {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ displayName: 'Ann', photoURL: 'https://lh3.googleusercontent.com/a.png', favoritesPublic: true }) })
    const s = await freshStore()
    h.cb(fbUser)
    await flush()
    expect(setDoc).not.toHaveBeenCalled()
    expect(s.user.uid).toBe('u1')
  })

  it('a saved custom picture is loaded on sign-in and wins over the Google picture', async () => {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ displayName: 'Ann', photoURL: 'https://lh3.googleusercontent.com/a.png', customPhoto: 'data:image/jpeg;base64,AA==' }) })
    const s = await freshStore()
    h.cb(fbUser)
    expect(s.photo).toBe('https://lh3.googleusercontent.com/a.png')
    await flush()
    expect(s.photo).toBe('data:image/jpeg;base64,AA==')
    expect(setDoc).not.toHaveBeenCalled() // signing in never overwrites the custom picture
  })

  it('existing doc with changed name: setDoc without favoritesPublic', async () => {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ displayName: 'Old', photoURL: 'https://lh3.googleusercontent.com/a.png' }) })
    await freshStore()
    h.cb(fbUser)
    await flush()
    expect(setDoc).toHaveBeenCalledTimes(1)
    expect(setDoc.mock.calls[0][1]).not.toHaveProperty('favoritesPublic')
  })

  it('permission-denied: signs out and sets error', async () => {
    getDoc.mockResolvedValue({ exists: () => false })
    setDoc.mockRejectedValueOnce({ code: 'permission-denied' })
    const s = await freshStore()
    h.cb(fbUser)
    await flush()
    expect(signOut).toHaveBeenCalled()
    expect(s.error).toBe('Please sign in with your company account.')
    expect(s.user).toBe(null)
    expect(s.ready).toBe(true)
  })

  it('stale upsert result is ignored', async () => {
    getDoc.mockResolvedValue({ exists: () => false })
    setDoc.mockRejectedValueOnce({ code: 'permission-denied' })
    const s = await freshStore()
    h.authObj.currentUser = { uid: 'other' }
    h.cb(fbUser)
    await flush()
    expect(signOut).not.toHaveBeenCalled()
    expect(s.error).toBe('')
  })

  it('signed out sets ready', async () => {
    const s = await freshStore()
    h.cb(null)
    expect(s.ready).toBe(true)
    expect(s.user).toBe(null)
  })

  it('signIn ignores popup-closed, surfaces other errors', async () => {
    const s = await freshStore()
    signInWithPopup.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' })
    await s.signIn()
    expect(s.error).toBe('')
    signInWithPopup.mockRejectedValueOnce({ code: 'auth/cancelled-popup-request' })
    await s.signIn()
    expect(s.error).toBe('')
    signInWithPopup.mockRejectedValueOnce({ code: 'auth/network-request-failed' })
    await s.signIn()
    expect(s.error).toMatch(/couldn't reach Google/i)
    signInWithPopup.mockRejectedValueOnce({ code: 'auth/unauthorized-domain' })
    await s.signIn()
    expect(s.error).toMatch(/isn't turned on for this web address/i)
    signInWithPopup.mockRejectedValueOnce({ code: 'auth/internal-error' })
    await s.signIn()
    expect(s.error).toBe("We couldn't sign you in (auth/internal-error). Please try again.")
    signInWithPopup.mockRejectedValueOnce(new Error('boom'))
    await s.signIn()
    expect(s.error).toBe("We couldn't sign you in. Please try again.")
    expect(signInWithRedirect).not.toHaveBeenCalled()
  })

  it('signIn uses the popup even on iOS Safari', async () => {
    const ua = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    )
    try {
      const s = await freshStore()
      signInWithPopup.mockResolvedValueOnce({})
      await s.signIn()
      expect(signInWithPopup).toHaveBeenCalledTimes(1)
      expect(signInWithRedirect).not.toHaveBeenCalled()
    } finally {
      ua.mockRestore()
    }
  })

  it.each(['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'])(
    'signIn falls back to redirect on %s',
    async (code) => {
      const s = await freshStore()
      signInWithPopup.mockRejectedValueOnce({ code })
      signInWithRedirect.mockResolvedValueOnce()
      await s.signIn()
      expect(signInWithRedirect).toHaveBeenCalledTimes(1)
      expect(signInWithRedirect.mock.calls[0][0]).toBe(h.authObj)
      expect(s.error).toBe('')
    },
  )

  it('signIn surfaces an error when the redirect fallback fails too', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const s = await freshStore()
    signInWithPopup.mockRejectedValueOnce({ code: 'auth/popup-blocked' })
    signInWithRedirect.mockRejectedValueOnce({ code: 'auth/network-request-failed' })
    await s.signIn()
    expect(s.error).toMatch(/couldn't reach Google/i)
    err.mockRestore()
  })

  it('an anonymous (monitor-only) session counts as signed out and writes no profile', async () => {
    const s = await freshStore()
    h.cb({ uid: 'anon-1', isAnonymous: true })
    await flush()
    expect(s.ready).toBe(true)
    expect(s.user).toBe(null)
    expect(getDoc).not.toHaveBeenCalled()
    expect(setDoc).not.toHaveBeenCalled()
  })

  it('speakerUid: uses the current session, or signs in anonymously when there is none', async () => {
    const s = await freshStore()
    expect(await s.speakerUid()).toBe('u1')
    expect(signInAnonymously).not.toHaveBeenCalled()
    h.authObj.currentUser = null
    expect(await s.speakerUid()).toBe('anon-1')
    expect(signInAnonymously).toHaveBeenCalledTimes(1)
  })
})
