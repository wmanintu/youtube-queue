<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import { watchGroupBySlug } from '../services/groups.js'
import { moveSong, removeSong, watchQueue } from '../services/queue.js'
import { canRemoveSong, movedPos, visibleNowPlaying } from '../lib/queue.js'
import { watchServerOffset } from '../services/serverTime.js'
import NowPlaying from '../components/NowPlaying.vue'
import UpNextList from '../components/UpNextList.vue'
import ShareSpace from '../components/ShareSpace.vue'
import PlayHistory from '../components/PlayHistory.vue'
import AddSongPanel from '../components/AddSongPanel.vue'
import MixPlayer from '../components/MixPlayer.vue'
import RepeatButton from '../components/RepeatButton.vue'
import SkipButton from '../components/SkipButton.vue'
import { useMixDriver } from '../composables/useMixDriver.js'
import { t } from '../lib/i18n.js'

const route = useRoute()
const auth = useAuthStore()

const group = ref(null)
const loaded = ref(false)
const songs = ref([])
const showSearch = ref(false) // phones: the search box opens from an icon
const offsetMs = ref(0)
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
}

watch(
  () => route.params.slug,
  (slug) => {
    if (unsubGroup) unsubGroup()
    stopGroupData()
    showSearch.value = false
    group.value = null
    loaded.value = false
    unsubGroup = watchGroupBySlug(slug, (g) => {
      group.value = g
      loaded.value = true
      if (!g) return stopGroupData()
      if (g.id === watchedGroupId) return
      stopGroupData()
      watchedGroupId = g.id
      unsubQueue = watchQueue(g.id, (s) => (songs.value = s))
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
const busyId = ref(null)
const opError = ref('')
async function run(songId, op) {
  if (busyId.value) return
  busyId.value = songId
  opError.value = ''
  try {
    await op()
  } catch (e) {
    console.error(e)
    opError.value = e?.code === 'permission-denied'
      ? t('mix.errSignIn')
      : t('mix.errQueue')
  } finally {
    busyId.value = null
  }
}
// i = index in the full queue (songs); dir -1 = up, +1 = down.
function move(i, dir) {
  const pos = movedPos(songs.value, i, dir)
  if (pos == null) return
  const song = songs.value[i]
  run(song.id, () => moveSong(group.value.id, song.id, pos))
}
function remove(song) {
  if (!window.confirm(t('mix.confirmRemove', { title: song.title }))) return
  run(song.id, () => removeSong(group.value.id, song.id))
}

const queuedIds = computed(() => songs.value.map((s) => s.id))
const shownNowPlaying = computed(() => visibleNowPlaying(group.value, nowTick.value + offsetMs.value))
const nowPlayingId = computed(() => group.value?.nowPlaying?.videoId ?? null)
// Nothing playing yet: the first queued song shows in "Now playing" right away
// (waiting to start), and "Up next" lists the rest.
const firstWaiting = computed(() => (!shownNowPlaying.value && songs.value.length ? songs.value[0] : null))
const upNextStart = computed(() => (firstWaiting.value ? 1 : 0))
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
watch(() => auth.isSignedIn, (on) => { if (!on) showSearch.value = false })
</script>

<template>
  <section class="section mix-view">
    <p v-if="!loaded" class="has-text-grey">{{ t('mix.loading') }}</p>
    <div v-else-if="!group" class="mix-missing">
      <h1 class="title">{{ t('mix.notFound') }}</h1>
      <p>{{ t('mix.notFoundText', { slug: route.params.slug }) }}</p>
    </div>
    <template v-else>
      <div class="mix-head">
        <h1 class="title mb-0">{{ group.name }}</h1>
        <ShareSpace :group="group" />
      </div>
      <div class="columns mix-columns">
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
                :disabled="songs.length < 2 || !!busyId" @click="move(0, 1)"><span class="icon" aria-hidden="true"><i class="bi bi-arrow-down"></i></span></button>
              <button v-if="canRemoveSong(firstWaiting, auth.user, group.createdBy)" class="button is-small remove-song" type="button" :aria-label="t('queue.remove')"
                :title="t('queue.remove')" :disabled="!!busyId" @click="remove(firstWaiting)"><span class="icon" aria-hidden="true"><i class="bi bi-x-lg"></i></span></button>
            </div>
          </NowPlaying>

          <div class="queue-head slash-head mt-6">
            <h2 class="title is-5 mb-0 list-title">{{ searching ? t('mix.addSong') : showHistory ? t('mix.history') : t('mix.upNext') }}</h2>
            <div class="queue-tools">
              <button v-if="auth.isSignedIn && !wide" class="button is-ghost round-icon search-toggle" :class="{ 'is-on': searching }" type="button"
                :aria-expanded="searching" :aria-label="t('mix.searchSong')" :title="searching ? t('mix.hideSearch') : t('mix.searchSong')" @click="toggleSearch">
                <span class="icon" aria-hidden="true"><i class="bi bi-search"></i></span>
              </button>
              <button class="button is-ghost round-icon history-toggle" :class="{ 'is-on': showHistory && !searching }" type="button"
                :aria-pressed="showHistory && !searching" :aria-label="t('mix.history')" :title="showHistory ? t('mix.backToUpNext') : t('mix.showHistory')" @click="toggleHistory">
                <span class="icon" aria-hidden="true"><i class="bi bi-clock-history"></i></span>
              </button>
            </div>
          </div>

          <!-- Phones: the search icon shows the search here, in place of the list. -->
          <AddSongPanel
            v-if="searching"
            ref="search" class="queue-search"
            :group-id="group.id" :queued-ids="queuedIds" :now-playing-id="nowPlayingId"
          />

          <template v-else-if="showHistory">
            <p class="is-size-7 has-text-grey mb-2">{{ t('mix.historyNote') }}</p>
            <PlayHistory :group="group" :queued-ids="queuedSet" />
          </template>
          <UpNextList
            v-else
            :group-id="group.id" :songs="songs" :start="upNextStart" :busy="!!busyId" :error="opError"
            :owner-uid="group.createdBy || ''"
            @move="move" @remove="remove"
          />
        </div>

        <!-- Wide screens: song search in its own column on the right; the music keeps playing. -->
        <aside v-if="auth.isSignedIn && wide" class="column is-4 search-side">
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
.queue-head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.5rem; }
.queue-tools { display: flex; gap: 0.25rem; }
.mix-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 1.5rem; }
.mix-head .title { min-width: 0; overflow-wrap: anywhere; }
.round-icon { color: var(--bulma-text-weak); text-decoration: none; border-radius: 9999px; width: 2.75rem; height: 2.75rem; padding: 0; }
.round-icon .icon { font-size: 1.15rem; }
.round-icon:hover { color: var(--bulma-text); background: var(--bulma-background); }
.round-icon.is-on { color: var(--ms-on-brand); background: var(--ms-brand); border-color: var(--ms-ink); }
/* The search column stays in view; its results scroll on their own. */
.search-panel { position: sticky; top: 1rem; max-height: calc(100vh - 2rem); overflow-y: auto; padding-right: 0.25rem; }
</style>
