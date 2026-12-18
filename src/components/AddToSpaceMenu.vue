<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { addFavoriteToGroup } from '../services/favorites.js'
import { addErrorMessage } from '../lib/youtube.js'
import { t } from '../lib/i18n.js'

// "Add to…" like YouTube's Save menu: the button opens a small list of music
// spaces right under it; picking one queues the song there. One space per pick.
const props = defineProps({
  video: { type: Object, required: true },
  groups: { type: Array, default: () => [] },
  label: { type: String, default: '' }, // '' = icon-only button
  small: { type: Boolean, default: false },
})
const emit = defineEmits(['added'])

const auth = useAuthStore()
const open = ref(false)
const busyId = ref(null)
const error = ref('')
const done = ref('') // "Added to …", shown next to the button for a moment
const root = ref(null)
let doneTimer = null

function toggle() {
  open.value = !open.value
  error.value = ''
  done.value = ''
}
function close() { if (!busyId.value) open.value = false }
const onDocPointer = (e) => { if (open.value && root.value && !root.value.contains(e.target)) close() }
const onKey = (e) => { if (e.key === 'Escape') close() }
onMounted(() => { document.addEventListener('pointerdown', onDocPointer); document.addEventListener('keydown', onKey) })
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointer)
  document.removeEventListener('keydown', onKey)
  clearTimeout(doneTimer)
})

async function pick(group) {
  if (busyId.value) return
  busyId.value = group.id
  error.value = ''
  try {
    await addFavoriteToGroup(group, props.video, auth.user)
    done.value = t('menu.added', { name: group.name })
    emit('added', group)
    busyId.value = null
    open.value = false
    clearTimeout(doneTimer)
    doneTimer = setTimeout(() => (done.value = ''), 3000)
  } catch (e) {
    error.value = addErrorMessage(e)
    busyId.value = null
  }
}
</script>

<template>
  <div v-if="auth.isSignedIn" ref="root" class="add-to-space">
    <span v-if="done" class="added-note" role="status"><i class="bi bi-check2" aria-hidden="true"></i> {{ done }}</span>
    <button
      class="button add-to-mix" :class="label ? ['is-primary', small ? 'is-small' : ''] : 'bare-plus'"
      type="button" aria-haspopup="menu" :aria-expanded="open"
      :aria-label="label || t('menu.addToSpace')" :title="t('menu.addToSpace')"
      @click="toggle"
    >
      <span class="icon" aria-hidden="true"><i class="bi bi-plus-lg"></i></span>
      <span v-if="label">{{ label }}</span>
    </button>
    <div v-if="open" class="space-menu" role="menu" :aria-label="t('menu.addToSpace')">
      <p class="menu-head">{{ t('menu.addTo') }}</p>
      <p v-if="!groups.length" class="menu-empty">{{ t('menu.empty') }}</p>
      <button
        v-for="g in groups" :key="g.id"
        class="space-item" type="button" role="menuitem" :disabled="!!busyId"
        @click="pick(g)"
      >
        <span class="icon" aria-hidden="true">
          <span v-if="busyId === g.id" class="loader"></span>
          <i v-else class="bi bi-music-note-list"></i>
        </span>
        <span class="space-name">{{ g.name }}</span>
      </button>
      <p v-if="error" class="menu-error add-message" role="alert">{{ error }}</p>
    </div>
  </div>
</template>

<style scoped>
.add-to-space { position: relative; display: inline-flex; align-items: center; gap: 0.5rem; flex: none; }
.added-note { font-size: 0.75rem; color: var(--bulma-success, #48c78e); white-space: nowrap; }
.space-menu {
  position: absolute; top: calc(100% + 0.25rem); right: 0; z-index: 40;
  min-width: 14rem; max-width: min(20rem, calc(100vw - 2rem)); max-height: 18rem; overflow-y: auto;
  padding: 0.4rem 0; background: var(--bulma-scheme-main, #fff);
  border: 1px solid var(--bulma-border-weak); border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25); text-align: left;
}
.menu-head { padding: 0.35rem 1rem 0.5rem; font-size: 0.8rem; font-weight: 700; color: var(--bulma-text-weak); }
.menu-empty { padding: 0.5rem 1rem; font-size: 0.85rem; color: var(--bulma-text-weak); }
.space-item {
  display: flex; align-items: center; gap: 0.6rem; width: 100%;
  padding: 0.5rem 1rem; border: 0; background: none; color: var(--bulma-text);
  font: inherit; font-size: 0.9rem; text-align: left; cursor: pointer;
}
.space-item:hover:not([disabled]), .space-item:focus-visible { background: var(--bulma-background); }
.space-item[disabled] { cursor: default; opacity: 0.7; }
.space-name { overflow-wrap: anywhere; }
.menu-error { padding: 0.4rem 1rem 0.2rem; font-size: 0.8rem; color: var(--bulma-danger, #f14668); }

/* The add + : just the symbol, no button shape. */
.bare-plus {
  width: 2rem; height: 2rem; padding: 0; border: 0; border-radius: 50%;
  background: none; box-shadow: none; color: var(--bulma-primary); font-size: 1.1rem;
}
.bare-plus:hover, .bare-plus:focus-visible { background: var(--bulma-background); color: var(--bulma-primary); }
.bare-plus.is-loading::after { border-color: transparent transparent var(--bulma-primary) var(--bulma-primary) !important; }
</style>
