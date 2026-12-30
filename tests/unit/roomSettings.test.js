import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../../src/firebase.js', () => ({ auth: {}, db: {} }))
vi.mock('../../src/services/groups.js', () => ({ isSiteOwner: vi.fn(async () => false), renameGroup: vi.fn(async () => {}), deleteGroup: vi.fn(async () => {}) }))
import RoomSettings from '../../src/components/RoomSettings.vue'
import { deleteGroup, isSiteOwner, renameGroup } from '../../src/services/groups.js'
import { useAuthStore } from '../../src/stores/auth.js'

let pinia, w
beforeEach(() => { pinia = createPinia(); setActivePinia(pinia); vi.clearAllMocks() })
afterEach(() => w?.unmount())
const show = async (uid) => {
  useAuthStore().user = uid ? { uid } : null
  w = mount(RoomSettings, { attachTo: document.body, props: { group: { id: 'g', name: 'Old', createdBy: 'maker' } }, global: { plugins: [pinia] } })
  await flushPromises()
}
const $ = (s) => document.querySelector(s)

describe('RoomSettings', () => {
  it("only the space's maker and the site's owner see it", async () => {
    await show(null); expect(w.find('button').exists()).toBe(false); w.unmount()
    await show('else'); expect(w.find('button').exists()).toBe(false); w.unmount()
    await show('maker'); expect(w.find('button').exists()).toBe(true); w.unmount()
    isSiteOwner.mockResolvedValueOnce(true)
    await show('boss'); expect(w.find('button').exists()).toBe(true)
  })

  it('renames and closes; an empty name is refused', async () => {
    await show('maker')
    await w.find('button').trigger('click'); await flushPromises()
    const type = async (v) => { $('#room-name').value = v; $('#room-name').dispatchEvent(new Event('input')); $('form').dispatchEvent(new Event('submit', { cancelable: true })); await flushPromises() }
    await type('  ')
    expect(renameGroup).not.toHaveBeenCalled()
    expect($('[role=alert]').textContent).toBe('Please enter a name.')
    await type('New')
    expect(renameGroup).toHaveBeenCalledWith('g', 'New')
    expect($('.room-settings-modal')).toBeNull()
  })

  it('a failed delete says so and stays open', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    deleteGroup.mockRejectedValueOnce(new Error('x'))
    await show('maker')
    await w.find('button').trigger('click'); await flushPromises()
    $('.delete-room').click(); await flushPromises(); $('.delete-room').click(); await flushPromises()
    expect(w.emitted('failed')).toHaveLength(1)
    expect(w.emitted('deleted')).toBeUndefined()
    expect($('[role=alert]').textContent).toContain("Couldn't delete")
  })
})
