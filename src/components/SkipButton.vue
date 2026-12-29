<script setup>
import { ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { requestSkip } from '../services/groups.js'
import { t } from '../lib/i18n.js'

// Skip the song that's playing, for the whole room (signed in only).
const props = defineProps({
  groupId: { type: String, required: true },
  nowPlaying: { type: Object, default: null },
})
const auth = useAuthStore()
const asked = ref(null) // the videoId we asked to skip, until the song changes
const error = ref('')
watch(() => props.nowPlaying?.videoId, (id) => { if (id !== asked.value) asked.value = null })

async function skip() {
  const np = props.nowPlaying
  if (!np || asked.value === np.videoId) return
  asked.value = np.videoId
  error.value = ''
  try {
    await requestSkip(props.groupId, np.videoId, auth.user.uid)
  } catch (e) {
    console.error(e)
    asked.value = null
    error.value = t('skip.error')
  }
}
</script>

<template>
  <button
    v-if="auth.isSignedIn"
    class="button is-ghost skip-button"
    type="button"
    :aria-label="t('skip.aria')"
    :title="asked ? t('skip.skipping') : t('skip.title')"
    :disabled="!nowPlaying || !!asked"
    @click="skip"
  >
    <span class="icon" aria-hidden="true"><i class="bi bi-skip-forward-fill"></i></span>
    <span class="skip-label">{{ asked ? t('skip.skipping') : t('skip.label') }}</span>
  </button>
  <p v-if="error" class="help is-danger skip-error" role="alert">{{ error }}</p>
</template>

<style scoped>
.skip-error { order: 1; flex-basis: 100%; margin: 0; } /* its own line under the buttons */
.skip-button { color: var(--bulma-text-weak); text-decoration: none; }
.skip-button:hover:not([disabled]) { color: var(--bulma-text); }
.skip-label { margin-left: 0.15rem; font-weight: 600; }
</style>
