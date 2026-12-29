<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import SignInPrompt from '../components/SignInPrompt.vue'
import AddToSpaceMenu from '../components/AddToSpaceMenu.vue'
import ProfilePhotoEditor from '../components/ProfilePhotoEditor.vue'
import { removeFavorite, setFavoritesPublic, watchFavorites, watchProfile } from '../services/favorites.js'
import { watchGroups } from '../services/groups.js'
import { usePageTitle } from '../lib/pageTitle.js'
import SkeletonRows from '../components/SkeletonRows.vue'
import { t } from '../lib/i18n.js'

const auth = useAuthStore()
usePageTitle(() => (auth.user ? t('me.profile') : t('me.favorites')))
const favorites = ref([])
const favLoaded = ref(false)
const isPublic = ref(false)
const error = ref('')
const copied = ref(false)
let copiedTimer = null
const shareInput = ref(null)
const groups = ref([])
let unsubs = []
const unsubGroups = watchGroups((g) => (groups.value = g))

const shareLink = computed(() => (auth.user ? `${location.origin}/u/${auth.user.uid}` : ''))

function stop() {
  unsubs.forEach((u) => u())
  unsubs = []
}
watch(
  () => auth.user?.uid,
  (uid) => {
    stop()
    favorites.value = []
    favLoaded.value = false
    isPublic.value = false
    if (!uid) return
    unsubs.push(watchFavorites(uid, (l) => {
      favorites.value = l
      favLoaded.value = true
    }, () => {
      error.value = t('me.errLoad')
      favLoaded.value = true
    }))
    unsubs.push(watchProfile(uid, (p) => (isPublic.value = p?.favoritesPublic === true), () => {}))
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearTimeout(copiedTimer)
  stop()
  unsubGroups()
})

async function toggle(e) {
  error.value = ''
  const next = e.target.checked
  try {
    await setFavoritesPublic(auth.user.uid, next)
  } catch {
    e.target.checked = !next
    error.value = t('me.errSetting')
  }
}
async function remove(f) {
  error.value = ''
  try {
    await removeFavorite(auth.user.uid, f.videoId)
  } catch {
    error.value = t('me.errRemove')
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(shareLink.value)
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied.value = false), 2000)
  } catch {
    shareInput.value?.select()
  }
}
</script>

<template>
  <section class="section">
    <h1 class="title">{{ auth.user ? t('me.profile') : t('me.favorites') }}</h1>
    <SkeletonRows v-if="!auth.user && !auth.ready" />
    <div v-else-if="!auth.user" class="fade-in"><SignInPrompt action="save" /></div>
    <template v-else>
      <ProfilePhotoEditor />
      <h2 class="title is-4 mt-6 slash-head">{{ t('me.favorites') }}</h2>
      <p v-if="error" class="notification is-danger is-light">{{ error }}</p>
      <div class="field">
        <input id="fav-public" type="checkbox" class="switch" :checked="isPublic" @change="toggle" />
        <label for="fav-public">{{ t('me.public') }}</label>
      </div>
      <div v-if="isPublic" class="field has-addons share-link">
        <div class="control is-expanded">
          <input ref="shareInput" class="input" type="text" readonly :value="shareLink" @focus="$event.target.select()" />
        </div>
        <div class="control">
          <button class="button is-info copy-link" type="button" @click="copy">{{ copied ? t('common.copied') : t('common.copy') }}</button>
        </div>
      </div>
      <SkeletonRows v-if="!favLoaded" />
      <p v-else-if="!favorites.length" class="has-text-grey fade-in">{{ t('me.emptyBefore') }} <i class="bi bi-star" role="img" :aria-label="t('me.emptyStar')"></i> {{ t('me.emptyAfter') }}</p>
      <ul v-if="favorites.length" class="fav-list fade-in">
        <li v-for="f in favorites" :key="f.videoId" class="media fav-row">
          <figure v-if="f.thumbnail" class="media-left"><p class="image is-64x64"><img :src="f.thumbnail" alt="" /></p></figure>
          <div class="media-content">
            <p class="has-text-weight-semibold">{{ f.title }}</p>
            <p class="is-size-7 has-text-grey">{{ f.channelTitle }}</p>
          </div>
          <div class="media-right">
            <div class="buttons are-small is-justify-content-flex-end">
              <AddToSpaceMenu :video="f" :groups="groups" :label="t('menu.addToSpace')" />
              <button class="button is-light remove-fav" type="button" @click="remove(f)">{{ t('common.remove') }}</button>
            </div>
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>
