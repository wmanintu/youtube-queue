<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import CopyButton from './CopyButton.vue'
import { canNativeShare, qrDataUrl, spaceUrl } from '../lib/share.js'
import { t } from '../lib/i18n.js'

// Share a music space: a button that opens its QR code (scan to open the
// space on a phone), the link with a copy button, the phone's own Share
// sheet where there is one, and a download of the QR picture (to print or
// put on a screen). Anyone can share; no sign-in needed.
const props = defineProps({
  group: { type: Object, required: true }, // { name, slug }
  compact: { type: Boolean, default: false }, // icon only (list rows)
})

const open = ref(false)
const qr = ref('')
const failed = ref(false)
const closeBtn = ref(null)
const url = computed(() => spaceUrl(props.group.slug))
const native = canNativeShare()
const fileName = computed(() => `music-space-${props.group.slug}-qr.png`)

async function show() {
  open.value = true
  failed.value = false
  qr.value = ''
  await nextTick()
  closeBtn.value?.focus()
  try {
    qr.value = await qrDataUrl(url.value)
  } catch (e) {
    console.warn('QR code failed', e)
    failed.value = true
  }
}
function close() {
  open.value = false
}
async function shareNative() {
  try {
    await navigator.share({ title: props.group.name, text: t('share.text', { name: props.group.name }), url: url.value })
  } catch { /* closed the share sheet */ }
}
function onKey(e) {
  if (e.key === 'Escape') close()
}
watch(open, (on) => {
  if (on) document.addEventListener('keydown', onKey)
  else document.removeEventListener('keydown', onKey)
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>

<template>
  <span class="share-space">
    <button
      class="button is-ghost share-open"
      :class="{ 'is-compact': compact }"
      type="button"
      :aria-label="t('share.aria', { name: group.name })"
      :title="t('share.aria', { name: group.name })"
      aria-haspopup="dialog"
      @click.stop.prevent="show"
    >
      <span class="icon" aria-hidden="true"><i class="bi bi-qr-code"></i></span>
      <span v-if="!compact">{{ t('share.button') }}</span>
    </button>

    <Teleport to="body">
      <div v-if="open" class="modal is-active share-modal" role="dialog" aria-modal="true" :aria-label="t('share.aria', { name: group.name })">
        <div class="modal-background" @click="close"></div>
        <div class="modal-card share-card">
          <header class="modal-card-head">
            <p class="modal-card-title share-title">{{ group.name }}</p>
            <button ref="closeBtn" class="delete" type="button" :aria-label="t('common.close')" @click="close"></button>
          </header>
          <section class="modal-card-body has-text-centered">
            <p class="mb-3 has-text-grey share-hint">{{ t('share.scan') }}</p>
            <div class="qr-box">
              <img v-if="qr" class="qr-image" :src="qr" :alt="t('share.qrAlt', { name: group.name })" width="240" height="240" />
              <p v-else-if="failed" class="help is-danger share-failed">{{ t('share.failed') }}</p>
              <span v-else class="qr-loading" aria-hidden="true"></span>
            </div>
            <div class="share-link mt-4">
              <input class="input is-small share-url" type="text" readonly :value="url" :aria-label="t('share.link')" @focus="$event.target.select()" />
              <CopyButton :text="url" :label="t('share.copyLink')" />
            </div>
            <div class="buttons is-centered mt-4 mb-0">
              <button v-if="native" class="button is-primary share-native" type="button" @click="shareNative">
                <span class="icon" aria-hidden="true"><i class="bi bi-share"></i></span><span>{{ t('share.native') }}</span>
              </button>
              <a v-if="qr" class="button share-download" :href="qr" :download="fileName">
                <span class="icon" aria-hidden="true"><i class="bi bi-download"></i></span><span>{{ t('share.download') }}</span>
              </a>
            </div>
          </section>
        </div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.share-space { display: inline-flex; }
.share-open { text-decoration: none; color: var(--bulma-text-weak); }
.share-open:hover { color: var(--bulma-text); }
.share-open.is-compact { width: 2.5rem; padding: 0; border-radius: 9999px; }
.share-card { max-width: 380px; width: calc(100% - 2rem); }
.share-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qr-box { display: flex; align-items: center; justify-content: center; min-height: 240px; }
.qr-image { width: 240px; height: 240px; border-radius: 8px; image-rendering: pixelated; }
.qr-loading { width: 240px; height: 240px; border-radius: 8px; background: var(--bulma-scheme-main-ter); }
.share-link { display: flex; align-items: center; gap: 0.25rem; }
.share-url { flex: 1; min-width: 0; }
</style>
