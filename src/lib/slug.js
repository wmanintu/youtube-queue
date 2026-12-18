export function toSlug(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

const SLUG_MAX = 40
const ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789' // no look-alikes (l/1, o/0)

export function randomId(n = 6, rand = Math.random) {
  let s = ''
  for (let i = 0; i < n; i++) s += ID_CHARS[Math.floor(rand() * ID_CHARS.length)]
  return s
}

// The web address for a new music space (/g/<slug>). English-only names keep a
// readable slug ("Design Team" -> "design-team"). Names with other letters
// (Thai, Japanese…) or no letters at all (emoji, symbols only) keep any English part and get a short random
// ending, so "ห้องเพลง" -> "x7k2pq" and "ทีม A" -> "a-x7k2pq".
export function slugIsRandom(name) {
  const trimmed = String(name).trim()
  const otherLetters = /[^\P{L}A-Za-z]/u.test(trimmed) // e.g. Thai
  return otherLetters || toSlug(trimmed) === ''
}

export function spaceSlug(name, rand = Math.random) {
  const base = toSlug(String(name).trim())
  if (!slugIsRandom(name)) return base.slice(0, SLUG_MAX).replace(/-+$/g, '')
  const id = randomId(6, rand)
  const head = base.slice(0, SLUG_MAX - id.length - 1).replace(/-+$/g, '')
  return head ? `${head}-${id}` : id
}
