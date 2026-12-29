<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import { createGroup, watchGroups } from '../services/groups.js'
import GroupCard from '../components/GroupCard.vue'
import { t } from '../lib/i18n.js'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const groups = ref([])
const loaded = ref(false)
const showModal = ref(false)
const name = ref('')
const error = ref('')
const busy = ref(false)
let unsub = null

onMounted(() => {
  unsub = watchGroups((g) => {
    groups.value = g
    loaded.value = true
  })
})
onBeforeUnmount(() => unsub && unsub())

// /?new=1 opens the New group dialog (sign-in first when signed out).
watch(
  () => [route.query.new, auth.isSignedIn],
  ([wantNew, signedIn]) => {
    if (!wantNew) return
    router.replace({ path: '/', query: {} })
    if (signedIn) openModal()
    else auth.signIn()
  },
  { immediate: true },
)

function openModal() {
  name.value = ''
  error.value = ''
  showModal.value = true
}

async function submit() {
  error.value = ''
  const trimmed = name.value.trim()
  if (!trimmed) {
    error.value = t('home.errEmpty')
    return
  }
  busy.value = true
  try {
    const created = await createGroup(trimmed, auth.user)
    showModal.value = false
    router.push(`/g/${created.slug}`) // straight into the new group's mix
  } catch (e) {
    const msg = { 'name-taken': 'home.errTaken', rate_limited: 'home.errWait' }[e?.code] ?? 'home.errCreate'
    error.value = t(msg)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <!-- The colour band goes on from the top bar; the name in pixels is decoration (h1 is below). -->
  <div class="hero-band" aria-hidden="true"><p class="wordmark"><span>Music</span> <span>Space</span></p></div>
  <section class="section">
    <!-- Title and New button side by side; on a narrow phone the button moves under the title. -->
    <div class="home-head">
      <h1 class="title mb-0">{{ t('home.title') }}</h1>
      <button v-if="auth.isSignedIn" class="button is-primary new-group" type="button" @click="openModal"><span class="icon" aria-hidden="true"><i class="bi bi-plus-lg"></i></span><span>{{ t('home.new') }}</span></button>
    </div>

    <ul class="group-list home-list">
      <GroupCard v-for="g in groups" :key="g.id" :group="g" />
    </ul>
    <p v-if="loaded && !groups.length" class="has-text-grey">{{ t('home.empty') }}</p>

    <p class="mt-5"><RouterLink to="/discover">{{ t('home.discoverLink') }} <span class="icon" aria-hidden="true"><i class="bi bi-arrow-right"></i></span></RouterLink></p>

    <div class="modal" :class="{ 'is-active': showModal }">
      <div class="modal-background" @click="showModal = false"></div>
      <div class="modal-card">
        <form @submit.prevent="submit">
          <header class="modal-card-head">
            <p class="modal-card-title">{{ t('home.new') }}</p>
            <button class="delete" type="button" :aria-label="t('common.close')" @click="showModal = false"></button>
          </header>
          <section class="modal-card-body">
            <div class="field">
              <label class="label" for="group-name">{{ t('home.nameLabel') }}</label>
              <input id="group-name" v-model="name" class="input group-name" maxlength="60" autocomplete="off" />
            </div>
            <p v-if="error" class="help is-danger create-error">{{ error }}</p>
          </section>
          <footer class="modal-card-foot">
            <button class="button is-primary" :class="{ 'is-loading': busy }" type="submit" :disabled="busy">{{ t('home.create') }}</button>
            <button class="button" type="button" @click="showModal = false">{{ t('common.cancel') }}</button>
          </footer>
        </form>
      </div>
    </div>
  </section>
</template>

<style scoped>
.home-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem 1rem; margin-bottom: 1.5rem; }
.home-head .title { min-width: 0; }
.new-group { flex: none; }
.hero-band { background: var(--ms-brand); color: var(--ms-on-brand); padding: 0 var(--ms-gutter) clamp(1.5rem, 4vw, 3.5rem); }
.wordmark {
  max-width: calc(1440px - 2 * var(--ms-gutter)); margin-inline: auto; overflow: hidden;
  font-family: var(--ms-pixel); text-transform: uppercase; white-space: nowrap; line-height: 0.8;
  font-size: min(13.3vw, 191px); letter-spacing: -0.06em; text-indent: -0.11em; user-select: none;
}
.home-list { border-top: 1px solid var(--ms-ink); }
@media screen and (max-width: 640px) {
  .wordmark { font-size: 28.5vw; }
  .wordmark span { display: block; }
}
</style>
