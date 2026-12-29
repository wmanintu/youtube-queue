// Used by .github/workflows/deploy.yml: does the live YouTube key work from the live site?
// Makes the same two requests as a search, and says why if YouTube refuses them. Never prints
// the key. Only warns: the rest of the app works without search.
import { readFileSync } from 'node:fs'

const env = readFileSync('.env', 'utf8')
const key = /^VITE_YT_API_KEY=["']?([^"'\s]+)/m.exec(env)?.[1] ?? ''
const sites = [`https://${process.env.PROJECT}.firebaseapp.com/`, `https://${process.env.PROJECT}.web.app/`]
const requests = {
  search: { part: 'snippet', q: 'kanye', type: 'video', videoEmbeddable: 'true', maxResults: '10' },
  videos: { part: 'snippet,contentDetails,status', id: 'dQw4w9WgXcQ' },
}

for (const [i, site] of sites.entries()) {
  for (const [name, params] of Object.entries(requests)) {
    if (i && name === 'search') continue // a search costs 100 of the day's 10,000 units: once is enough
    const res = await fetch(`https://www.googleapis.com/youtube/v3/${name}?${new URLSearchParams({ ...params, key })}`, { headers: { Referer: site } })
    const body = await res.json().catch(() => ({}))
    if (res.ok) {
      console.log(`::notice::YouTube ${name} from ${site}: works, ${body.items?.length ?? 0} found`)
      continue
    }
    const reason = body.error?.details?.find((d) => d.reason)?.reason ?? body.error?.errors?.[0]?.reason ?? 'unknown'
    const message = String(body.error?.message ?? '').replaceAll(key || '\0', '***').replace(/\s+/g, ' ').slice(0, 300)
    console.log(`::warning::YouTube ${name} from ${site}: refused, ${res.status} ${reason}. ${message}`)
  }
}
