<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useAuthStore } from '../stores/auth.js'
import { deleteGroup, isSiteOwner, renameGroup } from '../services/groups.js'
import { t } from '../lib/i18n.js'

// Rename or delete a music space. Only whoever made it (or the site's owner) sees the button;
// the database rules check the same thing.
const props = defineProps({ group: { type: Object, required: true } })
const emit = defineEmits(['deleting', 'deleted', 'failed'])

const auth = useAuthStore()
const owner = ref(false)
watch(() => auth.user?.uid, async (uid) => {
  owner.value = false
  if (!uid) return
  const yes = await isSiteOwner(uid).catch(() => false)
  if (auth.user?.uid === uid) owner.value = yes
}, { immediate: true })

const open = ref(false)
const name = ref('')
const error = ref('')
const busy = ref('') // 'save' | 'delete'
const asking = ref(false)
const nameInput = ref(null)
const opener = ref(null)

async function show() {
  name.value = props.group.name
  error.value = ''
  asking.value = false
  open.value = true
  await nextTick()
  nameInput.value?.focus()
}
function close() {
  if (busy.value) return
  open.value = false
  opener.value?.focus()
}
const onKey = (e) => { if (e.key === 'Escape') close() }
watch(open, (on) => document[on ? 'addEventListener' : 'removeEventListener']('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))

async function save() {
  if (busy.value) return
  error.value = ''
  const next = name.value.trim()
  if (!next) return (error.value = t('home.errEmpty'))
  if (next === props.group.name) return close()
  busy.value = 'save'
  try {
    await renameGroup(props.group.id, next)
    busy.value = ''
    close()
  } catch (e) {
    console.error(e)
    error.value = t('room.errRename')
  } finally {
    busy.value = ''
  }
}

async function remove() {
  if (busy.value) return
  if (!asking.value) return (asking.value = true)
  error.value = ''
  busy.value = 'delete'
  emit('deleting')
  try {
    await deleteGroup(props.group.id)
    emit('deleted')
  } catch (e) {
    console.error(e)
    emit('failed')
    error.value = t('room.errDelete')
    asking.value = false
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <span v-if="auth.user && (group.createdBy === auth.user.uid || owner)" class="room-settings">
    <button ref="opener" class="button is-ghost room-settings-open" type="button" aria-haspopup="dialog" :aria-label="t('room.settings')" :title="t('room.settings')" @click="show">
      <span class="icon" aria-hidden="true"><i class="bi bi-gear"></i></span>
    </button>
    <Teleport to="body">
      <div v-if="open" class="modal is-active room-settings-modal" role="dialog" aria-modal="true" :aria-label="t('room.settings')">
        <div class="modal-background" @click="close"></div>
        <div class="modal-card">
          <form @submit.prevent="save">
            <header class="modal-card-head">
              <p class="modal-card-title">{{ t('room.title') }}</p>
              <button class="delete" type="button" :aria-label="t('common.close')" @click="close"></button>
            </header>
            <section class="modal-card-body">
              <div class="field">
                <label class="label" for="room-name">{{ t('home.nameLabel') }}</label>
                <input id="room-name" ref="nameInput" v-model="name" class="input" maxlength="60" autocomplete="off" />
                <p class="help">{{ t('room.linkStays') }}</p>
              </div>
              <p v-if="error" class="help is-danger" role="alert">{{ error }}</p>
              <p v-if="asking" class="mt-4 delete-warning" role="alert">{{ t('room.deleteWarning', { name: group.name }) }}</p>
            </section>
            <footer class="modal-card-foot">
              <button class="button is-primary" :class="{ 'is-loading': busy === 'save' }" type="submit" :disabled="!!busy">{{ t('room.save') }}</button>
              <button class="button" type="button" :disabled="!!busy" @click="close">{{ t('common.cancel') }}</button>
              <button class="button delete-room" :class="{ 'is-asking': asking, 'is-loading': busy === 'delete' }" type="button" :disabled="!!busy" @click="remove">{{ asking ? t('room.deleteConfirm') : t('room.delete') }}</button>
            </footer>
          </form>
        </div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.room-settings-open { width: 2.5rem; padding: 0; text-decoration: none; color: var(--bulma-text-weak); }
.room-settings-open:hover { color: var(--bulma-text); }
.modal-card { width: min(480px, calc(100% - 2rem)); }
.modal-card-foot { flex-wrap: wrap; }
.delete-room { margin-left: auto; }
.delete-room.is-asking { background: var(--ms-ink); color: var(--ms-raised); }
</style>
