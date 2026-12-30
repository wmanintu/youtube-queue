// Used by .github/workflows/deploy.yml: does the live YouTube key work from the live site?
// Looks one song up (1 of the day's 10,000 units) and says why if YouTube refuses. Never prints
// the key. Only warns: the rest of the app works without search.
import { readFileSync } from 'node:fs'

const env = readFileSync('.env', 'utf8')
const key = /^VITE_YT_API_KEY=["']?([^"'\s]+)/m.exec(env)?.[1] ?? ''
const sites = [`https://${process.env.PROJECT}.firebaseapp.com/`, `https://${process.env.PROJECT}.web.app/`]
const params = { part: 'snippet,contentDetails,status', id: 'dQw4w9WgXcQ', key }

let refused = 0
for (const site of sites) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams(params)}`, { headers: { Referer: site } })
  const body = await res.json().catch(() => ({}))
  if (res.ok) {
    console.log(`::notice::YouTube key from ${site}: works`)
    continue
  }
  refused++
  const reason = body.error?.details?.find((d) => d.reason)?.reason ?? body.error?.errors?.[0]?.reason ?? 'unknown'
  const message = String(body.error?.message ?? '').replaceAll(key || '\0', '***').replace(/\s+/g, ' ').slice(0, 300)
  console.log(`::warning::YouTube key from ${site}: refused, ${res.status} ${reason}. ${message}`)
}

// Without lookups the app asks the YouTube player instead, but it still needs search.
if (refused) {
  const q = new URLSearchParams({ part: 'snippet', q: 'kanye', type: 'video', videoEmbeddable: 'true', maxResults: '10', key })
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${q}`, { headers: { Referer: sites[0] } })
  const body = await res.json().catch(() => ({}))
  if (res.ok) console.log(`::notice::YouTube search: works, ${body.items?.length ?? 0} found`)
  else console.log(`::warning::YouTube search: refused, ${res.status} ${body.error?.errors?.[0]?.reason ?? 'unknown'}`)
}
