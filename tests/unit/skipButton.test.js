import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {}, rtdb: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(), signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/groups.js', () => ({ requestSkip: vi.fn(async () => {}) }))

import SkipButton from '../../src/components/SkipButton.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { requestSkip } from '../../src/services/groups.js'

let pinia
beforeEach(() => { pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks() })
const song = { videoId: 'vvvvvvvvvvv', title: 'T' }
const mountBtn = (np = song) => mount(SkipButton, { props: { groupId: 'eng', nowPlaying: np }, global: { plugins: [pinia] } })

describe('SkipButton', () => {
  it('signed in: asks to skip the song once, says "Skipping…", and resets when the song changes', async () => {
    useAuthStore().user = { uid: 'u1' }
    const w = mountBtn()
    expect(w.find('i').classes()).toContain('bi-skip-forward-fill')
    await w.find('button').trigger('click'); await flushPromises()
    expect(requestSkip).toHaveBeenCalledWith('eng', 'vvvvvvvvvvv', 'u1')
    expect(w.text()).toContain('Skipping…')
    expect(w.find('button').attributes('disabled')).toBeDefined()
    await w.setProps({ nowPlaying: { videoId: 'nnnnnnnnnnn' } })
    expect(w.text()).toBe('Skip')
    expect(w.find('button').attributes('disabled')).toBeUndefined()
  })

  it('nothing playing: disabled; signed out: not shown', () => {
    useAuthStore().user = { uid: 'u1' }
    expect(mountBtn(null).find('button').attributes('disabled')).toBeDefined()
    useAuthStore().user = null
    expect(mountBtn().find('button').exists()).toBe(false)
  })

  it('a failed request says so and can be tried again', async () => {
    useAuthStore().user = { uid: 'u1' }
    requestSkip.mockRejectedValueOnce(new Error('denied'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = mountBtn()
    await w.find('button').trigger('click'); await flushPromises()
    expect(w.find('[role="alert"]').text()).toBe("Couldn't skip. Try again.")
    expect(w.find('button').attributes('disabled')).toBeUndefined()
  })
})
