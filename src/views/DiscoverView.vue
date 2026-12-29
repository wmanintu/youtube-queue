<script setup>
import { onBeforeUnmount, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { countFavorites, watchPublicProfiles } from '../services/favorites.js'
import { profilePhoto } from '../lib/avatar.js'
import { watchGroups } from '../services/groups.js'
import GroupHistoryCard from '../components/GroupHistoryCard.vue'
import MusicCharts from '../components/MusicCharts.vue'
import { usePageTitle } from '../lib/pageTitle.js'
import { t } from '../lib/i18n.js'

usePageTitle(() => t('discover.title'))

const profiles = ref([])
const counts = ref({})
const error = ref('')
const loaded = ref(false)

const unsub = watchPublicProfiles(
  (list) => {
    profiles.value = list
    loaded.value = true
    for (const p of list) {
      if (counts.value[p.uid] !== undefined) continue
      counts.value[p.uid] = null
      countFavorites(p.uid).then((n) => (counts.value[p.uid] = n)).catch(() => {})
    }
  },
  () => (error.value = t('discover.errShared')),
)
onBeforeUnmount(unsub)

// Each group's playlist history (one card per group).
const groups = ref([])
const groupsLoaded = ref(false)
const unsubGroups = watchGroups((g) => { groups.value = g; groupsLoaded.value = true })
onBeforeUnmount(unsubGroups)
</script>

<template>
  <section class="section">
    <h1 class="title">{{ t('discover.title') }}</h1>

    <MusicCharts />

    <h2 class="title is-4 mt-6 slash-head">{{ t('discover.spacesTitle') }}</h2>
    <p class="subtitle is-6 has-text-grey">{{ t('discover.spacesNote') }}</p>
    <p v-if="groupsLoaded && !groups.length" class="has-text-grey groups-empty">{{ t('discover.spacesEmpty') }}</p>
    <div class="columns is-multiline">
      <GroupHistoryCard v-for="g in groups" :key="g.id" :group="g" />
    </div>

    <h2 class="title is-4 mt-6 slash-head">{{ t('discover.sharedTitle') }}</h2>
    <p class="subtitle is-6 has-text-grey">{{ t('discover.sharedNote') }}</p>
    <p v-if="error" class="notification is-danger is-light">{{ error }}</p>
    <p v-else-if="loaded && !profiles.length" class="has-text-grey">{{ t('discover.sharedEmpty') }}</p>
    <div class="columns is-multiline">
      <div v-for="p in profiles" :key="p.uid" class="column is-12-mobile is-6-tablet is-4-desktop profile-card">
        <RouterLink :to="`/u/${p.uid}`" class="media profile-link">
          <figure class="media-left">
            <p class="image is-48x48">
              <img v-if="profilePhoto(p)" class="is-rounded" :src="profilePhoto(p)" alt="" referrerpolicy="no-referrer" />
              <span v-else class="avatar-fallback">{{ (p.displayName || '?').trim().charAt(0).toUpperCase() }}</span>
            </p>
          </figure>
          <div class="media-content">
            <p class="has-text-weight-semibold">{{ p.displayName || t('common.someone') }}</p>
            <p v-if="counts[p.uid] != null" class="is-size-7 has-text-grey">
              {{ t(counts[p.uid] === 1 ? 'discover.song' : 'discover.songs', { n: counts[p.uid] }) }}
            </p>
          </div>
        </RouterLink>
      </div>
    </div>
  </section>
</template>
