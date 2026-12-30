// Used by .github/workflows/deploy.yml: does the search key work from the live site, and only from
// there? Never prints the key. Only warns: without search, songs are still added by link.
import { readFileSync } from 'node:fs'

const key = /^VITE_YT_API_KEY=["']?([^"'\s]+)/m.exec(readFileSync('.env', 'utf8'))?.[1]
if (!key) {
  console.log('::warning::No VITE_YT_API_KEY in PRODUCTION_ENV: the site takes YouTube links only, no search.')
  process.exit()
}
async function ask(endpoint, params, site) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${new URLSearchParams({ ...params, key })}`, { headers: { Referer: site } })
  const body = await res.json().catch(() => ({}))
  const why = body.error?.details?.find((d) => d.reason)?.reason ?? body.error?.errors?.[0]?.reason ?? 'unknown'
  return { ok: res.ok, why: `${res.status} ${why}`, found: body.items?.length ?? 0 }
}
const words = { part: 'snippet', q: 'kanye', type: 'video', videoEmbeddable: 'true', maxResults: '10' }
const one = { part: 'id', id: 'dQw4w9WgXcQ' }
const sites = [`https://${process.env.PROJECT}.firebaseapp.com/`, `https://${process.env.PROJECT}.web.app/`]
const [search, first, second, stranger] = await Promise.all([
  ask('search', words, sites[0]),
  ...sites.map((site) => ask('videos', one, site)),
  ask('search', words, 'https://example.com/'),
])
console.log(search.ok ? `::notice::YouTube search: works, ${search.found} found` : `::warning::YouTube search: refused, ${search.why}`)
for (const [i, r] of [first, second].entries()) {
  console.log(r.ok ? `::notice::YouTube song lengths from ${sites[i]}: work` : `::warning::YouTube song lengths from ${sites[i]}: refused, ${r.why}`)
}
// Only a "blocked" answer proves the restriction; a used-up allowance, for one, says nothing about it.
if (/BLOCKED/.test(stranger.why)) console.log(`::notice::YouTube key from another website: refused, as it should be (${stranger.why})`)
else if (stranger.ok) console.log("::warning::The YouTube key also works from other websites. Restrict it to this site's address (README, YouTube).")
else console.log(`::warning::Couldn't tell whether the YouTube key is restricted to this site: ${stranger.why}`)
