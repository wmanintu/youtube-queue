<script setup>
// Site footer: the app's license and credit to the open-source tools and
// services it's built on (each under its own license).
import { t } from '../lib/i18n.js'

const year = new Date().getFullYear()
const credits = [
  ['Vue', 'https://vuejs.org/', 'MIT'],
  ['Vue Router', 'https://router.vuejs.org/', 'MIT'],
  ['Pinia', 'https://pinia.vuejs.org/', 'MIT'],
  ['Vite', 'https://vite.dev/', 'MIT'],
  ['Bulma', 'https://bulma.io/', 'MIT'],
  ['Bootstrap Icons', 'https://icons.getbootstrap.com/', 'MIT'],
  ['node-qrcode', 'https://github.com/soldair/node-qrcode', 'MIT'],
  ['IBM Plex', 'https://github.com/IBM/plex', 'OFL-1.1'],
  ['Audiowide', 'https://fonts.google.com/specimen/Audiowide', 'OFL-1.1'],
  ['Firebase', 'https://firebase.google.com/', 'Apache-2.0'],
]
</script>

<template>
  <footer class="app-footer">
    <div class="container">
      <p class="footer-license">
        <span class="has-text-weight-semibold">Music Space</span>
        · © {{ year }} Wut Manintu ·
        {{ t('footer.openSource') }}
        <a href="https://opensource.org/license/mit" target="_blank" rel="noopener noreferrer">{{ t('footer.mit') }}</a>
        · <a class="footer-source" href="https://github.com/wmanintu/youtube-queue" target="_blank" rel="noopener noreferrer">{{ t('footer.source') }}</a>
      </p>
      <p class="footer-credits">
        {{ t('footer.builtWith') }}
        <template v-for="([name, url, license], i) in credits" :key="name">
          <a :href="url" target="_blank" rel="noopener noreferrer" :title="t('footer.licenseTitle', { name, license })">{{ name }}</a>{{ i < credits.length - 2 ? ', ' : i === credits.length - 2 ? ` ${t('footer.and')} ` : '' }}
        </template>.
        {{ t('footer.playFrom') }}
        <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer">YouTube</a>
        (<a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">{{ t('footer.terms') }}</a>);
        {{ t('footer.owners') }}
      </p>
    </div>
  </footer>
</template>

<style scoped>
.app-footer {
  margin-top: 3rem; padding: 1.5rem var(--ms-gutter) calc(1.5rem + env(safe-area-inset-bottom));
  border-top: 1px solid var(--ms-ink);
  font-size: 0.8rem; color: var(--bulma-text-weak); 
}
.app-footer .container { max-width: calc(1440px - 2 * var(--ms-gutter)); }
.app-footer p + p { margin-top: 0.35rem; }
.app-footer a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.app-footer a:hover { color: var(--bulma-link, var(--bulma-primary)); }
</style>
