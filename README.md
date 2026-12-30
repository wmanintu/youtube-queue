# Music Space

**One room, one queue, every screen in sync.** Anyone in the room adds songs, and every phone, laptop and TV with the page open plays the same video at the same moment.

**[Open the live app](https://tidal-horizon-233700.firebaseapp.com/)**. No sign-in needed to watch and listen.

![A room on a wide screen: the video, what is playing now, the queue and the box to add a song](docs/images/room.png)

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

A shared music queue for each music space (a room). The room's page plays the music video (YouTube only), with sound and in sync, on every device that has it open; anyone can open it to watch, listen and see what is queued. Songs play first in, first out until the queue is empty. Signed-in people add songs, move them up or down the queue, remove them, and save favorites (public or private). Built with Vue 3, Bulma and Firebase (no server code).

## Prerequisites

- Node 24.15+ on the 24 line, or Node 26+ (`@firebase/rules-unit-testing` needs >= 24.12, `jsdom` needs ^24.15 or >= 26, `vitest` needs ^24 or >= 26)
- Java 25+ (the Firebase emulators; firebase-tools refuses older Java)
- `npx firebase login` is only needed to deploy; the emulators and tests run without it

```bash
npm install
```

## Firebase setup (one time)

1. Create a project in the [Firebase console](https://console.firebase.google.com).
2. Authentication: enable the **Google** sign-in provider, and the **Anonymous** provider (an open room page uses it to keep the queue moving, so playing music needs no Google account; anonymous sessions can only do that, not add, rearrange or remove songs, or save favorites).
3. Create a **Firestore** database and a **Realtime Database** (the latter is only used for the server-clock offset, which keeps the progress bar and every device's video in sync).
4. Add a Web app and copy its config values.
5. Optional: restrict sign-in to your company. In Firestore create document `config/app` with field `allowedEmailDomain` (string, for example `acme.com`). When set, only verified emails at that domain can write. If the document or field is missing, any Google account can sign in.
6. The site's owner can rename or delete any room. For your own copy, replace the user id in `isAdmin()` in `firestore.rules` and in `SITE_OWNER_UID` in `src/services/groups.js`; or, in the same `config/app` document, add the field `adminUid` (string) with your **User UID** from Authentication → Users.

## YouTube

Pasting a YouTube link always works and needs no key: the title and length come from YouTube's embedded player and the channel from its public oEmbed address.

**Search is optional.** To turn it on, enable **YouTube Data API v3** in Google Cloud Console, create an API key and put it in `VITE_YT_API_KEY`. The key ends up in the public site, so restrict it:
- Application restriction: **Websites**, with only your site's addresses (for example `https://your-project.firebaseapp.com/*` and `https://your-project.web.app/*`).
- API restriction: **YouTube Data API v3** only.

The free allowance is about 100 searches a day for the whole site. When it runs out, the page says so, links to the same search on YouTube, and links keep working. Each deploy checks that the key works from the live site and is refused elsewhere.

## Configuration

```bash
cp .env.example .env
```

The example file works as is with the local emulators (demo project `demo-office-mix`). For production, replace the `VITE_FB_*` values with the Firebase web app's config, optionally `VITE_YT_API_KEY` (search) and `VITE_ALLOWED_EMAIL_DOMAIN` (only a Google sign-in hint; the real restriction is `config/app` above), and set `VITE_USE_EMULATORS=false` (or remove it).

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

With the emulators running, optionally add two empty rooms (Engineering and Sales) to start with:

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
3. Custom domain: add it under Firebase console → Authentication → Settings → **Authorized domains** and set `VITE_FB_AUTH_DOMAIN` to the domain the app is served from (so the sign-in redirect fallback works on browsers that block third-party storage).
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

## Rooms and profiles

- **Account menu:** signed in, the top bar shows only your avatar (or your first initial). Tapping it opens a menu with **My profile** and **Sign out**; tapping outside or pressing Esc closes it.
- **Top bar:** **Home** (the list of every room, with which ones are playing) and **Discover** on the left; the light/dark theme button and your avatar menu (or **Sign in**) on the right. On phones the theme button sits next to the menu button. To switch rooms, go Home and pick another one.

- **Repeat:** the **Repeat** button under the video is on or off for the whole room. On (green), the current video plays again each time it ends, until someone turns it off; off, the queue goes on. Anyone can see it; only signed-in people can change it. A song YouTube won't play is skipped, never repeated.
- **Skip:** signed-in people can skip the song that's playing (**Skip** under the video, next to Repeat). It skips for the whole room, at once, and History marks it "skipped". A skipped song is never repeated.
- **Copy title:** the copy icon right after the Now playing title copies the video's title (a tick shows when it worked).
- **Room page layout:** the video, Now playing and a list under them. The list is **Up next**; the clock icon beside its heading switches it to the room's **History** (last 24 hours) and back. On a computer, signed-in people get a box to search YouTube or paste a link in its own column on the right; on phones the **Add a song** button next to the clock shows it in place of the list. Up next says how long the queue is and roughly when each song plays (not while Repeat is on). Removing a song takes two presses: ✕, then **Remove?**. The music never stops. There is no separate History page any more (old links open the room).
- **Music on the room page:** each room page shows the room's music video and plays it with sound, at the same spot on every device with the page open (no sign-in needed). It re-syncs if it drifts more than 3 s. The speaker/mute button and the volume slider under the video are per device and remembered. If the browser wants a tap before it plays sound, a **Tap for sound** button shows. Open another room and you hear that room instead.
- **Discover** starts with a card per room: what it is playing now and its last 5 songs (24 h), each with **↺ Queue again** and ☆, plus **See all** for the room's full History.

- **New music space:** signed-in people use **+ New music space** on the home page. The name becomes the address (`/g/design-team`); names must be unique. After creating it you land in the new room.
- **Rename or delete a room:** the gear next to **Share**, for whoever made the room and for the site's owner (see Firebase setup). The address stays the same after a rename; deleting removes its queue and history too.
- **Profile picture:** signed-in people tap their avatar in the top bar, choose **My profile**, and tap **Change picture**. The picture is cropped to a 256 × 256 square in the browser and saved on their profile (`users/{uid}.customPhoto`, a small JPEG; no Firebase Storage needed). **Use my Google picture** goes back to the Google account picture. Others see it only where they already see the profile: on Discover and the shared favorites page, when favorites are public.

## Keeping the queue moving

There is no separate player screen any more. One open room page per room quietly keeps the queue moving: it starts the first song when something is queued, moves to the next one when a song ends, and skips songs YouTube won't play outside its site. It picks itself: any open page takes the job when no other page has checked in for 90 s, or when songs are waiting and nobody starts them for 3 s (or a **Skip** goes unanswered that long), and gives it up when it closes or switches room. Signed-out visitors get an anonymous Firebase session for this. The old address `/g/<slug>/speaker` now just opens the room page.

For an unattended screen, open the room in Chrome so it can play sound without a tap:

```bash
chrome --autoplay-policy=no-user-gesture-required --kiosk https://<site>/g/<slug>
```

## Known limits

- **Anyone signed in can rearrange any queued song**, not only their own; a song can be removed only by the person who added it or the music space's creator. That suits people who know each other; turn on the email domain restriction to keep it to one company. Adding is limited to 1 song per account every 10 s.
- **No IP-based limits.** Firestore rules can't see client IPs, and people on the same network share one IP anyway.
- **Sound plays on every device with the room page open.** Use the mute button on devices that should stay quiet; that choice is remembered on the device.
- The queue only moves while at least one device has the room's room page open. With none open, the room shows as quiet and starts again from the next queued song when someone opens it.
- When the page that keeps the queue moving is closed without warning (a crash, a lost connection), the current song plays on; another open page takes over about 20 s after it ends at the latest (3 s if nothing was playing, or if someone presses **Skip**).
- History (`/g/<slug>/history`, linked from each room) keeps the songs played in the last 24 hours. Signed-in people can put a song from there back into the queue with **↺ Queue again** (it goes to the end, after the same checks as any add: still embeddable, not already queued or playing, 1 add per 10 s).

## License

MIT License. Copyright (c) 2026 Wut Manintu. See [LICENSE](LICENSE).

Built with Vue, Vue Router, Pinia, Vite, Bulma and Bootstrap Icons (MIT), IBM Plex and Audiowide fonts (OFL-1.1), and Firebase (Apache-2.0). Music videos play from YouTube under its Terms of Service.
