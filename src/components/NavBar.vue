<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import { currentTheme, toggleTheme } from '../lib/theme.js'
import { t } from '../lib/i18n.js'
import LanguageMenu from './LanguageMenu.vue'

const auth = useAuthStore()
const open = ref(false)
const close = () => (open.value = false)
const theme = ref(currentTheme())
const flipTheme = () => (theme.value = toggleTheme())
const themeLabel = computed(() => (theme.value === 'dark' ? t('nav.toLight') : t('nav.toDark')))

// Account menu (avatar): My profile and Sign out.
const menuOpen = ref(false)
const menuEl = ref(null)
const initial = computed(() => (auth.user?.displayName || '?').trim().charAt(0).toUpperCase())
function closeAll() {
  menuOpen.value = false
  close()
}
function onDocClick(e) {
  if (menuOpen.value && menuEl.value && !menuEl.value.contains(e.target)) menuOpen.value = false
}
function onKey(e) {
  if (e.key === 'Escape') menuOpen.value = false
}
onMounted(() => {
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('keydown', onKey)
})

async function signOutAndClose() {
  menuOpen.value = false
  close()
  try {
    await auth.signOut()
  } catch (e) {
    console.error(e)
  }
}
</script>

<template>
  <nav class="navbar" role="navigation" aria-label="main navigation">
    <div class="navbar-brand">
      <RouterLink class="navbar-item home-link" to="/" :title="t('nav.homeTitle')" @click="close">
        <!-- The app's mark: four blocks of a level meter. -->
        <svg class="mark" viewBox="0 0 8 6" aria-hidden="true"><path d="M0 3h2v3H0zM2 1h2v5H2zM4 2h2v4H4zM6 0h2v6H6z" /></svg>
        <span>{{ t('nav.home') }}</span>
      </RouterLink>
      <!-- Phones: the language and theme buttons stay visible next to the menu button. -->
      <LanguageMenu class="navbar-item lang-touch is-hidden-desktop" />
      <button
        type="button"
        class="navbar-item button is-ghost theme-toggle theme-toggle-touch is-hidden-desktop"
        :aria-label="themeLabel"
        :title="themeLabel"
        @click="flipTheme"
      >
        <span class="icon" aria-hidden="true"><i class="bi" :class="theme === 'dark' ? 'bi-sun' : 'bi-moon-stars'"></i></span>
      </button>
      <button
        type="button"
        class="navbar-burger"
        :class="{ 'is-active': open }"
        :aria-label="t('nav.menu')"
        :aria-expanded="open"
        @click="open = !open"
      >
        <span aria-hidden="true"></span>
        <span aria-hidden="true"></span>
        <span aria-hidden="true"></span>
        <span aria-hidden="true"></span>
      </button>
    </div>

    <div class="navbar-menu" :class="{ 'is-active': open }">
      <div class="navbar-start">
        <RouterLink class="navbar-item" to="/discover" @click="close">{{ t('nav.discover') }}</RouterLink>
      </div>

      <div class="navbar-end">
        <div class="navbar-item is-hidden-touch nav-tools">
          <LanguageMenu />
          <button
            type="button"
            class="button is-ghost theme-toggle"
            :aria-label="themeLabel"
            :title="themeLabel"
            @click="flipTheme"
          >
            <span class="icon" aria-hidden="true"><i class="bi" :class="theme === 'dark' ? 'bi-sun' : 'bi-moon-stars'"></i></span>
          </button>
        </div>
        <div class="navbar-item">
          <template v-if="auth.isSignedIn">
            <div ref="menuEl" class="fade-in dropdown is-right account-menu" :class="{ 'is-active': menuOpen }">
              <div class="dropdown-trigger">
                <button
                  class="button is-ghost avatar-button"
                  type="button"
                  aria-haspopup="menu"
                  :aria-expanded="menuOpen"
                  :aria-label="t('nav.accountFor', { name: auth.user.displayName || t('nav.you') })"
                  :title="auth.user.displayName || t('nav.account')"
                  @click="menuOpen = !menuOpen"
                >
                  <img v-if="auth.photo" class="avatar" :src="auth.photo" alt="" referrerpolicy="no-referrer" />
                  <span v-else class="avatar avatar-initial">{{ initial }}</span>
                </button>
              </div>
              <div class="dropdown-menu" role="menu">
                <div class="dropdown-content">
                  <p v-if="auth.user.displayName" class="dropdown-item has-text-weight-semibold menu-name">{{ auth.user.displayName }}</p>
                  <hr v-if="auth.user.displayName" class="dropdown-divider" />
                  <RouterLink class="dropdown-item menu-profile" role="menuitem" to="/me" @click="closeAll">{{ t('nav.myProfile') }}</RouterLink>
                  <a class="dropdown-item menu-sign-out" role="menuitem" href="#" @click.prevent="signOutAndClose">{{ t('nav.signOut') }}</a>
                </div>
              </div>
            </div>
          </template>
          <span v-else-if="!auth.ready" class="avatar avatar-wait" aria-hidden="true"></span>
          <button v-else class="button is-primary fade-in" type="button" @click="auth.signIn()">{{ t('nav.signIn') }}</button>
        </div>
      </div>
    </div>
  </nav>
  <div v-if="auth.error" class="notification is-warning is-light m-3 auth-error" role="alert">
    <button class="delete" :aria-label="t('nav.dismiss')" @click="auth.clearError()"></button>
    {{ auth.error }}
  </div>
</template>

<style scoped>
/* Follows the scroll: sign-in can start anywhere on a page. */
.auth-error { position: sticky; top: 0.75rem; z-index: 35; }
.navbar-burger {
  background: none;
  border: none;
  cursor: pointer;
}
.avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
}
.avatar-button { padding: 0; height: auto; border-radius: 50%; }
.avatar-button:focus-visible { outline: 2px solid var(--bulma-primary); outline-offset: 2px; }
.avatar-initial {
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--ms-on-brand); color: var(--ms-brand); font-weight: 500;
}
.avatar-wait { display: block; background: var(--ms-on-brand); opacity: 0.15; } /* signed in or not? not known yet */
.account-menu .dropdown-menu { min-width: 11rem; }
.mark { width: 2.4rem; height: 1.8rem; fill: currentColor; margin-right: 1rem; flex: none; }
.lang-touch { margin-inline-start: auto; padding: 0; }
.nav-tools { gap: 0.25rem; }
.navbar-burger { margin-inline-start: 0; }

/* In the phone menu the avatar sits at the left edge: open the menu to its right. */
@media screen and (max-width: 1023px) {
  .account-menu.is-right .dropdown-menu { left: 0; right: auto; }
}
</style>
