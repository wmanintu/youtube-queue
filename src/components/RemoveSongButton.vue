<script setup>
// ✕ on a queued song. The first press asks "Remove?" in place; the second does it.
// It goes back by itself after a few seconds, or when the focus moves on.
import { onBeforeUnmount, ref } from 'vue'
import { t } from '../lib/i18n.js'

const props = defineProps({ title: { type: String, default: '' } })
const emit = defineEmits(['remove'])
const ASK_MS = 4_000
const asking = ref(false)
let timer = null

function reset() {
  clearTimeout(timer)
  asking.value = false
}
function press() {
  if (asking.value) {
    reset()
    emit('remove')
    return
  }
  asking.value = true
  timer = setTimeout(reset, ASK_MS)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button
    class="button is-small remove-song" :class="{ 'is-asking': asking }" type="button"
    :aria-label="asking ? t('queue.confirmRemove', { title: props.title }) : t('queue.remove')"
    :title="asking ? t('queue.confirmRemove', { title: props.title }) : t('queue.remove')"
    @click="press" @blur="reset" @keydown.esc="reset"
  >
    <span v-if="asking">{{ t('queue.removeAsk') }}</span>
    <span v-else class="icon" aria-hidden="true"><i class="bi bi-x-lg"></i></span>
  </button>
</template>

<style scoped>
.button.remove-song.is-asking { background: var(--ms-brand); color: var(--ms-on-brand); }
</style>
