import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import en from '../../src/locales/en.js'
import th from '../../src/locales/th.js'
import { LANG_KEY, locale, setLocale, t } from '../../src/lib/i18n.js'
import { REJECT_COPY, formatViews, regionName, addErrorMessage } from '../../src/lib/youtube.js'
import LanguageMenu from '../../src/components/LanguageMenu.vue'

beforeEach(() => setLocale('en'))
afterEach(() => { setLocale('en'); localStorage.removeItem(LANG_KEY) })

describe('i18n', () => {
  it('English and Thai have the same keys, and no Thai text is left empty', () => {
    expect(Object.keys(th).sort()).toEqual(Object.keys(en).sort())
    for (const [k, v] of Object.entries(th)) expect(v, k).toBeTruthy()
  })
  it('t() fills in {params}; Thai when chosen; remembers the choice and sets <html lang>', () => {
    expect(t('group.queued', { n: 3 })).toBe('3 queued')
    setLocale('th')
    expect(locale.value).toBe('th')
    expect(t('group.queued', { n: 3 })).toBe('ในคิว 3 เพลง')
    expect(localStorage.getItem(LANG_KEY)).toBe('th')
    expect(document.documentElement.lang).toBe('th')
    setLocale('xx') // unknown: ignored
    expect(locale.value).toBe('th')
  })
  it('error copy, view counts and country names follow the language', () => {
    expect(REJECT_COPY.too_long).toBe('That song is longer than 15 minutes.')
    expect(formatViews(1234567)).toBe('1.2M views')
    expect(regionName('TH')).toBe('Thailand')
    setLocale('th')
    expect(REJECT_COPY.too_long).toBe('เพลงนี้ยาวเกิน 15 นาที')
    expect(addErrorMessage({ code: 'already_queued' })).toBe('เพลงนี้อยู่ในคิวแล้ว')
    expect(formatViews(1234567)).toContain('การดู')
    expect(regionName('TH')).toBe('ไทย')
  })
  it('the top-bar button reads EN or TH and switches the language on click', async () => {
    const w = mount(LanguageMenu)
    const b = w.find('button.language-toggle')
    expect(b.text()).toBe('EN')
    expect(w.find('i').exists()).toBe(false) // no icon, no menu
    await b.trigger('click'); await nextTick()
    expect(locale.value).toBe('th')
    expect(b.text()).toBe('TH')
    await b.trigger('click'); await nextTick()
    expect(locale.value).toBe('en')
    expect(b.text()).toBe('EN')
  })
})
