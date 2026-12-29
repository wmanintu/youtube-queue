<script setup>
import NavBar from './components/NavBar.vue'
import OfflineNote from './components/OfflineNote.vue'
import AppFooter from './components/AppFooter.vue'
import { useAuthStore } from './stores/auth.js'

useAuthStore().init()
</script>

<template>
  <NavBar />
  <OfflineNote />
  <main class="app-main">
    <RouterView v-slot="{ Component, route }">
      <Transition name="page" mode="out-in">
        <!-- The wrapper stays the same from room to room, so only the room's content changes. -->
        <div :key="route.matched[0]?.path" class="page"><component :is="Component" /></div>
      </Transition>
    </RouterView>
  </main>
  <AppFooter />
</template>

<style>
/* Short pages: the footer still sits at the bottom of the window. */
#app { min-height: 100vh; display: flex; flex-direction: column; }
.app-main { flex: 1 0 auto; }

/* Opacity only: moving this would also move the fixed dialogs inside it. */
.page-enter-active { transition: opacity var(--ms-t-base) var(--ms-ease); }
.page-leave-active { transition: opacity var(--ms-t-fast) linear; }
.page-enter-from, .page-leave-to { opacity: 0; }
</style>
