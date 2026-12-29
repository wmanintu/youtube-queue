<script setup>
import { RouterLink } from 'vue-router'
import { usePageTitle } from '../lib/pageTitle.js'
import { t } from '../lib/i18n.js'

usePageTitle(() => t('notFound.title'))
</script>

<template>
  <section class="section page-missing">
    <h1 class="title">{{ t('notFound.title') }}</h1>
    <p class="mb-5">{{ t('notFound.text') }}</p>
    <RouterLink class="button is-primary" to="/">{{ t('notFound.home') }}</RouterLink>
  </section>
</template>
