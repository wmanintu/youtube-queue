<script setup>
import { useAuthStore } from '../stores/auth.js'
import { t } from '../lib/i18n.js'

defineProps({
  action: { type: String, default: 'add', validator: (v) => ['add', 'save', 'rearrange'].includes(v) },
  // Small inline button (song rows) instead of a full-width one.
  compact: { type: Boolean, default: false },
})
const auth = useAuthStore()
</script>

<template>
  <button
    class="button is-light sign-in-prompt"
    :class="compact ? 'is-small' : 'is-fullwidth'"
    type="button"
    @click="auth.signIn()"
  >
    {{ t(`signin.${action}`) }}
  </button>
</template>
