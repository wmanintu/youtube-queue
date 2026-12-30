import { defineStore } from 'pinia'
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
} from 'firebase/auth'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { auth, db } from '../firebase.js'
import { profilePhoto } from '../lib/avatar.js'
import { t } from '../lib/i18n.js'


const IGNORED_SIGN_IN_ERRORS = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request']
// The popup can't open here: sign in with a full-page redirect instead.
const REDIRECT_FALLBACK_ERRORS = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment']

// Sign-in errors with their own message; anything else shows its code.
const SIGN_IN_ERROR_KEYS = {
  'auth/unauthorized-domain': 'auth.unauthorizedDomain',
  'auth/network-request-failed': 'auth.network',
  'auth/too-many-requests': 'auth.tooMany',
  'auth/user-disabled': 'auth.disabled',
  'auth/operation-not-allowed': 'auth.providerOff',
}

export function signInErrorMessage(e) {
  const key = SIGN_IN_ERROR_KEYS[e?.code]
  if (key) return t(key)
  return typeof e?.code === 'string' ? t('auth.failedCode', { code: e.code }) : t('auth.failed')
}

const GOOGLE_PHOTO_RE = /^https:\/\/[a-z0-9-]+\.googleusercontent\.com\/.{0,900}$/

let started = false

export const useAuthStore = defineStore('auth', {
  state: () => ({ user: null, ready: false, error: '' }),
  getters: {
    isSignedIn: (s) => !!s.user,
    // The picture to show for the signed-in user: their custom one, else Google's.
    photo: (s) => profilePhoto(s.user),
  },
  actions: {
    init() {
      if (started) return
      started = true
      onAuthStateChanged(auth, (u) => {
        // An anonymous session only exists to keep a room's queue moving; for
        // everything else the person counts as signed out.
        if (!u || u.isAnonymous) {
          this.user = null
          this.ready = true
          return
        }
        this.user = {
          uid: u.uid,
          displayName: u.displayName,
          photoURL: u.photoURL,
          customPhoto: '',
          email: u.email,
        }
        this.ready = true
        this.upsertProfile(u).catch(async (e) => {
          if (auth.currentUser?.uid !== u.uid) return // stale result
          if (e?.code === 'permission-denied') {
            this.error = t('auth.wrongDomain')
            this.user = null
            try {
              await fbSignOut(auth)
            } catch (err) {
              console.error(err)
            }
          } else {
            console.error(e)
          }
        })
      })
    },
    async upsertProfile(u) {
      const ref = doc(db, 'users', u.uid)
      const snap = await getDoc(ref)
      // The rules take Google's own pictures and names up to 200 characters.
      const data = { displayName: (u.displayName || '').slice(0, 100), photoURL: GOOGLE_PHOTO_RE.test(u.photoURL || '') ? u.photoURL : '' }
      if (snap.exists()) {
        const cur = snap.data() || {}
        if (this.user?.uid === u.uid) this.user.customPhoto = cur.customPhoto || ''
        if (cur.displayName === data.displayName && cur.photoURL === data.photoURL) return
      } else {
        data.favoritesPublic = false
      }
      await setDoc(ref, data, { merge: true })
    },
    async signIn() {
      this.error = ''
      const provider = new GoogleAuthProvider()
      const hd = import.meta.env.VITE_ALLOWED_EMAIL_DOMAIN
      if (hd) provider.setCustomParameters({ hd })
      try {
        try {
          await signInWithPopup(auth, provider)
        } catch (e) {
          if (!REDIRECT_FALLBACK_ERRORS.includes(e?.code)) throw e
          await signInWithRedirect(auth, provider)
        }
      } catch (e) {
        if (IGNORED_SIGN_IN_ERRORS.includes(e?.code)) return
        console.error(e)
        this.error = signInErrorMessage(e)
      }
    },
    // The uid this device uses to run a mix as its monitor: the signed-in user,
    // or an anonymous session (no Google account needed to play music).
    async speakerUid() {
      if (auth.currentUser) return auth.currentUser.uid
      const cred = await signInAnonymously(auth)
      return cred.user.uid
    },
    async signOut() {
      await fbSignOut(auth)
    },
    // Called after the profile picture is saved or removed (see setProfilePhoto).
    setCustomPhoto(dataUrl) {
      if (this.user) this.user.customPhoto = dataUrl || ''
    },
    clearError() {
      this.error = ''
    },
  },
})
