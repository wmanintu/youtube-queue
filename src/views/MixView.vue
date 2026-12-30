<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import { watchGroupBySlug } from '../services/groups.js'
import { moveSong, removeSong, watchQueue } from '../services/queue.js'
import { canRemoveSong, movedPos, toMillis, visibleNowPlaying } from '../lib/queue.js'
import { watchServerOffset } from '../services/serverTime.js'
import NowPlaying from '../components/NowPlaying.vue'
import UpNextList from '../components/UpNextList.vue'
import RoomSettings from '../components/RoomSettings.vue'
import ShareSpace from '../components/ShareSpace.vue'
import PlayHistory from '../components/PlayHistory.vue'
import AddSongPanel from '../components/AddSongPanel.vue'
import MixPlayer from '../components/MixPlayer.vue'
import RepeatButton from '../components/RepeatButton.vue'
import SkipButton from '../components/SkipButton.vue'
import { useMixDriver } from '../composables/useMixDriver.js'
import RemoveSongButton from '../components/RemoveSongButton.vue'
import RoomSkeleton from '../components/RoomSkeleton.vue'
import { usePageTitle } from '../lib/pageTitle.js'
import { t } from '../lib/i18n.js'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const group = ref(null)
const loaded = ref(false)
const deleting = ref(false) // this person is deleting the space
const songs = ref([])
const songsLoaded = ref(false)
const showSearch = ref(false) // phones: the search box opens from an icon
const offsetMs = ref(0)
const opError = ref('') // why the last move or remove failed
const nowTick = ref(Date.now())
let unsubOffset = null
let tickTimer = null
onMounted(() => {
  unsubOffset = watchServerOffset((ms) => (offsetMs.value = ms))
  tickTimer = setInterval(() => (nowTick.value = Date.now()), 5_000)
})

let unsubGroup = null
let unsubQueue = null
let watchedGroupId = null

function stopGroupData() {
  if (unsubQueue) unsubQueue()
  unsubQueue = null
  watchedGroupId = null
  songs.value = []
  songsLoaded.value = false
}

watch(
  () => route.params.slug,
  (slug) => {
    if (!slug) return // leaving for another page
    if (unsubGroup) unsubGroup()
    stopGroupData()
    showSearch.value = false
    opError.value = ''
    group.value = null
    loaded.value = false
    deleting.value = false
    unsubGroup = watchGroupBySlug(slug, (g) => {
      if (!g && deleting.value) return // on the way home: no "not found" in between
      group.value = g
      loaded.value = true
      if (!g) return stopGroupData()
      if (g.id === watchedGroupId) return
      stopGroupData()
      watchedGroupId = g.id
      unsubQueue = watchQueue(g.id, (s) => {
        songs.value = s
        songsLoaded.value = true
      })
    })
  },
  { immediate: true },
)
// One open mix page per room keeps the queue moving (see useMixDriver).
const driver = useMixDriver({ group, songs, serverNow: () => Date.now() + offsetMs.value })

onBeforeUnmount(() => {
  if (unsubOffset) unsubOffset()
  clearInterval(tickTimer)
  if (unsubGroup) unsubGroup()
  stopGroupData()
})



// ---- Reorder / remove (signed in) ----
// Changes show at once (Firestore applies them here first, and takes them back if
// the server refuses), so the buttons never wait for the server.
async function run(op) {
  opError.value = ''
  try {
    await op()
  } catch (e) {
    console.error(e)
    opError.value = e?.code === 'permission-denied'
      ? t('mix.errSignIn')
      : t('mix.errQueue')
  }
}
// i = index in the full queue (songs); dir -1 = up, +1 = down.
function move(i, dir) {
  const pos = movedPos(songs.value, i, dir)
  if (pos == null) return
  const song = songs.value[i]
  run(() => moveSong(group.value.id, song.id, pos))
}
function remove(song) {
  run(() => removeSong(group.value.id, song.id))
}

const queuedIds = computed(() => songs.value.map((s) => s.id))
const shownNowPlaying = computed(() => visibleNowPlaying(group.value, nowTick.value + offsetMs.value))
const nowPlayingId = computed(() => group.value?.nowPlaying?.videoId ?? null)
// Nothing playing yet: the first queued song shows in "Now playing" right away
// (waiting to start), and "Up next" lists the rest.
const firstWaiting = computed(() => (!shownNowPlaying.value && songs.value.length ? songs.value[0] : null))
const upNextStart = computed(() => (firstWaiting.value ? 1 : 0))
// Seconds until the first song under "Up next" starts. Not known while repeat is on.
const waitSec = computed(() => {
  if ((group.value?.repeat ?? 'off') !== 'off') return null
  if (firstWaiting.value) return firstWaiting.value.durationSec || 0
  const np = shownNowPlaying.value
  if (!np) return 0
  const started = toMillis(np.startedAt)
  const pos = Number.isFinite(started) ? (nowTick.value + offsetMs.value - started) / 1000 : 0
  return Math.max(0, (np.durationSec || 0) - Math.max(0, pos))
})
const upNextTotal = computed(() => {
  const list = songs.value.slice(upNextStart.value)
  if (!list.length) return ''
  const min = Math.max(1, Math.round(list.reduce((sum, s) => sum + (s.durationSec || 0), 0) / 60))
  return t(list.length === 1 ? 'queue.totalOne' : 'queue.total', { n: list.length, min })
})
usePageTitle(() => {
  const g = group.value
  if (!g) return loaded.value ? t('mix.notFound') : ''
  return shownNowPlaying.value ? `▶ ${shownNowPlaying.value.title} · ${g.name}` : g.name
})
const queuedSet = computed(() => new Set(queuedIds.value))

// Wide screens: History beside the video. Phones/tablets: Up next / History tabs.
const WIDE = '(min-width: 1024px)'
const wideQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(WIDE) : null
const wide = ref(!!wideQuery?.matches)
const onWide = (e) => (wide.value = e.matches)
onMounted(() => wideQuery?.addEventListener?.('change', onWide))
onBeforeUnmount(() => wideQuery?.removeEventListener?.('change', onWide))
// The spot under the video shows one thing at a time: Up next, or (clock icon)
// the room's History, or (phones, search icon) the song search. Pressing the
// lit icon again goes back to Up next.
const showHistory = ref(false)
const searching = computed(() => auth.isSignedIn && !wide.value && showSearch.value)

// Phones: the search icon shows the search box and puts the cursor in it.
const search = ref(null)
async function toggleSearch() {
  showSearch.value = !showSearch.value
  if (showSearch.value) {
    showHistory.value = false
    await nextTick(); search.value?.focus()
  }
}
function toggleHistory() {
  showHistory.value = !showHistory.value
  if (showHistory.value) showSearch.value = false
}
// Signed out: "Sign in to add" sits where the search would be. Only once the sign-in
// state is known, so it never flashes for signed-in people.
const offerSignIn = computed(() => auth.ready && !auth.isSignedIn)
let searchAfterSignIn = false
function signInToAdd() {
  searchAfterSignIn = true
  auth.signIn()
}
watch(() => auth.isSignedIn, (on) => {
  if (!on) showSearch.value = false
  else if (searchAfterSignIn && !wide.value && !showSearch.value) toggleSearch()
  searchAfterSignIn = false
})
</script>

<template>
  <section class="section mix-view">
    <RoomSkeleton v-if="!loaded" :key="route.params.slug" />
    <div v-else-if="!group" class="mix-missing fade-in">
      <h1 class="title">{{ t('mix.notFound') }}</h1>
      <p>{{ t('mix.notFoundText', { slug: route.params.slug }) }}</p>
      <RouterLink class="button is-primary mt-5" to="/">{{ t('notFound.home') }}</RouterLink>
    </div>
    <template v-else>
      <div :key="`head-${group.id}`" class="mix-head fade-in">
        <h1 class="title mb-0">{{ group.name }}</h1>
        <div class="mix-head-tools">
          <ShareSpace :group="group" />
          <RoomSettings :group="group" @deleting="deleting = true" @failed="deleting = false" @deleted="router.push('/')" />
        </div>
      </div>
      <div :key="group.id" class="columns mix-columns fade-in">
        <div class="column mix-main">
          <MixPlayer
            :now-playing="shownNowPlaying"
            @ended="driver.onEnded"
            @error="(e) => driver.onError(e.videoId, e.code)"
          >
            <template #controls>
              <RepeatButton :group-id="group.id" :mode="group.repeat || 'off'" />
              <SkipButton :group-id="group.id" :now-playing="shownNowPlaying" />
            </template>
          </MixPlayer>
          <NowPlaying :now-playing="shownNowPlaying || firstWaiting" :pending="!!firstWaiting" :group-id="group.id">
            <div v-if="firstWaiting && auth.isSignedIn" class="buttons has-addons mt-2 mb-0 queue-actions first-actions">
              <button class="button is-small move-down" type="button" :aria-label="t('queue.moveDown')" :title="t('queue.moveDown')"
                :disabled="songs.length < 2" @click="move(0, 1)"><span class="icon" aria-hidden="true"><i class="bi bi-arrow-down"></i></span></button>
              <RemoveSongButton v-if="canRemoveSong(firstWaiting, auth.user, group.createdBy)" :key="firstWaiting.id" :title="firstWaiting.title" @remove="remove(firstWaiting)" />
            </div>
          </NowPlaying>

          <div class="queue-head slash-head mt-6">
            <div>
              <h2 class="title is-5 mb-0 list-title">{{ searching ? t('mix.addSong') : showHistory ? t('mix.history') : t('mix.upNext') }}</h2>
              <p v-if="!searching && !showHistory && upNextTotal" class="is-size-7 has-text-grey queue-total">{{ upNextTotal }}</p>
            </div>
            <div class="queue-tools">
              <button v-if="offerSignIn && !wide" class="button is-small is-primary sign-in-add" type="button" @click="signInToAdd">{{ t('signin.add') }}</button>
              <button v-if="auth.isSignedIn && !wide" class="button is-small search-toggle" :class="{ 'is-primary': !searching }" type="button"
                :aria-expanded="searching" :title="searching ? t('mix.backToList') : t('mix.pasteLink')" @click="toggleSearch">
                <span class="icon" aria-hidden="true"><i class="bi" :class="searching ? 'bi-x-lg' : 'bi-plus-lg'"></i></span><span>{{ searching ? t('common.close') : t('mix.addSong') }}</span>
              </button>
              <button class="button is-ghost round-icon history-toggle" :class="{ 'is-on': showHistory && !searching }" type="button"
                :aria-pressed="showHistory && !searching" :aria-label="t('mix.history')" :title="showHistory ? t('mix.backToUpNext') : t('mix.showHistory')" @click="toggleHistory">
                <span class="icon" aria-hidden="true"><i class="bi bi-clock-history"></i></span>
              </button>
            </div>
          </div>

          <!-- Phones: "Add a song" shows the search here, in place of the list. -->
          <AddSongPanel
            v-if="searching"
            ref="search" class="queue-search fade-in"
            :group-id="group.id" :queued-ids="queuedIds" :now-playing-id="nowPlayingId"
          />

          <template v-else-if="showHistory">
            <p class="is-size-7 has-text-grey mb-2">{{ t('mix.historyNote') }}</p>
            <PlayHistory class="fade-in" :group="group" :queued-ids="queuedSet" />
          </template>
          <UpNextList
            v-else class="fade-in" :loading="!songsLoaded"
            :group-id="group.id" :songs="songs" :start="upNextStart" :wait-sec="waitSec" :error="opError"
            :owner-uid="group.createdBy || ''"
            @move="move" @remove="remove"
          />
        </div>

        <!-- Wide screens: song search (signed out: "Sign in to add") in its own column on the right; the music keeps playing. -->
        <aside v-if="(auth.isSignedIn || offerSignIn) && wide" class="column is-4 search-side">
          <div class="search-panel">
            <div class="slash-head mb-3"><h2 class="title is-5 mb-0">{{ t('mix.addSong') }}</h2></div>
            <AddSongPanel class="queue-search" :group-id="group.id" :queued-ids="queuedIds" :now-playing-id="nowPlayingId" />
          </div>
        </aside>
      </div>
    </template>
  </section>
</template>

<style scoped>
.mix-head-tools { display: flex; align-items: center; flex: none; }
.queue-head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.5rem; }
.queue-tools { display: flex; align-items: center; gap: 0.25rem; }
.queue-total { font-family: var(--ms-mono); }
.mix-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 1.5rem; }
.mix-head .title { min-width: 0; overflow-wrap: anywhere; }
.round-icon { color: var(--bulma-text-weak); text-decoration: none; border-radius: 9999px; width: 2.75rem; height: 2.75rem; padding: 0; }
.round-icon .icon { font-size: 1.15rem; }
.round-icon:hover { color: var(--bulma-text); background: var(--bulma-background); }
.round-icon.is-on { color: var(--ms-on-brand); background: var(--ms-brand); border-color: var(--ms-ink); }
/* The search column stays in view; its results scroll on their own. */
.search-panel { position: sticky; top: 1rem; max-height: calc(100vh - 2rem); overflow-y: auto; padding-right: 0.25rem; }
</style>
