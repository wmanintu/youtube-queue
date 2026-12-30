# Office Mix Implementation Plan

> **Historical.** This is how the project was first planned, under its old name. The app has changed since: there is no YouTube search, voting or API key any more. See the [README](../../../README.md) for how it works now.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a real-time office music queue with one mix per group. The group's monitor plays the songs, anyone can listen in sync, and signed-in users add songs, vote and save favorites.

**Architecture:** A Vue 3 single-page app talks directly to Firestore; there is no server code (approach A). Each group's monitor ("speaker") browser runs the queue: it plays YouTube videos and promotes the top-scoring song. Firestore security rules enforce sign-in, one vote per user per queue entry, rate limits, and speaker-only writes. Listeners compute their playback position from `nowPlaying.startedAt` plus the server-time offset from Realtime Database's `.info/serverTimeOffset`.

**Tech Stack:** Node 20+, Vue 3 + Vite + Vue Router 4 + Pinia, Bulma 1.x (Sass), Firebase JS SDK v10+ (Auth, Firestore, Realtime Database for the clock only, Hosting), YouTube IFrame Player API + YouTube Data API v3, Vitest, `@firebase/rules-unit-testing` with the Firebase Emulator Suite (needs Java 11+), `qrcode` npm package.

**Spec:** `docs/superpowers/specs/2026-12-16-office-mix-design.md`. Read it alongside this plan.

## Global Constraints

- YouTube only. No Spotify.
- Reads are public (no sign-in): groups, queue, votes, history, and public profiles and favorites. Every write requires Google sign-in. No anonymous auth.
- Optional company-domain restriction lives in Firestore `config/app.allowedEmailDomain`. When it's set, rules require `email_verified == true` and the email ending in `@<domain>`. The `.env` value `VITE_ALLOWED_EMAIL_DOMAIN` only sets the Google `hd` hint.
- Rate limits per account: 1 vote / **2 s**, 1 add / **10 s**, enforced in rules through `rateLimits/{uid}`.
- Queue doc id = YouTube video id. Each queue doc has a random `entryId`, and a vote counts only if `vote.entryId == entry.entryId`.
- Queue order: `score desc`, then `addedAt asc`.
- Max song length is **900 s**. Reject live streams, songs that can't be embedded, songs already queued, and the song now playing.
- Auto-drop a song when `score <= -3`.
- Speaker: heartbeat every **30 s**. Takeover is allowed only when `heartbeatAt` is older than **90 s**. Only the speaker skips, advances, writes history and deletes queue docs.
- History is shown for 24 h. The speaker deletes older history docs once an hour.
- Sync: correct drift every **15 s** when the player is off by more than **2 s**.
- Search: only on an explicit Search press. `search.list` uses `type=video&videoEmbeddable=true&maxResults=10`. On `quotaExceeded`, show the copy "Search is resting for today — paste a YouTube link instead."
- Mobile-first layout. Phones get one column and a sticky "Add a song" button at the bottom.

## Review Focus

1. **The speaker reloads mid-song.** It should resume at the right position after one click, not restart the song or skip it. The test is in Task 8.
2. **Pasted links with extra parts** (`&t=30s`, `&list=…`, `m.youtube.com`, `/shorts/`, `music.youtube.com`, a trailing slash or spaces) should all resolve to the 11-character id. The test is in Task 2.
3. **A video that won't play** (errors 100/101/150). The speaker should record it in history as skipped and move on. A listener should show "This song can't play here" and write nothing. Tests are in Task 8 and Task 9.
4. **Rapid double-taps on a thumb.** The second tap within 2 s is rejected by the rules. The UI should show "Slow down a sec" and roll back the highlighted state, not get stuck. The test is in Task 7.
5. **Favorites switched from public to private.** Other people's reads should fail at once and the user should disappear from Discover. The test is in Task 3.

---

## File Structure

```
package.json, vite.config.js, index.html, .env.example, README.md
firebase.json, .firebaserc, firestore.rules, firestore.indexes.json, database.rules.json
src/
  main.js                 app bootstrap (Pinia, router, Bulma)
  App.vue                 shell: NavBar + <RouterView>
  router.js               routes
  firebase.js             initializeApp; exports auth, db, rtdb; connects emulators when VITE_USE_EMULATORS=true
  styles/main.scss        Bulma import + theme
  lib/                    pure, unit-tested logic (no Firebase imports)
    youtube.js            id parsing, ISO duration, validation, API calls
    queue.js              ordering, vote delta, drop selection
    clock.js              sync position math
    slug.js               group slug
  stores/auth.js          Pinia auth store
  services/               Firestore read/write wrappers
    groups.js  queue.js  speaker.js  favorites.js  serverTime.js
  components/
    NavBar.vue GroupCard.vue NowPlaying.vue SongRow.vue VoteButtons.vue
    FavoriteButton.vue AddSongPanel.vue SyncedPlayer.vue SignInPrompt.vue
  views/
    HomeView.vue MixView.vue SpeakerView.vue MeView.vue DiscoverView.vue UserFavoritesView.vue
tests/
  unit/      youtube.test.js queue.test.js clock.test.js slug.test.js speakerLogic.test.js syncedPlayer.test.js voteButtons.test.js
  rules/     helpers.js base.rules.test.js queue.rules.test.js speaker.rules.test.js
```

---

### Task 1: Project scaffold, Firebase config, emulators

**Files:**
- Create: `package.json`, `vite.config.js`, `index.html`, `.env.example`, `firebase.json`, `.firebaserc`, `firestore.rules` (deny-all placeholder), `firestore.indexes.json`, `database.rules.json`, `src/main.js`, `src/App.vue`, `src/router.js`, `src/firebase.js`, `src/styles/main.scss`, `tests/unit/smoke.test.js`

**Interfaces:**
- Produces: `src/firebase.js` exports `app`, `auth`, `db`, `rtdb`. npm scripts: `dev`, `build`, `test` (`vitest run tests/unit`), `test:rules` (`firebase emulators:exec --only firestore "vitest run tests/rules"`), `emulators`.

- [ ] **Step 1:** `git init`. Then `npm create vite@latest . -- --template vue`, then `npm i vue-router pinia firebase bulma qrcode`, then `npm i -D vitest @vue/test-utils jsdom sass @firebase/rules-unit-testing firebase-tools`.
- [ ] **Step 2:** Write `firebase.json`: hosting `dist` with an SPA rewrite to `/index.html`, firestore rules and indexes, database rules, and emulators (auth 9099, firestore 8080, database 9000, ui on). `database.rules.json` is `{ "rules": { ".read": false, ".write": false } }`. `.info` stays readable regardless.
- [ ] **Step 3:** Add the composite index in `firestore.indexes.json`: collection group `queue`, `score DESC, addedAt ASC`. Also add `users`: `favoritesPublic ASC, favoritesUpdatedAt DESC`.
- [ ] **Step 4:** `.env.example`: `VITE_FB_API_KEY, VITE_FB_AUTH_DOMAIN, VITE_FB_PROJECT_ID, VITE_FB_DATABASE_URL, VITE_FB_APP_ID, VITE_YT_API_KEY, VITE_ALLOWED_EMAIL_DOMAIN=, VITE_USE_EMULATORS=true`.
- [ ] **Step 5:** `src/firebase.js` initializes from `import.meta.env`. When `VITE_USE_EMULATORS === 'true'` it calls `connectAuthEmulator`, `connectFirestoreEmulator` and `connectDatabaseEmulator`. Use `initializeFirestore(app, { localCache: persistentLocalCache() })`.
- [ ] **Step 6:** `src/main.js` imports `./styles/main.scss` (`@use "bulma/sass"` with a primary color override) and installs Pinia and the router. Routes are placeholders for now: `/`, `/g/:slug`, `/g/:slug/speaker`, `/me`, `/discover`, `/u/:uid`.
- [ ] **Step 7:** Smoke test `tests/unit/smoke.test.js`: `expect(1 + 1).toBe(2)`. Run `npm test`, expect PASS. Run `npm run build`, expect it to succeed.
- [ ] **Step 8:** Commit: "scaffold Vue + Firebase project".

---

### Task 2: Pure logic libraries

**Files:**
- Create: `src/lib/youtube.js`, `src/lib/queue.js`, `src/lib/clock.js`, `src/lib/slug.js`
- Test: `tests/unit/youtube.test.js`, `tests/unit/queue.test.js`, `tests/unit/clock.test.js`, `tests/unit/slug.test.js`

**Interfaces:**
- Produces:
  - `parseYouTubeId(input: string): string | null`
  - `parseIsoDuration(iso: string): number` (seconds)
  - `toVideo(apiItem): Video` where `Video = { videoId, title, channelTitle, thumbnail, durationSec, embeddable: boolean, isLive: boolean }`
  - `validateVideo(video: Video, ctx: { queuedIds: Set<string>, nowPlayingId: string|null }): { ok: true } | { ok: false, reason: 'not_embeddable'|'live'|'too_long'|'already_queued'|'now_playing' }`
  - `REJECT_COPY: Record<reason, string>`
  - `searchVideos(q: string): Promise<Video[]>` and `getVideos(ids: string[]): Promise<Video[]>`. Both throw `QuotaError` on 403 `quotaExceeded`. `QUOTA_COPY` is the exact quota message.
  - `sortQueue(songs: QueueSong[]): QueueSong[]`, `nextSong(songs): QueueSong | null`, `songsToDrop(songs): QueueSong[]` (score ≤ −3), `voteDelta(prev: -1|0|1, next: -1|0|1): number`, `nextVoteValue(current: -1|0|1, tapped: 1|-1): -1|0|1`
  - `targetPositionSec(startedAtMs, nowMs, offsetMs): number`, `needsSeek(currentSec, targetSec, toleranceSec = 2): boolean`, `isPastEnd(targetSec, durationSec): boolean`
  - `toSlug(name: string): string`

- [ ] **Step 1: Write the failing tests**

```js
// youtube.test.js
const ID = 'dQw4w9WgXcQ'
it.each([
  `https://www.youtube.com/watch?v=${ID}`,
  `https://www.youtube.com/watch?v=${ID}&t=30s&list=PL123`,
  `https://m.youtube.com/watch?v=${ID}`,
  `https://youtu.be/${ID}?si=abc`,
  `https://www.youtube.com/shorts/${ID}/`,
  `https://music.youtube.com/watch?v=${ID}&feature=share`,
  `  ${ID}  `,
])('parses %s', s => expect(parseYouTubeId(s)).toBe(ID))
it('rejects plain text', () => expect(parseYouTubeId('never gonna give')).toBeNull())
it('parses durations', () => {
  expect(parseIsoDuration('PT3M33S')).toBe(213)
  expect(parseIsoDuration('PT1H2M')).toBe(3720)
  expect(parseIsoDuration('P0D')).toBe(0)
})
const v = { videoId: ID, durationSec: 200, embeddable: true, isLive: false }
const ctx = { queuedIds: new Set(), nowPlayingId: null }
it('validates', () => {
  expect(validateVideo(v, ctx)).toEqual({ ok: true })
  expect(validateVideo({ ...v, durationSec: 901 }, ctx).reason).toBe('too_long')
  expect(validateVideo({ ...v, durationSec: 900 }, ctx).ok).toBe(true)
  expect(validateVideo({ ...v, isLive: true }, ctx).reason).toBe('live')
  expect(validateVideo({ ...v, embeddable: false }, ctx).reason).toBe('not_embeddable')
  expect(validateVideo(v, { ...ctx, queuedIds: new Set([ID]) }).reason).toBe('already_queued')
  expect(validateVideo(v, { ...ctx, nowPlayingId: ID }).reason).toBe('now_playing')
})

// queue.test.js
const s = (id, score, addedAt) => ({ id, score, addedAt })
it('orders by score then earliest', () => {
  expect(sortQueue([s('a',1,3), s('b',2,5), s('c',1,1)]).map(x => x.id)).toEqual(['b','c','a'])
})
it('nextSong is top or null', () => { expect(nextSong([])).toBeNull() })
it('drops at -3', () => {
  expect(songsToDrop([s('a',-2,1), s('b',-3,1), s('c',-7,1)]).map(x => x.id)).toEqual(['b','c'])
})
it('vote delta', () => {
  expect(voteDelta(0, 1)).toBe(1); expect(voteDelta(1, -1)).toBe(-2); expect(voteDelta(-1, 0)).toBe(1)
})
it('tap toggles', () => {
  expect(nextVoteValue(0, 1)).toBe(1); expect(nextVoteValue(1, 1)).toBe(0); expect(nextVoteValue(1, -1)).toBe(-1)
})

// clock.test.js
it('target position uses server offset', () => {
  expect(targetPositionSec(10_000, 40_000, 2_000)).toBe(32)
})
it('seek tolerance 2s', () => {
  expect(needsSeek(30, 32)).toBe(false); expect(needsSeek(30, 32.5)).toBe(true)
})
it('past end', () => { expect(isPastEnd(201, 200)).toBe(true); expect(isPastEnd(199, 200)).toBe(false) })

// slug.test.js
it('slugs', () => { expect(toSlug('  R&D — Team #2 ')).toBe('r-d-team-2') })
```

- [ ] **Step 2:** Run `npm test` and expect FAIL (the modules don't exist yet).
- [ ] **Step 3:** Implement the four modules.
  - `parseYouTubeId`: first match a bare `^[A-Za-z0-9_-]{11}$` after trimming. Otherwise use `new URL()`: hosts `youtu.be` (first path segment), and `*.youtube.com` (`v` param, or a `/shorts/<id>` or `/embed/<id>` segment).
  - `toVideo`: map the `videos.list` `snippet,contentDetails,status` fields. `isLive` = `snippet.liveBroadcastContent !== 'none'`. `thumbnail` = `snippet.thumbnails.medium.url`.
  - `searchVideos` calls `search.list`, then `getVideos` on the result ids, so durations and embeddable flags are real.
- [ ] **Step 4:** Run `npm test` and expect PASS.
- [ ] **Step 5:** Commit: "add pure logic: youtube, queue, clock, slug".

---

### Task 3: Security rules, part 1: base helpers, groups, users, favorites, rate limits

**Files:**
- Modify: `firestore.rules`
- Create: `tests/rules/helpers.js`, `tests/rules/base.rules.test.js`

**Interfaces:**
- Produces: rule functions `signedIn()`, `domainOk()`, `isSelf(uid)`, used by Task 4. Test helpers: `setup(): Promise<RulesTestEnvironment>` (loads `firestore.rules`, projectId `office-mix-test`), `as(env, uid|null, claims?)` returning a Firestore instance (`claims` defaults to `{ email: \`${uid}@acme.com\`, email_verified: true, firebase: { sign_in_provider: 'google.com' } }`), and `seed(env, fn)` (runs `withSecurityRulesDisabled`).

- [ ] **Step 1: Write the failing tests** in `base.rules.test.js`:
  - `unauthenticated can read groups` → `assertSucceeds(getDoc(as(env,null), 'groups/g1'))`
  - `unauthenticated cannot create group` → assertFails
  - `signed-in can create group with createdBy == uid, nowPlaying null, speaker null`. The test `create group with createdBy of someone else fails`.
  - `domain restriction`: seed `config/app {allowedEmailDomain:'acme.com'}`. Then `bob@gmail.com` creating a group fails, `alice@acme.com` succeeds, and `alice@acme.com` with `email_verified:false` fails.
  - `config/app is not client-writable` → assertFails, even for a signed-in user.
  - `user can write own users/{uid}, not another's`
  - `favorites: owner reads private; others fail; others read when favoritesPublic true`
  - **Review Focus 5:** `switching favoritesPublic true→false blocks other readers immediately` (seed public, check bob's read succeeds, alice sets false, check bob's read fails). Also `query users where favoritesPublic==true does not return alice after the switch`.
  - `rateLimits: owner can set lastVoteAt == request.time` (use `serverTimestamp()`). `setting lastVoteAt to a client time fails`. `others cannot read rateLimits/{uid}`.
- [ ] **Step 2:** Run `npm run test:rules` and expect FAIL.
- [ ] **Step 3:** Implement the rules. Key functions:

```
function cfg() { return get(/databases/$(database)/documents/config/app).data; }
function domainOk() {
  return !exists(/databases/$(database)/documents/config/app)
      || cfg().get('allowedEmailDomain', '') == ''
      || (request.auth.token.email_verified == true
          && request.auth.token.email.lower().matches('.*@' + cfg().allowedEmailDomain.lower()));
}
function signedIn() { return request.auth != null && domainOk(); }
```

  - `users/{uid}`: read when `resource.data.favoritesPublic == true || isSelf(uid)`; write when `isSelf(uid) && signedIn()`.
  - `favorites`: read when `isSelf(uid) || get(users/uid).data.favoritesPublic == true`.
  - `rateLimits/{uid}`: read and write self only. On write, each changed timestamp must `== request.time` and respect its gap against `resource.data`: `lastVoteAt` 2 s, `lastAddAt` 10 s. Use `duration.value(2,'s')`. Unchanged fields must equal their previous values.
  - Groups create: `signedIn()`, `createdBy == request.auth.uid`, `nowPlaying == null`, `speaker == null`, and `slug` matching `^[a-z0-9-]{1,40}$`.
- [ ] **Step 4:** Run `npm run test:rules` and expect PASS.
- [ ] **Step 5:** Commit: "rules: auth, domain, users, favorites, rate limits".

---

### Task 4: Security rules, part 2: queue, votes, history, speaker

**Files:**
- Modify: `firestore.rules`
- Create: `tests/rules/queue.rules.test.js`, `tests/rules/speaker.rules.test.js`

**Interfaces:**
- Consumes: `signedIn()` and the rate-limit rule from Task 3.
- Produces: the write contracts that the Task 6–8 services must follow exactly:
  - **Add** = batch: `set(queue/{videoId}, {videoId,title,channelTitle,thumbnail,durationSec,addedByUid,addedByName,addedAt: serverTimestamp(), entryId, score: 0})` plus `set(rateLimits/{uid}, {lastAddAt: serverTimestamp()}, {merge:true})`.
  - **Vote** = batch: `set|delete(queue/{v}/votes/{uid}, {value, entryId})`, plus `update(queue/{v}, {score: increment(delta)})`, plus `set(rateLimits/{uid}, {lastVoteAt: serverTimestamp()}, {merge:true})`.
  - **Speaker claim** = `update(groups/{g}, {speaker: {uid, deviceId, heartbeatAt: serverTimestamp()}})`.
  - **Speaker writes** (only when `groups/{g}.speaker.uid == auth.uid`): update `nowPlaying` and `speaker.heartbeatAt`; delete queue docs and votes; create and delete history docs.

- [ ] **Step 1: Write the failing tests** (`queue.rules.test.js`):
  - `unauthenticated cannot add` and `signed-in can add` (valid batch).
  - `add with score 1 fails`, `add with durationSec 901 fails`, `add with addedByUid of other fails`, `add twice the same videoId fails` (create on an existing doc).
  - `second add within 10 s fails` (the rate limit).
  - `vote +1 sets score 0→1`, `switching +1→-1 changes score by -2`, `removing a vote changes it by -1`.
  - `inflating: vote +1 with increment(2) fails`, `score change without a vote doc in the batch fails`, `writing a vote for another uid fails`, `vote value 2 fails`.
  - **Review Focus 4:** `two votes 1 s apart → second fails`, `two votes 2.1 s apart → second succeeds`. To control time, seed `rateLimits` with a `lastVoteAt` of now−1 s and now−2.1 s, because the emulator uses the real `request.time`.
  - `stale vote (entryId mismatch) counts as 0`: seed a vote `{value:1, entryId:'old'}` on an entry with `entryId:'new'`, score 0. Then a vote +1 with `increment(1)` succeeds, and `increment(2)` fails.
  - `non-speaker cannot delete queue doc`, `non-owner cannot edit title`.
- [ ] **Step 2: Write the failing tests** (`speaker.rules.test.js`):
  - `claim when speaker null succeeds`, and `claim when heartbeat 30 s old fails`. Seed `heartbeatAt` as a Timestamp of now−30 s.
  - `claim when heartbeat 91 s old succeeds`.
  - `speaker can set nowPlaying, delete queue doc, delete votes, create history`; `others cannot`.
  - `speaker can update own heartbeatAt`; `non-speaker cannot update nowPlaying`.
  - `unauthenticated cannot claim`.
- [ ] **Step 3:** Run `npm run test:rules` and expect FAIL.
- [ ] **Step 4:** Implement the rules. Vote-delta logic, as functions over the paths `qPath = /…/groups/$(g)/queue/$(v)` and `vPath = qPath/votes/$(request.auth.uid)`:

```
function voteBefore(g, v) {   // 0 unless a vote exists AND belongs to this entry
  // existsBefore: exists(vPath) && get(vPath).data.entryId == resource.data.entryId
}
function voteAfter(g, v) {    // 0 if deleted in batch, else getAfter(vPath).data.value
}
// queue update by voter:
//   request.resource.data.diff(resource.data).affectedKeys().hasOnly(['score'])
//   && request.resource.data.score - resource.data.score == voteAfter - voteBefore
//   && getAfter(rateLimits/uid).data.lastVoteAt == request.time
// vote create/update/delete: isSelf, signedIn, value in [1,-1], entryId == getAfter(qPath).data.entryId,
//   and the parent's score is changed in the same batch (getAfter(qPath).data.score != get(qPath).data.score)
//   OR request is from the speaker (deletes during advance).
```

  If the rules version in use has no ternary, write `voteBefore`/`voteAfter` as enumerated boolean cases over {−1, 0, 1}. The tests above pin the behavior.

  Speaker: `isSpeaker(g) = signedIn() && get(groupPath).data.speaker != null && get(groupPath).data.speaker.uid == request.auth.uid`. Claim: `affectedKeys().hasOnly(['speaker'])`, new `speaker.uid == auth.uid`, `heartbeatAt == request.time`, and (old speaker is null, or old uid is the same user, or `request.time > old.heartbeatAt + duration.value(90,'s')`).
- [ ] **Step 5:** Run `npm run test:rules` and expect PASS (Tasks 3 and 4 together).
- [ ] **Step 6:** Commit: "rules: queue, votes, history, speaker".

---

### Task 5: Auth store, app shell, navbar

**Files:**
- Create: `src/stores/auth.js`, `src/components/NavBar.vue`, `src/components/SignInPrompt.vue`
- Modify: `src/App.vue`, `src/router.js`

**Interfaces:**
- Produces: `useAuthStore()` with `user: {uid, displayName, photoURL, email} | null`, `ready: boolean`, `isSignedIn: boolean` (getter), `signIn(): Promise<void>`, `signOut(): Promise<void>`.
  - `signIn` uses `GoogleAuthProvider` with `setCustomParameters({ hd })` when `VITE_ALLOWED_EMAIL_DOMAIN` is set. It uses `signInWithRedirect` on iOS Safari (UA check) and `signInWithPopup` elsewhere.
  - On first sign-in it upserts `users/{uid} {displayName, photoURL}` with `favoritesPublic` defaulting to false (`setDoc` merge; don't overwrite an existing `favoritesPublic`).
  - `<SignInPrompt :action="'vote'|'add'|'save'">` renders a disabled-looking button "Sign in to {action}" that calls `signIn`.
- [ ] **Step 1:** Implement the store using `onAuthStateChanged`.
- [ ] **Step 2:** NavBar is a Bulma `navbar` with a burger on mobile. It has: brand "Office Mix" → `/`; a group switcher dropdown (filled in Task 6); "Discover" → `/discover`; and on the right "Sign in", or the avatar with "My favorites" → `/me` and "Sign out".
- [ ] **Step 3:** Run `npm run emulators` and `npm run dev` separately. Sign in through the auth emulator and check that the avatar appears. Then sign out.
- [ ] **Step 4:** Commit: "auth store and app shell".

---

### Task 6: Groups and the home page

**Files:**
- Create: `src/services/groups.js`, `src/components/GroupCard.vue`, `src/views/HomeView.vue`
- Modify: `src/components/NavBar.vue` (group switcher)

**Interfaces:**
- Consumes: `toSlug`, `useAuthStore`.
- Produces:
  - `watchGroups(cb: (groups: Group[]) => void): Unsubscribe`
  - `watchGroupBySlug(slug, cb: (group: Group|null) => void): Unsubscribe`
  - `watchQueueCount(groupId, cb: (n: number) => void): Unsubscribe`
  - `createGroup(name: string, user): Promise<{ id, slug }>`
  - `Group = { id, name, slug, createdBy, nowPlaying, speaker }`.
  - `createGroup` uses doc id = slug, in a transaction that fails when the slug already exists. Then the UI says "That name is taken."
- [ ] **Step 1:** Implement the services.
- [ ] **Step 2:** HomeView is a Bulma `columns is-multiline` grid. Each card is `column is-12-mobile is-6-tablet is-3-desktop` and shows the name, what's playing now (thumbnail + title, or "Quiet right now"), "N queued", and a "Speaker offline" tag when `speaker` is null or the heartbeat is over 90 s old. A card click goes to `/g/:slug`. There's a "+ New group" modal for signed-in users, and a `SignInPrompt` for others. A "Discover favorites →" link sits below.
- [ ] **Step 3:** Manual check against the emulator. Create two groups in two browser windows and check both appear live. A duplicate name should show "That name is taken." Check at 375 px wide (one column) and at desktop width (four columns).
- [ ] **Step 4:** Commit: "groups service and home page".

---

### Task 7: Mix page: queue, add song, vote, favorite

**Files:**
- Create: `src/services/queue.js`, `src/services/favorites.js` (write half), `src/components/NowPlaying.vue`, `src/components/SongRow.vue`, `src/components/VoteButtons.vue`, `src/components/FavoriteButton.vue`, `src/components/AddSongPanel.vue`, `src/views/MixView.vue`
- Test: `tests/unit/voteButtons.test.js`

**Interfaces:**
- Consumes: the Task 4 write contracts; `sortQueue`, `voteDelta`, `nextVoteValue`, `validateVideo`, `REJECT_COPY`, `parseYouTubeId`, `searchVideos`, `getVideos`, `QuotaError`, `QUOTA_COPY`.
- Produces:
  - `watchQueue(groupId, cb: (songs: QueueSong[]) => void)`. It uses `orderBy('score','desc'), orderBy('addedAt','asc')`.
  - `watchHistory(groupId, cb)`, showing the last 24 h, newest first.
  - `watchMyVote(groupId, videoId, uid, cb: (v: {value, entryId}|null) => void)`
  - `addSong(groupId, video: Video, user): Promise<void>`
  - `castVote(groupId, song: QueueSong, current: -1|0|1, tapped: 1|-1, uid): Promise<-1|0|1>`. It throws `RateLimitedError` on `permission-denied` when the last vote was under 2 s ago.
  - `QueueSong = Video & { id, addedByUid, addedByName, addedAt, entryId, score }`.
  - Favorites: `saveFavorite(uid, video, fromGroupId)`, `removeFavorite(uid, videoId)`, `watchIsFavorite(uid, videoId, cb)`. Each also sets `users/{uid}.favoritesUpdatedAt`.
- [ ] **Step 1: Write the failing test** (`voteButtons.test.js`, Review Focus 4). Mount `VoteButtons` with `castVote` mocked to reject with `RateLimitedError`. After clicking 👍, expect the 👍 button to lose `is-active`, the visible score to return to its original value, and the text "Slow down a sec" to appear. A second test: when `castVote` resolves `1`, expect `is-active` on 👍 and score +1.
- [ ] **Step 2:** Run `npm test` and expect FAIL.
- [ ] **Step 3:** Implement `VoteButtons.vue` with props `{ song, myVote, signedIn }` and the injected `castVote`. It updates optimistically and rolls back on error. When not signed in, it renders `SignInPrompt action="vote"`. Then implement the services and the rest of the components.
  - `castVote` treats `myVote` with a mismatched `entryId` as 0.
  - `AddSongPanel`: one input. If `parseYouTubeId` matches, call `getVideos`. Otherwise run `searchVideos` on the Search press. Each result row shows the reject reason (`REJECT_COPY`) or an "Add" button.
  - On `QuotaError`, show `QUOTA_COPY` and keep link pasting working.
- [ ] **Step 4:** Run `npm test` and expect PASS.
- [ ] **Step 5:** MixView layout:
  - The page has `NowPlaying` (progress bar from `targetPositionSec`) and a "🎧 Listen here" button (a placeholder until Task 9).
  - Then the "Up next" list of `SongRow`s, wrapped in `<TransitionGroup name="reorder">`.
  - Then a collapsible "Recently played".
  - On desktop, `AddSongPanel` sits in a right column (`column is-4-desktop`). On mobile it's a fixed-bottom button that opens a Bulma modal.
  - People who aren't signed in see `SignInPrompt` in place of add, vote and save.
- [ ] **Step 6:** Manual check with the emulators and a real `VITE_YT_API_KEY`:
  - Paste a link and see it appear in a second window. Pasting it again shows "already in the queue."
  - Vote from two accounts and watch the order change live.
  - Tapping twice quickly shows "Slow down a sec."
  - Save a favorite.
- [ ] **Step 7:** Commit: "mix page with add, vote, favorite".

---

### Task 8: Speaker mode

**Files:**
- Create: `src/services/speaker.js`, `src/views/SpeakerView.vue`, `src/lib/youtubePlayer.js` (loads the IFrame API once, returning `Promise<YT>`)
- Test: `tests/unit/speakerLogic.test.js`

**Interfaces:**
- Consumes: `nextSong`, `songsToDrop`, `targetPositionSec`, `isPastEnd`, the Task 4 contracts, `watchServerOffset` (Task 9 creates it; create `src/services/serverTime.js` here if Task 9 hasn't run yet).
- Produces (in `speaker.js`):
  - `claimSpeaker(groupId, uid, deviceId): Promise<'claimed'|'busy'>`
  - `startHeartbeat(groupId): () => void` (every 30 s)
  - `watchClaim(groupId, deviceId, onLost: () => void)`
  - `advance(groupId, finished: NowPlaying|null, { skipped: boolean }): Promise<NowPlaying|null>`. It's a transaction: write history, read the queue top via a pre-query and confirm it in the transaction, set `nowPlaying` with `startedAt: serverTimestamp()`, and delete the queue doc. A follow-up batch deletes that entry's votes.
  - `dropBadSongs(groupId, songs: QueueSong[])` moves each song to history with `skipped:true`.
  - `cleanupHistory(groupId)` deletes `playedAt` older than 24 h.
  - Pure helper in the same file, `resumeDecision(nowPlaying, nowServerMs): { action: 'seek', atSec } | { action: 'advance' } | { action: 'idle' }`.
  - `deviceId` is a UUID kept in localStorage.
- [ ] **Step 1: Write the failing tests** (Review Focus 1 and 3):

```js
it('resumes mid-song', () => {
  const np = { startedAt: 1_000_000, durationSec: 200 }
  expect(resumeDecision(np, 1_000_000 + 75_000)).toEqual({ action: 'seek', atSec: 75 })
})
it('advances if past end', () => {
  expect(resumeDecision({ startedAt: 0, durationSec: 200 }, 201_000)).toEqual({ action: 'advance' })
})
it('idle when nothing playing', () => { expect(resumeDecision(null, 5)).toEqual({ action: 'idle' }) })
it('player error codes trigger skip', () => {
  for (const code of [100, 101, 150]) expect(shouldSkipOnError(code)).toBe(true)
  expect(shouldSkipOnError(5)).toBe(false)
})
```

  `shouldSkipOnError(code: number): boolean` is exported from `speaker.js`. `nowServerMs` already includes the offset.
- [ ] **Step 2:** Run `npm test` and expect FAIL. **Step 3:** Implement. **Step 4:** Run `npm test` and expect PASS.
- [ ] **Step 5:** SpeakerView:
  - Requires sign-in.
  - A "Start the music" button runs `claimSpeaker`. When busy, it shows "Another screen is running this mix" and, once the heartbeat is over 90 s old, a "Take over" button.
  - After claiming: request `navigator.wakeLock.request('screen')` (ignore failures), offer fullscreen, create the YT player, and act on `resumeDecision`.
  - On `ENDED`, call `advance`. On `onError` with `shouldSkipOnError`, call `advance(…,{skipped:true})`. A Skip button calls `advance(…,{skipped:true})`.
  - Watch the queue: run `dropBadSongs`; when idle and the queue is non-empty, call `advance(null)`.
  - Run `cleanupHistory` hourly. When the claim is lost, stop the player and show "This screen is no longer the speaker."
  - Layout: the player fills the space. The bottom strip has Now playing, the next 3 songs and a QR code (from `qrcode`) of the `/g/:slug` URL. The idle screen reads "Queue's empty — scan to add a song".
- [ ] **Step 6:** Manual check:
  - Two songs play back to back.
  - A known non-embeddable video gets skipped and appears in history as skipped.
  - Reloading mid-song resumes within about 2 s after the click.
  - A second device can't take over until 90 s after closing the first tab.
  - A song voted to −3 disappears.
- [ ] **Step 7:** Commit: "speaker mode".

---

### Task 9: Synced listening ("Listen here")

**Files:**
- Create: `src/services/serverTime.js` (if not created in Task 8), `src/components/SyncedPlayer.vue`
- Modify: `src/views/MixView.vue`, `src/services/speaker.js` (speaker uses the offset too)
- Test: `tests/unit/syncedPlayer.test.js`

**Interfaces:**
- Consumes: `targetPositionSec`, `needsSeek`, `shouldSkipOnError`, `loadYouTubeApi`.
- Produces:
  - `watchServerOffset(cb: (offsetMs: number) => void): Unsubscribe` (`onValue(ref(rtdb, '.info/serverTimeOffset'))`)
  - `<SyncedPlayer :now-playing :offset-ms :speaker-online @stop>`. It never writes to Firestore.
- [ ] **Step 1: Write the failing tests:** mount `SyncedPlayer` with a fake YT player factory (prop `playerFactory`, defaulting to the real one).
  - When `nowPlaying.videoId` changes, `loadVideoById(newId, targetSec)` is called.
  - Drift check: advance fake timers 15 s with `getCurrentTime` returning target − 3, and expect `seekTo(target, true)`. With target − 1, expect no seek.
  - **Review Focus 3:** firing `onError(150)` shows "This song can't play here", and no Firestore module function is called (mock `firebase/firestore` and assert zero calls).
  - When `speakerOnline` is false, it shows "The mix is paused — the speaker screen is offline."
  - When `nowPlaying` is null, it shows "Waiting for the next song".
- [ ] **Step 2:** Run `npm test` and expect FAIL. **Step 3:** Implement. It has a volume slider (`setVolume`) and a "Stop listening" button that emits `stop`. Show a mobile hint: "Keep this screen on — music may stop when your phone locks." **Step 4:** Run `npm test` and expect PASS.
- [ ] **Step 5:** In MixView, the "🎧 Listen here" button replaces `NowPlaying`'s thumbnail with `SyncedPlayer`. The tap counts as the browser's required user gesture.
- [ ] **Step 6:** Manual check. With the speaker on one laptop and a phone listening, positions stay within about 2 s. After the speaker skips, the phone follows within a couple of seconds.
- [ ] **Step 7:** Commit: "synced listening".

---

### Task 10: Favorites pages and Discover

**Files:**
- Modify: `src/services/favorites.js`
- Create: `src/views/MeView.vue`, `src/views/DiscoverView.vue`, `src/views/UserFavoritesView.vue`

**Interfaces:**
- Consumes: the `FavoriteButton` service functions from Task 7, `watchGroups`, `addSong`.
- Produces:
  - `watchFavorites(uid, cb)`, newest `savedAt` first.
  - `setFavoritesPublic(uid, bool)`
  - `watchPublicProfiles(cb)`: `where('favoritesPublic','==',true), orderBy('favoritesUpdatedAt','desc'), limit(50)`
- [ ] **Step 1:** `/me` (signed-in only, otherwise a `SignInPrompt`):
  - A list of favorites with remove buttons.
  - A Bulma switch "Public — others can see my favorites", which calls `setFavoritesPublic`.
  - A copyable share link `/u/:uid` that appears when the list is public.
- [ ] **Step 2:** `/discover`: cards of public profiles (avatar, name, count), each linking to `/u/:uid`.
- [ ] **Step 3:** `/u/:uid`: their favorites. Each one has an "Add to a mix" button (signed-in only) that opens a group picker and calls `addSong`, showing `REJECT_COPY` on rejection. When the profile is private or missing, it shows "This list is private."
- [ ] **Step 4:** Manual check: user A goes public, user B sees A in Discover. A switches to private, and B's open `/u/A` shows "This list is private" after a refresh, while Discover drops A live.
- [ ] **Step 5:** Commit: "favorites and discover".

---

### Task 11: README, deploy, responsive pass

**Files:**
- Create: `README.md`
- Modify: whatever the responsive pass turns up

- [ ] **Step 1:** README:
  - Prerequisites: Node 20+, Java 11+, `npx firebase login`.
  - Firebase setup: create a project, enable Google sign-in, create Firestore and Realtime Database, and optionally create `config/app {allowedEmailDomain}` in the console.
  - YouTube setup: create a browser API key restricted to the hosting domain by HTTP referrer and limited to YouTube Data API v3.
  - `.env` from `.env.example`, local dev with emulators, `npm run test` and `npm run test:rules`.
  - Deploy: `npm run build && npx firebase deploy`.
  - Monitor kiosk tip: Chrome with `--autoplay-policy=no-user-gesture-required --kiosk https://<site>/g/<slug>/speaker`.
  - The ~100 searches/day note.
- [ ] **Step 2:** Responsive pass in the browser at 375×812, 768×1024 and 1440×900 on every view. Check that there's no horizontal scroll, that tap targets are at least 44 px, that the sticky add button doesn't cover the last queue row (add bottom padding), and that the navbar burger works.
- [ ] **Step 3:** Run `npm test` and `npm run test:rules`; both should pass. Run `npm run build`; it should succeed.
- [ ] **Step 4:** Commit: "README and responsive polish".
