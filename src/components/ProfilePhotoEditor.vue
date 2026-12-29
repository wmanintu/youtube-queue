<script setup>
import { ref } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { setProfilePhoto } from '../services/favorites.js'
import { checkImageFile, fileToAvatar } from '../lib/avatar.js'
import { t } from '../lib/i18n.js'

// The signed-in user's picture, with "Change picture" (pick an image; it is
// cropped to a square and saved on the profile) and "Use my Google picture".
const auth = useAuthStore()
const fileInput = ref(null)
const busy = ref(false)
const error = ref('')
const saved = ref('')

function pick() {
  error.value = ''
  saved.value = ''
  fileInput.value?.click()
}

async function onFile(e) {
  const file = e.target.files?.[0]
  e.target.value = '' // picking the same file again still fires change
  if (!file) return
  const problem = checkImageFile(file)
  if (problem) return (error.value = problem)
  busy.value = true
  try {
    let dataUrl
    try {
      dataUrl = await fileToAvatar(file)
    } catch {
      error.value = t('photo.errRead')
      return
    }
    await setProfilePhoto(auth.user.uid, dataUrl)
    auth.setCustomPhoto(dataUrl)
    saved.value = t('photo.updated')
  } catch (err) {
    console.error(err)
    error.value = t('photo.errSave')
  } finally {
    busy.value = false
  }
}

async function useGoogle() {
  error.value = ''
  saved.value = ''
  busy.value = true
  try {
    await setProfilePhoto(auth.user.uid, null)
    auth.setCustomPhoto('')
    saved.value = auth.user.photoURL ? t('photo.googleAgain') : t('photo.removed')
  } catch (err) {
    console.error(err)
    error.value = t('photo.errChange')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="media is-align-items-center profile-photo">
    <figure class="media-left">
      <p class="image is-96x96 avatar-wrap">
        <img v-if="auth.photo" class="is-rounded profile-avatar" :src="auth.photo" :alt="t('photo.yours')" referrerpolicy="no-referrer" />
        <span v-else class="avatar-fallback">{{ (auth.user.displayName || '?').trim().charAt(0).toUpperCase() }}</span>
      </p>
    </figure>
    <div class="media-content">
      <p class="has-text-weight-semibold mb-2">{{ auth.user.displayName || t('photo.you') }}</p>
      <div class="buttons mb-1">
        <button class="button is-primary is-small change-photo" :class="{ 'is-loading': busy }" type="button" :disabled="busy" @click="pick">
          {{ t('photo.change') }}
        </button>
        <button v-if="auth.user.customPhoto" class="button is-light is-small reset-photo" type="button" :disabled="busy" @click="useGoogle">
          {{ auth.user.photoURL ? t('photo.useGoogle') : t('photo.remove') }}
        </button>
      </div>
      <input ref="fileInput" class="is-hidden photo-input" type="file" accept="image/*" @change="onFile" />
      <p v-if="error" class="help is-danger photo-error">{{ error }}</p>
      <p v-else-if="saved" class="help is-success photo-saved">{{ saved }}</p>
      <p v-else class="help has-text-grey">{{ t('photo.help') }}</p>
    </div>
  </div>
</template>

<style scoped>
.avatar-wrap img { width: 96px; height: 96px; object-fit: cover; }
.avatar-fallback {
  display: flex; align-items: center; justify-content: center;
  width: 96px; height: 96px; border-radius: 9999px;
  background: var(--ms-brand); color: var(--ms-on-brand); font-size: 2.5rem; font-weight: 700;
}
</style>
