<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { removeFavorite, saveFavorite, watchIsFavorite } from '../services/favorites.js'
import { t } from '../lib/i18n.js'

const props = defineProps({
  video: { type: Object, required: true }, // needs videoId, title, thumbnail (channelTitle optional)
  groupId: { type: String, default: null },
})

const auth = useAuthStore()
const saved = ref(false)
const busy = ref(false)
const error = ref('')
let unsub = null

watch(
  () => [auth.user?.uid, props.video.videoId],
  ([uid, videoId]) => {
    if (unsub) unsub()
    unsub = null
    saved.value = false
    error.value = ''
    if (uid && videoId) unsub = watchIsFavorite(uid, videoId, (v) => (saved.value = v))
  },
  { immediate: true },
)
onBeforeUnmount(() => unsub && unsub())

async function toggle() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (saved.value) await removeFavorite(auth.user.uid, props.video.videoId)
    else await saveFavorite(auth.user.uid, props.video, props.groupId)
  } catch (e) {
    console.error(e)
    error.value = t('fav.error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <!-- Signed-out people don't see it at all. -->
  <span v-if="auth.isSignedIn" class="favorite-button">
    <button
      class="button is-small is-ghost fav-toggle"
      :class="{ 'is-loading': busy }"
      type="button"
      :aria-pressed="saved"
      :aria-label="saved ? t('fav.remove') : t('fav.save')"
      :title="saved ? t('fav.remove') : t('fav.save')"
      @click="toggle"
    ><span class="icon" aria-hidden="true"><i class="bi" :class="saved ? 'bi-star-fill' : 'bi-star'"></i></span></button>
    <span v-if="error" class="help is-danger fav-error" role="alert">{{ error }}</span>
  </span>
</template>
