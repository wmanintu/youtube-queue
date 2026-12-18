<script setup>
import { ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { addFavoriteToGroup } from '../services/favorites.js'
import { addErrorMessage } from '../lib/youtube.js'
import PlayingBars from './PlayingBars.vue'
import { t } from '../lib/i18n.js'

// Puts a played song (a history entry) back at the end of a group's queue.
// state: 'playing' | 'queued' | '' — shown instead of the button when the song
// is already playing or queued in that group.
const props = defineProps({
  song: { type: Object, required: true },
  group: { type: Object, required: true },
  state: { type: String, default: '' },
})

const auth = useAuthStore()
const busy = ref(false)
const ok = ref('')
const error = ref('')
watch(() => props.song.id, () => { ok.value = ''; error.value = '' })

async function queueAgain() {
  if (busy.value) return
  busy.value = true
  ok.value = ''
  error.value = ''
  try {
    // Re-checks the video with YouTube (still embeddable, not live, not too
    // long) and that it isn't queued or playing, then adds it at the end.
    await addFavoriteToGroup(props.group, props.song, auth.user)
    ok.value = t('again.added')
  } catch (e) {
    error.value = addErrorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <!-- Signed-out people don't see it at all. -->
  <div v-if="auth.isSignedIn" class="queue-again-wrap">
    <template v-if="auth.isSignedIn">
      <span v-if="state === 'playing'" class="state-text is-playing"><PlayingBars /><span class="in-state">{{ t('again.playing') }}</span></span>
      <span v-else-if="state === 'queued'" class="state-text"><span class="in-state">{{ t('again.queued') }}</span></span>
      <button
        v-else
        class="button is-small is-ghost queue-again"
        :class="{ 'is-loading': busy }"
        type="button"
        :title="t('again.title')"
        :aria-label="t('again.aria')"
        @click="queueAgain"
      ><span class="icon" aria-hidden="true"><i class="bi bi-arrow-counterclockwise"></i></span></button>
    </template>
    <p v-if="error" class="help is-danger queue-again-error">{{ error }}</p>
    <p v-else-if="ok" class="help is-success queue-again-ok">{{ ok }}</p>
  </div>
</template>

<style scoped>
.queue-again { color: var(--bulma-text-weak); text-decoration: none; }
.queue-again:hover { color: var(--bulma-primary); }
.state-text { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.75rem; color: var(--bulma-text-weak); white-space: nowrap; padding: 0.3rem 0.25rem; }
.state-text.is-playing { color: var(--bulma-success, #48c78e); font-weight: 600; }
</style>
