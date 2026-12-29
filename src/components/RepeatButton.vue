<script setup>
import { computed, ref } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { isRepeatOn, setRepeat } from '../services/groups.js'
import { t } from '../lib/i18n.js'

// Repeat for the whole room: on = the current video plays again each time it ends.
const props = defineProps({
  groupId: { type: String, required: true },
  mode: { type: String, default: 'off' },
})
const auth = useAuthStore()
const busy = ref(false)
const error = ref('')

const on = computed(() => isRepeatOn(props.mode))
const title = computed(() => {
  const state = on.value ? t('repeat.on') : t('repeat.off')
  return t(auth.isSignedIn ? (on.value ? 'repeat.clickOff' : 'repeat.clickOn') : 'repeat.signIn', { state })
})

async function toggle() {
  if (!auth.isSignedIn || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await setRepeat(props.groupId, !on.value)
  } catch (e) {
    console.error(e)
    error.value = t('repeat.error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button
    class="button is-ghost repeat-toggle"
    :class="{ 'is-on': on }"
    type="button"
    :aria-label="t('repeat.aria')"
    :aria-pressed="on"
    :title="title"
    :disabled="!auth.isSignedIn || busy"
    @click="toggle"
  >
    <span class="icon" aria-hidden="true"><i class="bi" :class="on ? 'bi-repeat-1' : 'bi-repeat'"></i></span>
    <span class="repeat-label">{{ t('repeat.label') }}</span>
  </button>
  <p v-if="error" class="help is-danger repeat-error" role="alert">{{ error }}</p>
</template>

<style scoped>
.repeat-error { order: 1; flex-basis: 100%; margin: 0; } /* its own line under the buttons */
.repeat-toggle { color: var(--bulma-text-weak); text-decoration: none; }
.repeat-toggle.is-on { color: var(--bulma-success, #48c78e); }
.repeat-toggle[disabled] { opacity: 0.7; }
.repeat-label { margin-left: 0.15rem; font-weight: 600; }
</style>
