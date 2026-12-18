<script setup>
// Top bar: "EN" / "TH". Click to switch language; the choice is kept on this device.
import { computed } from 'vue'
import { LOCALES, locale, setLocale, t } from '../lib/i18n.js'

const current = computed(() => LOCALES.find((l) => l.code === locale.value) ?? LOCALES[0])
const next = computed(() => LOCALES[(LOCALES.indexOf(current.value) + 1) % LOCALES.length])
</script>

<template>
  <button
    type="button" class="button is-ghost language-toggle"
    :aria-label="`${t('nav.language')}: ${current.name}. ${next.name}`" :title="next.name"
    @click="setLocale(next.code)"
  >{{ current.short }}</button>
</template>

<style scoped>
.language-toggle { padding-inline: 0.5rem; font-size: 0.8rem; font-weight: 700; color: inherit; text-decoration: none; }
.language-toggle:hover { text-decoration: none; }
</style>
