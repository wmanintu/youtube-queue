import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const h = vi.hoisted(() => ({ toAvatar: null }))
vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/favorites.js', () => ({ setProfilePhoto: vi.fn(async () => {}) }))
vi.mock('../../src/lib/avatar.js', async (orig) => ({ ...(await orig()), fileToAvatar: (f) => h.toAvatar(f) }))

import ProfilePhotoEditor from '../../src/components/ProfilePhotoEditor.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { setProfilePhoto } from '../../src/services/favorites.js'

const DATA = 'data:image/jpeg;base64,AAAA'
let pinia, auth
beforeEach(() => {
  pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks()
  h.toAvatar = vi.fn(async () => DATA)
  auth = useAuthStore()
  auth.user = { uid: 'u1', displayName: 'Ann', photoURL: 'https://g/ann.png', customPhoto: '' }
})
const mountIt = () => mount(ProfilePhotoEditor, { global: { plugins: [pinia] } })
async function choose(w, file) {
  const input = w.find('input.photo-input')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change'); await flushPromises()
}

describe('ProfilePhotoEditor', () => {
  it('shows the Google picture until a custom one is set', () => {
    const w = mountIt()
    expect(w.find('img.profile-avatar').attributes('src')).toBe('https://g/ann.png')
    expect(w.find('button.reset-photo').exists()).toBe(false)
  })

  it('choosing an image saves a cropped picture and shows it', async () => {
    const w = mountIt()
    await choose(w, { type: 'image/png', size: 1000 })
    expect(setProfilePhoto).toHaveBeenCalledWith('u1', DATA)
    expect(auth.photo).toBe(DATA)
    expect(w.find('img.profile-avatar').attributes('src')).toBe(DATA)
    expect(w.find('.photo-saved').text()).toBe('Picture updated.')
    expect(w.find('button.reset-photo').text()).toBe('Use my Google picture')
  })

  it('a non-image file is refused without saving', async () => {
    const w = mountIt()
    await choose(w, { type: 'text/plain', size: 10 })
    expect(setProfilePhoto).not.toHaveBeenCalled()
    expect(w.find('.photo-error').text()).toContain('image file')
  })

  it('an unreadable image or a failed save shows an error', async () => {
    h.toAvatar = vi.fn(async () => { throw new Error('bad') })
    const w = mountIt()
    await choose(w, { type: 'image/png', size: 10 })
    expect(w.find('.photo-error').text()).toContain("Couldn't read that picture")
    h.toAvatar = vi.fn(async () => DATA)
    setProfilePhoto.mockRejectedValueOnce(new Error('offline'))
    await choose(w, { type: 'image/png', size: 10 })
    expect(w.find('.photo-error').text()).toContain("Couldn't save your picture")
    expect(auth.photo).toBe('https://g/ann.png')
  })

  it('"Use my Google picture" removes the custom one', async () => {
    auth.user.customPhoto = DATA
    const w = mountIt()
    await w.find('button.reset-photo').trigger('click'); await flushPromises()
    expect(setProfilePhoto).toHaveBeenCalledWith('u1', null)
    expect(auth.photo).toBe('https://g/ann.png')
  })
})
