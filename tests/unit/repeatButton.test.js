import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {}, rtdb: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {}, onAuthStateChanged: vi.fn(), signInWithPopup: vi.fn(), signInWithRedirect: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
vi.mock('../../src/services/groups.js', () => ({
  setRepeat: vi.fn(async () => {}),
  isRepeatOn: (m) => !!m && m !== 'off',
}))

import RepeatButton from '../../src/components/RepeatButton.vue'
import { useAuthStore } from '../../src/stores/auth.js'
import { setRepeat } from '../../src/services/groups.js'

let pinia
beforeEach(() => { pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks() })
const mountBtn = (mode) => mount(RepeatButton, { props: { groupId: 'eng', mode }, global: { plugins: [pinia] } })

describe('RepeatButton', () => {
  it('signed in: a simple on/off for the whole room', async () => {
    useAuthStore().user = { uid: 'u1' }
    let w = mountBtn('off')
    await w.find('button').trigger('click'); await flushPromises()
    expect(setRepeat).toHaveBeenLastCalledWith('eng', true)
    w = mountBtn('one')
    await w.find('button').trigger('click'); await flushPromises()
    expect(setRepeat).toHaveBeenLastCalledWith('eng', false)
  })

  it('shows on (green, repeat-1 icon) or off; an older "all" setting counts as on', () => {
    useAuthStore().user = { uid: 'u1' }
    const off = mountBtn('off')
    expect(off.find('button').classes()).not.toContain('is-on')
    expect(off.find('button').attributes('aria-pressed')).toBe('false')
    expect(off.find('i').classes()).toContain('bi-repeat')
    expect(off.text()).toBe('Repeat')
    const on = mountBtn('one')
    expect(on.find('button').classes()).toContain('is-on')
    expect(on.find('button').attributes('aria-pressed')).toBe('true')
    expect(on.find('i').classes()).toContain('bi-repeat-1')
    expect(mountBtn('all').find('button').classes()).toContain('is-on')
  })

  it('signed out: shows the setting but cannot change it', async () => {
    const w = mountBtn('one')
    expect(w.find('button').attributes('disabled')).toBeDefined()
    expect(w.find('button').attributes('title')).toContain('Sign in to change it')
    await w.find('button').trigger('click')
    expect(setRepeat).not.toHaveBeenCalled()
  })

  it('a failed change says so on the page, not only on hover', async () => {
    useAuthStore().user = { uid: 'u1' }
    setRepeat.mockRejectedValueOnce(new Error('denied'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = mountBtn('off')
    await w.find('button').trigger('click'); await flushPromises()
    expect(w.find('[role="alert"]').text()).toBe("Couldn't change repeat.")
  })
})
