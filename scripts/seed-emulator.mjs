// Seeds the local Firestore emulator with two empty groups (no songs: add real
// ones from the app).
// Usage: npm run emulators (in another terminal), then npm run seed
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore'

const env = await initializeTestEnvironment({
  projectId: 'demo-office-mix',
  firestore: { host: '127.0.0.1', port: 18080 },
})

const groups = ['Engineering', 'Sales']

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore()
  await setDoc(doc(db, 'config', 'app'), { allowedEmailDomain: '' })
  for (const name of groups) {
    const slug = name.toLowerCase()
    const ref = doc(db, 'groups', slug)
    if ((await getDoc(ref)).exists()) continue // don't reset a group that is in use
    await setDoc(ref, {
      name, slug, createdBy: 'seed', createdAt: Timestamp.now(), nowPlaying: null, speaker: null,
    })
  }
})
await env.cleanup()
console.log('Seeded groups: ' + groups.join(', '))
