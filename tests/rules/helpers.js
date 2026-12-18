import { readFileSync } from 'node:fs'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'

export async function setup() {
  return initializeTestEnvironment({
    projectId: process.env.RULES_TEST_PROJECT || 'demo-office-mix',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  })
}

export function as(env, uid, claims) {
  if (uid == null) return env.unauthenticatedContext().firestore()
  return env
    .authenticatedContext(uid, {
      email: `${uid}@acme.com`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...claims,
    })
    .firestore()
}

export async function seed(env, fn) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore())
  })
}
