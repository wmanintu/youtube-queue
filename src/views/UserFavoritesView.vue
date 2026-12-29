<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import AddToSpaceMenu from '../components/AddToSpaceMenu.vue'
import { watchFavorites, watchProfile } from '../services/favorites.js'
import { watchGroups } from '../services/groups.js'
import { usePageTitle } from '../lib/pageTitle.js'
import SkeletonRows from '../components/SkeletonRows.vue'
import { t } from '../lib/i18n.js'

const route = useRoute()
const auth = useAuthStore()
const profile = ref(null)
const favorites = ref([])
const favLoaded = ref(false)
const status = ref('loading') // loading | ok | private
const groups = ref([])
usePageTitle(() => (status.value === 'ok' ? t('user.title', { name: profile.value?.displayName || t('common.someone') }) : ''))
let unsubs = []
const unsubGroups = watchGroups((g) => (groups.value = g))

function stop() {
  unsubs.forEach((u) => u())
  unsubs = []
}
watch(
  () => route.params.uid,
  (uid) => {
    stop()
    status.value = 'loading'
    profile.value = null
    favorites.value = []
    favLoaded.value = false
    const priv = () => { status.value = 'private' }
    unsubs.push(watchProfile(uid, (p) => {
      if (!p) return priv()
      profile.value = p
      status.value = 'ok'
    }, priv))
    unsubs.push(watchFavorites(uid, (l) => {
      favorites.value = l
      favLoaded.value = true
    }, priv))
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  stop()
  unsubGroups()
})

</script>

<template>
  <section class="section">
    <SkeletonRows v-if="status === 'loading'" reload />
    <div v-else-if="status === 'private'" class="notification is-light private-note fade-in">{{ t('user.private') }}</div>
    <template v-else>
      <h1 class="title fade-in">{{ t('user.title', { name: profile?.displayName || t('common.someone') }) }}</h1>
      <SkeletonRows v-if="!favLoaded" />
      <p v-else-if="!favorites.length" class="has-text-grey fade-in">{{ t('user.empty') }}</p>
      <ul v-if="favorites.length" class="fade-in">
        <li v-for="f in favorites" :key="f.videoId" class="media fav-row">
          <figure v-if="f.thumbnail" class="media-left"><p class="image is-64x64"><img :src="f.thumbnail" alt="" /></p></figure>
          <div class="media-content">
            <p class="has-text-weight-semibold">{{ f.title }}</p>
            <p class="is-size-7 has-text-grey">{{ f.channelTitle }}</p>
          </div>
          <div class="media-right">
            <AddToSpaceMenu v-if="auth.user" :video="f" :groups="groups" :label="t('menu.addToSpace')" small />
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>
