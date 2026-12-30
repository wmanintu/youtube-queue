# Office Mix — Design

> **Historical.** This is how the project was first planned, under its old name. The app has changed since: there is no YouTube search, voting or API key any more. See the [README](../../../README.md) for how it works now.

*Date: 2026-12-16 · Status: draft for approval*

## 1. Intent

A shared, real-time music queue for the office. Each group in the company (Engineering, Sales, Design…) has its own **mix**: a live queue of YouTube songs that plays out of **one monitor** in that group's space. Anyone can open the app on any device, and see any mix: what is playing and what is queued. Signed-in people can add songs, move them up or down the queue, and remove them; songs play first in, first out until the queue is empty. Played songs leave the queue. *(2026-12-16: voting was removed; see §6.4.)* People can hop between groups' mixes to see what others are listening to, and signed-in people can save songs to a favorites list (public or private) so others can discover what they like.

**Why:** a low-effort, fun way for coworkers to share music and discover each other's taste, across teams.

**Success looks like:** a group puts the mix on its monitor in the morning, people add and vote from their phones through the day without thinking about it, and people browse other groups' mixes and public favorites.

## 2. Goals, non-goals, anti-goals

**Goals**
- One mix per group; any number of groups; anyone (signed in or not) can browse all of them.
- Anyone can see what is playing and what is queued. Sound comes only from the monitor (listen-in-sync was removed on 2026-12-16 at the owner's request).
- Signed-in users add songs by YouTube search or by pasting a YouTube link.
- Signed-in users vote 👍/👎, one vote per person per song, changeable, rate-limited.
- The monitor plays the top-scoring song next, shows the video, and removes played songs from the queue.
- Everything updates live on every open screen.
- Favorites (signed-in only), with a public/private switch; a Discover page lists public favorites.
- Works well on phones and desktops.

**Non-goals**
- Spotify or any source other than YouTube.
- Frame-perfect sync between devices (within ~1–2 s is fine).
- IP-address-based limits (see §7).
- Comments, chat, moderation tools, admin roles, analytics.
- Native mobile apps.

**Anti-goals** (failure even if it technically works)
- Adding a song takes more than a few seconds on a phone.
- People who aren't signed in can change the queue (they must not be able to add, vote or favorite).
- One person can flood votes.
- The monitor needs babysitting (it should keep playing as long as the queue has songs).

## 3. Constraints

- Front end: **Vue.js** and **Bulma**.
- Back end: **Firebase**. Approach A (below) runs on the free *Spark* plan: no Cloud Functions.
- YouTube: IFrame Player API for playback; YouTube Data API v3 for search and video details. Free quota is 10,000 units/day; `search.list` costs 100 units (≈100 searches/day across the whole company), `videos.list` costs 1.
- Browsers block autoplay with sound until the user interacts with the page, so the monitor needs one click to start.
- Some YouTube videos can't be embedded (the owner disabled it, or there are region restrictions); those must be detected and skipped.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A ✅ chosen** | **The monitor runs the queue.** The monitor's browser plays videos and, when a song ends, promotes the top-scoring song. Clients read and write Firestore directly; security rules enforce one vote per signed-in user and block writes by people who aren't signed in. | Free plan, no server code. The queue only advances while the monitor is open, which is fine because the music only plays then anyway. Score counts depend on rules being written carefully. |
| B | Cloud Functions tally votes and advance the queue; the monitor just plays. | Exact, tamper-proof counts. Needs the paid Blaze plan and more code to deploy. |
| C | Like A, but on Realtime Database. | Slightly lower latency and built-in presence. Clumsier querying for Discover and favorites. |

**Picked: A.** For a friendly office tool, the free plan and the simplicity matter more than tamper-proof counts. If voting is ever abused, B's tally function can be added later without changing the data model.

## 5. Decisions made with the user

- YouTube only.
- The **one monitor** per group runs the queue and plays the sound in the room.
- **Anyone can open the app** from any device, and browse every mix: what is playing and what is queued.
- **Adding, voting and favorites require sign-in.**
- Vote spam should be prevented. (The user asked about IP checks; see §7 for why per-account limits are used instead.)
- Approach A.

## 6. Design

### 6.1 Tech stack *(builder's calls, stated)*
- Vue 3 (Composition API) + Vite + Vue Router + Pinia.
- Bulma 1.x (Sass), with a small custom theme; Font Awesome or Material icons.
- Firebase JS SDK (modular): Auth, Firestore, Hosting.
- Testing: Vitest for pure logic; `@firebase/rules-unit-testing` against the Firestore emulator for the security rules; a manual phone/desktop pass for the UI.

### 6.2 Identity
- Visitors who aren't signed in need no auth at all. Groups, queues, now playing, history and public favorites are **publicly readable**.
- **Sign in with Google** (`signInWithPopup` everywhere; falls back to `signInWithRedirect` only when the popup is blocked or unsupported, because redirect breaks on iOS Safari when the app is not served from the auth domain). Every write requires `request.auth != null`. No anonymous auth is used.
- People who aren't signed in see the add, vote and favorite controls as disabled buttons labeled "Sign in to add/vote/save", and tapping one opens sign-in.
- **Company-only sign-in:** an optional setting, `allowedEmailDomain`. Security rules can't read `.env`, so this value lives in a Firestore doc, `config/app`, which only someone with Firebase console access can edit. The rules read it with `get()`. If it's set, the Google popup passes `hd=<domain>` (only a hint), and the rules require `request.auth.token.email_verified == true` and that `request.auth.token.email` ends in `@<domain>` for every signed-in action. If it's unset, any Google account works.

### 6.3 Data model (Firestore)

```
groups/{groupId}
  name, slug (unique, URL-safe), createdBy (uid), createdAt
  nowPlaying: { videoId, title, thumbnail, durationSec, addedByName, startedAt } | null
  speaker:    { uid, deviceId, heartbeatAt } | null

groups/{groupId}/queue/{videoId}        ← doc id = YouTube video id, so a song is in the queue at most once
  videoId, title, channelTitle, thumbnail, durationSec
  addedByUid, addedByName, addedAt
  entryId (random string, set on add)     ← identifies this particular time the song was queued
  score (int)                             ← sum of votes; kept in step with votes/ by rules

groups/{groupId}/queue/{videoId}/votes/{uid}
  value: 1 | -1
  entryId                                 ← must equal the parent's entryId; a vote left over from an
                                            earlier time the song was queued counts as "no vote"

groups/{groupId}/history/{autoId}       ← played (or skipped) songs
  videoId, title, thumbnail, addedByName, playedAt, finalScore, skipped (bool)

users/{uid}
  displayName, photoURL, favoritesPublic (bool, default false), favoritesUpdatedAt

rateLimits/{uid}                          ← private to the owner; used by rules for vote/add throttling
  lastVoteAt, lastAddAt (timestamps)

users/{uid}/favorites/{videoId}
  videoId, title, channelTitle, thumbnail, savedAt, fromGroupId
```

**Queue order:** ~~`orderBy(score desc), orderBy(addedAt asc)`~~ — now `pos` ascending, sorted on the client (ties by `addedAt`); see §6.4.

### 6.4 Voting integrity (rules, no server) — removed 2026-12-16

**Replaced by a manually ordered FIFO queue (user decision).** Each queue doc has a number `pos` instead of `score`; an add sets `pos` to the add time, so songs play in the order they were added. Any signed-in (Google) person can move a song up or down (an update that changes only `pos`: the app sets it halfway between the two songs it moves between, or 1000 ms past the end) or remove a song (delete); anonymous monitor sessions and signed-out people can't. The monitor plays the lowest `pos` next and keeps going until the queue is empty; nothing is auto-dropped. The votes subcollection, `score`, the vote rate limit and the score composite index are gone (old history docs may still carry `finalScore`, which the rules still accept). While no screen is playing, the mix page shows the first queued song in Now playing at once, marked as waiting to start. The rest of this section is kept for the record only.

- A vote and its score change are written in **one transaction or batch**: create/update/delete `votes/{uid}` and `update score` on the queue doc.
- The rules on the queue doc allow a change to `score` only if the only field changing is `score`, it changes by exactly the delta implied by that user's vote doc before and after the write (`get` vs `getAfter` on `votes/{request.auth.uid}`), and the user is signed in.
- **Vote rate limit:** the same batch must set `rateLimits/{uid}.lastVoteAt = request.time`, and the rules require that the previous `lastVoteAt` is at least **2 s** earlier. Adds work the same way, with `lastAddAt` and a **10 s** gap.
- The rules on a vote doc: only the owner (`uid == request.auth.uid`), signed in, `value in [1, -1]`, and only when the parent queue doc exists and is changed in the same batch (`getAfter`).
- Tapping the same thumb again removes the vote; tapping the other thumb switches it (a delta of ±2).
- The UI shows the score and highlights the user's own vote. People who aren't signed in see disabled thumbs labeled "Sign in to vote". A throttled vote shows a brief "Slow down a sec" message.

### 6.5 Adding a song
- The "Add song" sheet has one input. If the text parses as a YouTube URL or ID (`youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `music.youtube.com`, or a bare 11-character ID), call `videos.list` (1 unit). Otherwise, after the user presses Search (no search-as-you-type, to save quota), call `search.list` with `type=video&videoEmbeddable=true&maxResults=10`, then one `videos.list` call for the durations.
- Reject the song, with a friendly message, if:
  - it's not embeddable
  - it's a live stream
  - it's longer than **15 minutes** (builder's call)
  - it's already in this group's queue (the doc id already exists)
  - it's the song now playing
- On search quota errors (403 `quotaExceeded`), switch to the message "Search is resting for today — paste a YouTube link instead."
- The API key is a browser key **restricted by HTTP referrer** to the hosting domain and limited to the YouTube Data API.
- Only signed-in users can add. The rules check field types, `score == 0`, `addedByUid == request.auth.uid`, `durationSec <= 900`, and the add rate limit (§6.4). `addedByName` is the user's Google display name.

### 6.6 The monitor ("speaker mode")
- Route `/g/:slug/speaker`. Any signed-in user can open it. It shows a full-screen YouTube player plus a strip with "Now playing", the next 3 songs, and a QR code linking to the group's mix page.
- **Start:** a big "Start the music" button, needed once for browser autoplay. The monitor asks the browser to keep the screen on (`navigator.wakeLock`) and offers fullscreen.
- **One speaker per group:** on start, the monitor claims `groups/{id}.speaker` in a transaction if it's empty or the heartbeat is older than 90 s. It sends a heartbeat every 30 s. A second device sees "Another screen is running this mix" and can't take over while that screen is online. Once the heartbeat is older than 90 s, a **Take over** button appears. The rules enforce this with `request.time > speaker.heartbeatAt + duration.value(90, 's')`. The original screen, if it comes back, notices it lost the claim and stops.
- **Drop bad songs:** a song whose score falls to **−3 or lower** is removed by the monitor (it's moved to `history` with `skipped: true`) the next time the monitor sees the queue change.
- **Advancing**, on player `ENDED`, on player error (100/101/150, meaning removed or not embeddable), or on **Skip** (a button on the monitor only), in one transaction:
  1. Write the finished song to `history` with its `playedAt`.
  2. Read the top queue doc. If there is one, set `nowPlaying` to it with `startedAt = serverTimestamp()` and delete the queue doc and its votes. If not, set `nowPlaying = null`.
  
  Vote deletion happens in a follow-up batch, because transactions can't query.
- **Empty queue:** an idle screen ("Queue's empty — scan to add a song" with the QR code). It listens to the queue and starts automatically when a song arrives.
- **Resume after reload:** if `nowPlaying` is set, resume at `now - startedAt` (seek), or advance if the song is past its end. After a reload the browser needs one click before it will play sound again. The README documents an optional kiosk setup for a dedicated monitor: Chrome with `--autoplay-policy=no-user-gesture-required`, which removes the click.
- **Stale votes:** vote cleanup runs in a follow-up batch after advancing. If it fails, any leftover votes have an old `entryId`, so the rules and the UI ignore them (see the data model), and the next advance cleans them up.
- **History cleanup:** the monitor deletes `history` docs older than 24 h, once an hour.
- Only the claiming monitor may write `nowPlaying`, delete queue docs and write history. The rules check `speaker.uid == request.auth.uid`.

### 6.6a Playing from the mix page (2026-12-16 change)
- The mix page shows **▶ Play on this screen** while no speaker is online. Tapping it turns the page into the speaker display (the same engine as `/g/:slug/speaker`) and starts at once; the tap is the browser's required gesture for sound. **■ Stop playing here** returns to the mix page and releases the slot (`speaker = null`).
- **No Google sign-in for the monitor:** the speaker uses the signed-in account if there is one, otherwise an anonymous Firebase session. Rules: `speakerAuth()` accepts anonymous tokens (bypassing `allowedEmailDomain`) for the speaker role only — claim, heartbeat, nowPlaying, queue/vote/history deletes, history writes. Adding, voting and favorites still need `signedIn()` (Google). The app treats an anonymous session as signed out.
- Trade-off accepted by the owner: anyone with the URL can become the monitor of a mix whose speaker is offline.

*(Later change, 2026-12-16:* "▶ Play on this screen" is now a link that opens `/g/<slug>/speaker?autostart=1` in a new tab instead of turning the mix page into the player, so the person can keep searching and adding on the mix page. The player tab starts by itself when the mix loads; because the new tab has no click of its own, a browser that blocks sound falls back to the "Tap for sound" button. The leave/close warning moved from the mix page to the player page.)

### 6.6b Listening in sync — removed
- Removed on 2026-12-16 at the owner's request: users only need to see what is queued; sound comes only from the monitor. The server-time offset (Realtime Database `.info/serverTimeOffset`) is still used by the progress bar and the speaker.
- **Brought back later on 2026-12-16 (owner's request: "jump between groups to listen"):** while a group's monitor is playing, its mix page shows "🎧 Listen on this device" (no sign-in). It plays that group's current song on this device at the monitor's spot (`startedAt` + server-time offset), loads each new song, and re-seeks when it drifts more than 3 s (checked every 5 s). Listening is kept in a Pinia store, so it stays on when the person jumps to another group (group tabs at the top of each mix page, or the Groups menu) and then plays that group's song. Nothing playing → it waits quietly. A muted start shows "Tap for sound". It isn't saved across reloads (browsers need a tap for sound).

### 6.6e Music on the mix page; no separate player screen (2026-12-17)
- Replaces the one-monitor-per-group model, the speaker page (`/g/:slug/speaker`, now a redirect to the mix page) and "Listen on this device". Every open mix page shows the video and plays it with sound, synced to `nowPlaying.startedAt` + server-time offset (re-seek beyond 3 s drift). Mute and volume are per device (localStorage); without prior user activation the player starts muted and offers "Tap for sound".
- One open page per room is the driver (the existing `speaker` claim + heartbeat, anonymous auth if signed out): it claims when no other device has heartbeated for 90 s (checked every 15 s), starts the queue when idle, advances on its player's ENDED (only within 15 s of the timeline end) or by the clock 10 s past the end, skips on errors 100/101/150, cleans history hourly, and releases the claim on room switch, unmount or pagehide. Re-anchoring `startedAt` is no longer done: the server timeline is the reference for everyone.

### 6.6d Top bar room picker (2026-12-16; replaced 2026-12-17)
- Replaced: the breadcrumb and room dropdown are gone. The bar is Home + Discover on the left, theme toggle + account (avatar menu or Sign in) on the right; on phones the theme toggle sits beside the burger. Rooms are switched from the home page.
- Original:
- The app name is gone from the top bar (a 🏠 home link remains). The Groups dropdown menu and the per-mix group tabs are replaced by one `<select>` in the bar's brand area (visible on phones without opening the menu): it selects the group whose page you are on (mix, history or player; "Choose a room…" elsewhere), labels each group "Name · ♪ playing" or "Name · quiet" (`visibleNowPlaying`, refreshed every 5 s), opens a group on change, and ends with "+ New group…" (`/?new=1`).

### 6.6c Discover: each group's playlist history (2026-12-16)
- Discover starts with "What each group played": one card per group with what it is playing now, the last 5 songs from its 24 h history (time, who added it, ↺ Queue again, ☆), and "See all N →" to the group's History page. "Shared favorites" follows.

### 6.7 Screens (all responsive; Bulma columns, mobile-first)

```
HOME  /                                  MIX  /g/:slug
┌──────────────────────────────┐         ┌──────────────────────────────┐
│ Office Mix        [Sign in]  │         │ ← Groups   Engineering  [⭐] │
│ [+ New group]                │         │ ┌──────────────────────────┐ │
│ ┌──────────┐ ┌──────────┐    │         │ │ ▶ thumbnail  Song title  │ │
│ │Engineer. │ │ Sales    │    │         │ │   added by Mai ━━━━─ 2:10│ │
│ │▶ Song A  │ │▶ Song B  │    │         │ └──────────────────────────┘ │
│ │12 queued │ │ 3 queued │    │         │ Up next                      │
│ └──────────┘ └──────────┘    │         │ 1 Song C    +4  [👍][👎] [⭐]│
│ [Discover favorites →]       │         │ 2 Song D    +1  [👍][👎] [⭐]│
└──────────────────────────────┘         │ Recently played ▸            │
                                         │ [ + Add a song ]  (sticky)   │
                                         └──────────────────────────────┘
```

- **Home:** a card grid of groups (1 column on phones, 2–4 on desktop), each showing what's playing now and the queue size, live. The size comes from one queue listener per visible group, which is fine at office scale (tens of groups). There's no counter field. "New group" is for signed-in users only: name → slug, unique.
- **Mix page:** Now playing (thumbnail, title, who added it, a progress bar computed from `startedAt` and `durationSec`), then the queue in vote order with thumbs and scores, then a collapsible "Recently played (24 h)". On phones the "Add a song" button is fixed at the bottom; on desktop the add panel sits in a right-hand column. Songs reorder with a short animation (`<TransitionGroup>`). By default, remotes show the **thumbnail**. When no speaker is online, a hint says songs play on the monitor and links to speaker mode. (2026-12-16: the collapsible "Recently played" was replaced by a link to the History page, which lists played and skipped songs newest first with the time played, who added it, final score and a favorite button; "Now playing" shows only while a screen is playing the mix.)
- **⭐ Favorite** appears on every song (now playing, queue, history, search results). Signed-in only; otherwise it prompts sign-in.
- **My favorites** `/me`: a list with remove buttons, the **Public / Private** switch, and a share link.
- **Discover** `/discover`: people with public favorites, sorted by most recently updated. Tap one to see their list at `/u/:uid`. From any favorite, "Add to a mix" opens a group picker.
- **Speaker** `/g/:slug/speaker`: as in 6.6.
- A group switcher (a dropdown in the navbar) lets people jump between mixes from anywhere.

### 6.7a Groups and profile pictures (2026-12-16 change)

- **New group** is reachable from the home page and from a "+ New group" item in the top bar's Groups menu (`/?new=1` opens the dialog; signed out it starts sign-in). Creating a group opens its mix page.
- **Profile picture:** the navbar link is now "My profile"; the page starts with the user's picture, "Change picture" and (when a custom one is set) "Use my Google picture". The browser centre-crops the chosen image to 256 × 256 JPEG (quality lowered until it fits) and stores it as a data URL in `users/{uid}.customPhoto`. Rules: owner only, signed in, string ≤ 200,000 chars matching `^data:image/(jpeg|png|webp);base64,…`. Shown picture = `customPhoto || photoURL` (top bar, profile page, Discover). Signing in never overwrites it. *Claude's call:* Firestore instead of Firebase Storage, because new Storage buckets need the paid Blaze plan.

- **Queue again from History** (2026-12-16): each History row has "↺ Queue again" for signed-in people (signed out: "Sign in to add"). It re-checks the video with YouTube and adds it at the end of the queue through the normal add (same rules and rate limit). Rows whose song is already queued or playing show "In the queue" / "Playing now" instead.

### 6.8 Favorites privacy (rules)
- `users/{uid}/favorites/*`: the owner can always read and write. Others can read only if `get(users/{uid}).favoritesPublic == true`.
- `users/{uid}`: the owner writes. Anyone can read a profile with `favoritesPublic == true`; Discover queries `where(favoritesPublic == true)`.

### 6.9 Real-time
Every screen uses Firestore `onSnapshot` listeners: the groups list, the group doc (now playing, speaker), the queue (ordered) and the current user's votes for that group. Unsubscribe on route leave. Offline persistence is on, so phones reconnect cleanly.

### 6.10 Security rules: summary
- Groups, queue, votes and history: **public read** (no auth).
- Groups: a signed-in user creates (with `createdBy == uid`); only the claiming speaker updates `nowPlaying`. Claiming the speaker needs any sign-in, anonymous included (§6.6a), and taking over only works once the heartbeat is older than 90 s.
- Queue: a signed-in user creates, with validated fields (thumbnail must be an `i.ytimg.com` URL) and the rate limit; score updates as in 6.4; delete only by the speaker.
- rateLimits: only the owner reads and writes, and timestamps must equal `request.time`. Each add or vote also writes `lastAddKey`/`lastVoteKey` = `groupId/videoId`, and the queue rules require it to match, so one batch can add or vote on only one song.
- Users: `favoritesUpdatedAt` may only change to `request.time`, so nobody can pin themselves to the top of Discover.
- Votes: as in 6.4, plus deletion by the speaker during advance.
- History: anyone reads; only the speaker writes or deletes.
- Users and favorites: as in 6.8.
- Everything is covered by emulator tests, including: people who aren't signed in can't add, vote or favorite, votes faster than every 2 s are rejected, a live speaker can't be taken over, double-voting is blocked, a score can't be inflated, a non-speaker can't advance, and private favorites can't be read by others.

### 6.11 Deployment
Firebase Hosting (SPA rewrite to `index.html`). Environment config lives in `.env`: the Firebase config (including the Realtime Database URL, used only for the clock offset), `VITE_YT_API_KEY` and the optional `VITE_ALLOWED_EMAIL_DOMAIN`. The `.env` domain value only sets the sign-in hint; the rules read `config/app`. `firebase.json` covers hosting, rules, indexes and emulators. The README covers the one-time setup: create the Firebase project, enable Google auth, set `config/app.allowedEmailDomain`, create and restrict the YouTube API key, and deploy.

## 7. Known risks / accepted limits
- **No IP-based limits.** Security rules can't see the client's IP address. With direct client writes, IP checks would need Cloud Functions (the paid plan, approach B), and office NAT puts everyone behind one IP anyway, so an IP limit would throttle the whole office. Spam control is instead: sign-in required, one vote per account per song, a 2 s vote / 10 s add rate limit per account, an optional company email domain, and the −3 auto-drop.
- Someone with several Google accounts gets several votes, unless the company domain restriction is on.
- If the monitor is closed, the queue doesn't advance. When the heartbeat is older than 90 s, the mix shows as quiet (now playing is hidden) and the **▶ Play on this screen** button returns. There is no "Speaker offline" badge (removed 2026-12-16 at the owner's request).
- The ~100 searches/day company-wide limit. Paste-a-link always works. A quota increase can be requested from Google if needed.

## 8. Left to the builder
Visual styling and theme within Bulma, icon set, component breakdown, Pinia store shape, exact copy, animation details, slug generation, the QR code library, and how to structure the emulator tests.

## 9. Calls made by Claude (not explicitly decided by the user) — please check
1. Google sign-in, optionally restricted to the company email domain.
2. Any signed-in user can create a group or start the monitor. Taking over a monitor is only possible after it's been offline for 90 s.
3. Only the monitor can skip. Songs at −3 or below are dropped automatically.
4. A song can't be in a group's queue twice. Played songs stay on the mix's **History** page (`/g/:slug/history`) for 24 h.
5. A 15-minute maximum song length; live streams are rejected.
6. Rate limits: 1 vote every 2 s and 1 add every 10 s per account.
7. (Removed: synced listening.)
8. Ties in score go to the earliest-added song.
