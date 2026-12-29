# Music Space

**One room, one queue, every screen in sync.** Anyone in the room adds songs, and every phone, laptop and TV with the page open plays the same video at the same moment.

**[Open the live app](https://tidal-horizon-233700.firebaseapp.com/)**. No sign-in needed to watch and listen.

![A room on a wide screen: the video, what is playing now, the queue and the song search](docs/images/room.png)

| Home | In the dark | On a phone |
| --- | --- | --- |
| ![The list of music spaces](docs/images/home.png) | ![The same room in the dark theme](docs/images/room-dark.png) | <img src="docs/images/phone.png" alt="The room on a phone" width="220"> |

_The songs and artwork in these pictures are made up._

This is a side project made for fun. The parts I'd point to:

- **There is no server.** The open pages choose one of themselves to keep the queue moving, and another takes over if that one closes or crashes. See [`useMixDriver.js`](src/composables/useMixDriver.js) and [`speaker.js`](src/services/speaker.js).
- **Playback in sync.** Every device works out the position from one shared start time and the server's clock, and corrects itself when it drifts more than 3 seconds.
- **The database enforces the rules, not the page.** Who can add, move, skip, remove or take over is checked in [`firestore.rules`](firestore.rules), with [its own tests](tests/rules) against the Firebase emulator.
- **Looked after in the small things.** English and Thai, light and dark, phone to wide screen, keyboard and screen-reader labels.

Built with Vue 3, Pinia, Vite, Bulma and Firebase.

## What it does

A shared music queue for each group in your office. Each group's mix page plays the music video (YouTube only), with sound and in sync, on every device that has it open; anyone can open it to watch, listen and see what is queued. Songs play first in, first out until the queue is empty. Signed-in people add songs, move them up or down the queue, remove them, and save favorites (public or private). Built with Vue 3, Bulma and Firebase (no server code).

## Prerequisites

- Node 24.15+ on the 24 line, or Node 26+ (`@firebase/rules-unit-testing` needs >= 24.12, `jsdom` needs ^24.15 or >= 26, `vitest` needs ^24 or >= 26)
- Java 21+ (the Firebase emulators; firebase-tools 15 refuses older Java)
- `npx firebase login` is only needed to deploy; the emulators and tests run without it

```bash
npm install
```

## Firebase setup (one time)

1. Create a project in the [Firebase console](https://console.firebase.google.com).
2. Authentication: enable the **Google** sign-in provider, and the **Anonymous** provider (an open mix page uses it to keep the queue moving, so playing music needs no Google account; anonymous sessions can only do that, not add, rearrange or remove songs, or save favorites).
3. Create a **Firestore** database and a **Realtime Database** (the latter is only used for the server-clock offset, which keeps the progress bar and every device's video in sync).
4. Add a Web app and copy its config values.
5. Optional: restrict sign-in to your company. In Firestore create document `config/app` with field `allowedEmailDomain` (string, for example `acme.com`). When set, only verified emails at that domain can write. If the document or field is missing, any Google account can sign in.

## YouTube setup

Create an API key in Google Cloud Console (same project is fine), enable **YouTube Data API v3**, then restrict the key:
- Application restriction: HTTP referrers, set to your hosting domain (and any custom domain). Add `localhost:5173/*` too if you use the key for local development.
- API restriction: YouTube Data API v3 only.

Search uses about 100 searches/day company-wide on the free quota. Pasting a YouTube link always works and costs far less. A quota increase can be requested from Google.

## Configuration

```bash
cp .env.example .env
```

The example file works as is with the local emulators (demo project `demo-office-mix`); only `VITE_YT_API_KEY` must be filled in for search and link lookups. For production, replace the `VITE_FB_*` values with the Firebase web app's config, set `VITE_YT_API_KEY`, optionally `VITE_ALLOWED_EMAIL_DOMAIN` (only a Google sign-in hint; the real restriction is `config/app` above), and set `VITE_USE_EMULATORS=false` (or remove it).

## Local development with emulators

The emulators use non-default ports because the defaults clash on some machines: auth 19099, firestore 18080, database 19000, UI 14000. The local project id is `demo-office-mix`, so nothing touches a real project.

Terminal 1:

```bash
npm run emulators
```

Terminal 2 (with `VITE_USE_EMULATORS=true` in `.env`):

```bash
npm run dev
```

Open http://localhost:5173. Google sign-in works against the auth emulator: a popup lets you create fake accounts. Emulator UI: http://localhost:14000.

With the emulators running, optionally add two empty groups (Engineering and Sales) to start with:

```bash
npm run seed
```

## Tests

```bash
npm test             # unit tests
npm run test:rules   # Firestore rules tests (starts the emulator itself, needs Java)
```

## Deploy

1. Log in and point the CLI at your real project (`.firebaserc` in this repo already names one as the default, and a plain `firebase deploy` goes there; the emulator commands use `demo-office-mix` whatever it says):

   ```bash
   npx firebase login
   npx firebase use --add <your-project-id>
   ```

2. In `.env`, set `VITE_FB_PROJECT_ID`, `VITE_FB_API_KEY`, `VITE_FB_AUTH_DOMAIN`, `VITE_FB_DATABASE_URL` and `VITE_FB_APP_ID` to the real project's web app config, and `VITE_USE_EMULATORS=false`.
3. Custom domain: add it under Firebase console → Authentication → Settings → **Authorized domains**, add it to the YouTube key's HTTP referrers, and set `VITE_FB_AUTH_DOMAIN` to the domain the app is served from (so the sign-in redirect fallback works on browsers that block third-party storage).
4. Build and deploy:

   ```bash
   npm run build && npx firebase deploy
   ```

This publishes Hosting, Firestore rules and indexes, and Realtime Database rules.

### Automatic deploys

[`deploy.yml`](.github/workflows/deploy.yml) runs the tests on every push. On `master`, when they pass, it publishes everything above to the live project. Set it up once:

1. In [Google Cloud Shell](https://shell.cloud.google.com), signed in as the project's owner:

   ```bash
   git clone https://github.com/wmanintu/youtube-queue && bash youtube-queue/scripts/setup-deploy.sh
   ```

   No password or key is stored on GitHub: Google accepts a deploy only from this repository's `master` branch.
2. Save the contents of the live `.env` as a repository secret named `PRODUCTION_ENV` ([add it here](https://github.com/wmanintu/youtube-queue/settings/secrets/actions/new)).
3. Under **Actions → Test and deploy**, press **Run workflow** on `master`. Until step 2 is done, the deploy is skipped with a warning.

## Groups and profiles

- **Account menu:** signed in, the top bar shows only your avatar (or your first initial). Tapping it opens a menu with **My profile** and **Sign out**; tapping outside or pressing Esc closes it.
- **Top bar:** **Home** (the list of every group, with which ones are playing) and **Discover** on the left; the light/dark theme button and your avatar menu (or **Sign in**) on the right. On phones the theme button sits next to the menu button. To switch rooms, go Home and pick another group.

- **Repeat:** the **Repeat** button under the video is on or off for the whole room. On (green), the current video plays again each time it ends, until someone turns it off; off, the queue goes on. Anyone can see it; only signed-in people can change it. A song YouTube won't play is skipped, never repeated.
- **Skip:** signed-in people can skip the song that's playing (**Skip** under the video, next to Repeat). It skips for the whole room, at once, and History marks it "skipped". A skipped song is never repeated.
- **Copy title:** the copy icon right after the Now playing title copies the video's title (a tick shows when it worked).
- **Music charts (Discover):** **Top 10** (the most-viewed songs on YouTube's music chart) and **Trending** (that chart in YouTube's own order), for a country you pick; YouTube has no worldwide chart. Shorts and live streams are left out. Each browser asks YouTube at most once per country every 3 hours (1 unit of quota). Signed-in people can add a chart song to a room.
- **Genres (Discover):** under the charts, pick a genre (Pop, Hip-hop, R&B, Rock, Latin, K-pop & Asian, Electronic, Country, Indie, Soul, Reggae, Jazz, Classical, Christian) to see its 10 most-viewed songs from the last year, using YouTube's own music genre topics. A genre loads only when picked (a YouTube search costs 100 of the 10,000 daily quota units) and each browser remembers it for 12 hours.
- **Room page layout:** the video, Now playing and a list under them. The list is **Up next**; the clock icon beside its heading switches it to the room's **History** (last 24 hours) and back. On a computer, signed-in people get song search in its own column on the right (results listed right there); on phones the **Add a song** button next to the clock shows the search in place of the list. Up next says how long the queue is and roughly when each song plays (not while Repeat is on). Removing a song takes two presses: ✕, then **Remove?**. The music never stops. There is no separate History page any more (old links open the room).
- **Music on the mix page:** each mix page shows the room's music video and plays it with sound, at the same spot on every device with the page open (no sign-in needed). It re-syncs if it drifts more than 3 s. The speaker/mute button and the volume slider under the video are per device and remembered. If the browser wants a tap before it plays sound, a **Tap for sound** button shows. Open another room and you hear that room instead.
- **Discover** starts with a card per group: what it is playing now and its last 5 songs (24 h), each with **↺ Queue again** and ☆, plus **See all** for the group's full History.

- **New group:** signed-in people use **+ New group** on the home page. The name becomes the address (`/g/design-team`); names must be unique. After creating it you land on the new group's mix.
- **Profile picture:** signed-in people tap their avatar in the top bar, choose **My profile**, and tap **Change picture**. The picture is cropped to a 256 × 256 square in the browser and saved on their profile (`users/{uid}.customPhoto`, a small JPEG; no Firebase Storage needed). **Use my Google picture** goes back to the Google account picture. Others see it only where they already see the profile: on Discover and the shared favorites page, when favorites are public.

## Keeping the queue moving

There is no separate player screen any more. One open mix page per room quietly keeps the queue moving: it starts the first song when something is queued, moves to the next one when a song ends, and skips songs YouTube won't play outside its site. It picks itself: any open page takes the job when no other page has checked in for 90 s, or when songs are waiting and nobody starts them for 3 s (or a **Skip** goes unanswered that long), and gives it up when it closes or switches room. Signed-out visitors get an anonymous Firebase session for this. The old address `/g/<slug>/speaker` now just opens the mix page.

For an unattended office screen, open the mix page in Chrome so it can play sound without a tap:

```bash
chrome --autoplay-policy=no-user-gesture-required --kiosk https://<site>/g/<slug>
```

## Known limits

- **Anyone signed in can rearrange any queued song**, not only their own; a song can be removed only by the person who added it or the music space's creator. That suits a trusted office; turn on the company email domain restriction to keep it to colleagues. Adding is limited to 1 song per account every 10 s.
- **No IP-based limits.** Firestore rules can't see client IPs, and office NAT puts everyone on one IP anyway.
- **Sound plays on every device with the mix page open.** Use the mute button on devices that should stay quiet; that choice is remembered on the device.
- The queue only moves while at least one device has the room's mix page open. With none open, the room shows as quiet and starts again from the next queued song when someone opens it.
- When the page that keeps the queue moving is closed without warning (a crash, a lost connection), the current song plays on; another open page takes over about 20 s after it ends at the latest (3 s if nothing was playing, or if someone presses **Skip**).
- History (`/g/<slug>/history`, linked from each mix page) keeps the songs played in the last 24 hours. Signed-in people can put a song from there back into the queue with **↺ Queue again** (it goes to the end, after the same checks as any add: still embeddable, not already queued or playing, 1 add per 10 s).

## License

MIT License. Copyright (c) 2026 Wut Manintu. See [LICENSE](LICENSE).

Built with Vue, Vue Router, Pinia, Vite, Bulma and Bootstrap Icons (MIT), IBM Plex and Audiowide fonts (OFL-1.1), and Firebase (Apache-2.0). Music videos play from YouTube under its Terms of Service.
