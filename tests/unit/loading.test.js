import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'

const h = vi.hoisted(() => ({ next: null }))
vi.mock('../../src/firebase.js', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), doc: vi.fn(), orderBy: vi.fn(), query: vi.fn(), where: vi.fn(), limit: vi.fn(),
  runTransaction: vi.fn(), serverTimestamp: vi.fn(), updateDoc: vi.fn(),
  onSnapshot: vi.fn((q, opts, next) => { h.next = next; return () => {} }),
}))

import SkeletonRows from '../../src/components/SkeletonRows.vue'
import { watchGroupBySlug, watchGroups } from '../../src/services/groups.js'
import { routes } from '../../src/router.js'
import { createMemoryHistory, createRouter } from 'vue-router'

const snap = (docs, fromCache) => ({ docs, empty: !docs.length, size: docs.length, metadata: { fromCache } })
const eng = { id: 'eng', data: () => ({ name: 'Eng', slug: 'eng' }) }

describe('loading', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('no connection is not "no such space": only the server can say there is nothing', () => {
    for (const [watch, none] of [[(cb) => watchGroups(cb), []], [(cb) => watchGroupBySlug('eng', cb), null]]) {
      const cb = vi.fn()
      watch(cb)
      h.next(snap([], true))
      expect(cb).not.toHaveBeenCalled()
      h.next(snap([], false))
      expect(cb).toHaveBeenLastCalledWith(none)
      h.next(snap([eng], true)) // something this device already knows is shown
      expect(cb).toHaveBeenCalledTimes(2)
    }
  })

  it('a very slow load says so and offers a reload, where asked to', async () => {
    const page = mount(SkeletonRows, { props: { reload: true } })
    const plain = mount(SkeletonRows)
    vi.advanceTimersByTime(9_000); await nextTick()
    expect(page.find('.load-slow').exists()).toBe(false)
    vi.advanceTimersByTime(2_000); await nextTick()
    expect(page.find('.load-slow button').text()).toBe('Reload')
    expect(plain.find('.load-slow').exists()).toBe(false)
  })

  it('an unknown address has its own page', () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    expect(router.resolve('/nope/x').name).toBe('not-found')
    expect(router.resolve('/g/eng').name).toBe('mix')
  })
})
