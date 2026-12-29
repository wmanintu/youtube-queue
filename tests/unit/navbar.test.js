import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class { setCustomParameters() {} },
  onAuthStateChanged: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  signInAnonymously: vi.fn(async () => ({ user: { uid: 'anon-1' } })),
  signOut: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn() }))
const gh = vi.hoisted(() => ({ cb: null, route: null, push: null }))
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  gh.route = reactive({ path: '/', params: {} })
  return {
    useRoute: () => gh.route,
    useRouter: () => ({ push: (...a) => gh.push(...a) }),
    RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : to.path"><slot /></a>' },
  }
})
vi.mock('../../src/services/groups.js', () => ({ watchGroups: vi.fn((cb) => { gh.cb = cb; return () => {} }) }))

import NavBar from '../../src/components/NavBar.vue'
import SignInPrompt from '../../src/components/SignInPrompt.vue'
import { useAuthStore } from '../../src/stores/auth.js'

const stubs = { RouterLink: { template: '<a><slot /></a>' } }
let pinia
beforeEach(() => {
  gh.route.path = '/'
  gh.route.params = {}
  gh.push = vi.fn()
  pinia = createPinia()
  setActivePinia(pinia)
})

describe('NavBar', () => {
  it('signed out shows Sign in', () => {
    useAuthStore().ready = true
    const w = mount(NavBar, { global: { plugins: [pinia], stubs } })
    expect(w.text()).toContain('Sign in')
    // No app name, breadcrumb or room dropdown: just Home.
    expect(w.text()).not.toContain('Office Mix')
    expect(w.find('.home-link').text()).toBe('Home')
    expect(w.find('.home-link').attributes('href')).toBe('/')
    expect(w.find('select').exists()).toBe(false)
    expect(w.find('.breadcrumb').exists()).toBe(false)
    expect(w.text()).not.toContain('My profile')
  })

  it('signed in shows only the avatar; its menu holds My profile and Sign out', async () => {
    const store = useAuthStore()
    store.user = { uid: 'u1', displayName: 'Ann', photoURL: 'http://x/a.png', email: 'a@b.c' }
    const w = mount(NavBar, { global: { plugins: [pinia], stubs } })
    expect(w.find('img.avatar').exists()).toBe(true)
    const trigger = w.find('.avatar-button')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(w.find('.account-menu').classes()).not.toContain('is-active')
    // Only the avatar is a button in the bar; the two actions live in its menu.
    expect(w.findAll('button').some((b) => b.text() === 'Sign out')).toBe(false)
    await trigger.trigger('click')
    expect(w.find('.account-menu').classes()).toContain('is-active')
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(w.find('.menu-profile').text()).toBe('My profile')
    expect(w.find('.menu-profile').attributes('href')).toBe('/me')
    expect(w.find('.menu-sign-out').text()).toBe('Sign out')
    // Escape closes it.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await w.vm.$nextTick()
    expect(w.find('.account-menu').classes()).not.toContain('is-active')
    expect(w.text()).not.toContain('Sign in')
  })

  it('burger toggles menu and error is dismissible', async () => {
    const store = useAuthStore()
    store.error = 'Please sign in with your company account.'
    const w = mount(NavBar, { global: { plugins: [pinia], stubs } })
    expect(w.find('.navbar-menu').classes()).not.toContain('is-active')
    await w.find('.navbar-burger').trigger('click')
    expect(w.find('.navbar-menu').classes()).toContain('is-active')
    expect(w.find('.auth-error').text()).toContain('company account')
    await w.find('.auth-error .delete').trigger('click')
    expect(w.find('.auth-error').exists()).toBe(false)
  })
})

describe('NavBar sign out', () => {
  it('Sign out closes the menu', async () => {
    const store = useAuthStore()
    store.user = { uid: 'u1', displayName: 'Ann', photoURL: '', email: 'a@b.c' }
    store.signOut = vi.fn()
    const w = mount(NavBar, { global: { plugins: [pinia], stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
    await w.find('.navbar-burger').trigger('click')
    expect(w.find('.navbar-menu').classes()).toContain('is-active')
    await w.find('.avatar-button').trigger('click')
    await w.find('.menu-sign-out').trigger('click')
    expect(store.signOut).toHaveBeenCalled()
    expect(w.find('.navbar-menu').classes()).not.toContain('is-active')
  })
})

describe('NavBar sign out failure', () => {
  it('a failing sign-out is caught and logged, not left unhandled', async () => {
    const store = useAuthStore()
    store.user = { uid: 'u1', displayName: 'Ann', photoURL: '', email: 'a@b.c' }
    const boom = new Error('offline')
    store.signOut = vi.fn(async () => { throw boom })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = mount(NavBar, { global: { plugins: [pinia], stubs } })
    await w.find('.avatar-button').trigger('click')
    await w.find('.menu-sign-out').trigger('click')
    await new Promise((r) => setTimeout(r, 0))
    expect(err).toHaveBeenCalledWith(boom)
    err.mockRestore()
  })
})

describe('SignInPrompt', () => {
  it('renders and calls signIn', async () => {
    const store = useAuthStore()
    store.signIn = vi.fn()
    const w = mount(SignInPrompt, { props: { action: 'add' }, global: { plugins: [pinia] } })
    expect(w.text()).toBe('Sign in to add')
    await w.find('button').trigger('click')
    expect(store.signIn).toHaveBeenCalled()
    expect(w.find('button').classes()).toContain('is-fullwidth')
  })

  it('compact: small, not full width', () => {
    const w = mount(SignInPrompt, { props: { action: 'add', compact: true }, global: { plugins: [pinia] } })
    expect(w.find('button').classes()).toContain('is-small')
    expect(w.find('button').classes()).not.toContain('is-fullwidth')
  })

  it('theme button switches light/dark and its label says what it will do', async () => {
    localStorage.clear()
    window.matchMedia = vi.fn(() => ({ matches: false }))
    document.documentElement.dataset.theme = 'light'
    const w = mount(NavBar, { global: { plugins: [pinia], stubs } })
    // On the right of the bar (desktop); a copy next to the menu button on phones.
    const btn = w.find('.navbar-end button.theme-toggle')
    expect(btn.attributes('aria-label')).toBe('Switch to dark theme')
    expect(w.find('.navbar-brand .theme-toggle').classes()).toContain('is-hidden-desktop')
    expect(btn.element.parentElement.classList.contains('is-hidden-touch')).toBe(true)
    await btn.trigger('click')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(w.findAll('button.theme-toggle').every((b) => b.attributes('aria-label') === 'Switch to light theme')).toBe(true)
  })

  it('the avatar uses a custom picture first', () => {
    const store = useAuthStore()
    store.user = { uid: 'u1', displayName: 'Ann', photoURL: 'http://x/a.png', customPhoto: 'data:image/jpeg;base64,AA==' }
    const w = mount(NavBar, { global: { plugins: [pinia], stubs } })
    expect(w.find('img.avatar').attributes('src')).toBe('data:image/jpeg;base64,AA==')
  })

  it('with no picture the avatar shows the first letter of the name', () => {
    const store = useAuthStore()
    store.user = { uid: 'u1', displayName: 'ann', photoURL: '' }
    const w = mount(NavBar, { global: { plugins: [pinia], stubs } })
    expect(w.find('.avatar-initial').text()).toBe('A')
  })

  it('clicking outside closes the avatar menu', async () => {
    const store = useAuthStore()
    store.user = { uid: 'u1', displayName: 'Ann', photoURL: '' }
    const w = mount(NavBar, { global: { plugins: [pinia], stubs }, attachTo: document.body })
    await w.find('.avatar-button').trigger('click')
    expect(w.find('.account-menu').classes()).toContain('is-active')
    document.body.click()
    await w.vm.$nextTick()
    expect(w.find('.account-menu').classes()).not.toContain('is-active')
    w.unmount()
  })

  it('says neither "Sign in" nor who you are until it knows', async () => {
    const w = mount(NavBar, { global: { plugins: [pinia], stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
    expect(w.find('.avatar-wait').exists()).toBe(true)
    expect(w.text()).not.toContain('Sign in')
  })
})
