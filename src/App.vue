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
  <main class="app-main"><RouterView /></main>
  <AppFooter />
</template>

<style>
/* Short pages: the footer still sits at the bottom of the window. */
#app { min-height: 100vh; display: flex; flex-direction: column; }
.app-main { flex: 1 0 auto; }
</style>
