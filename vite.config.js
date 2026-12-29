import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// The stylesheet goes after the start screen in index.html, so the browser can draw
// that screen without waiting for it. (Scripts still wait for the stylesheet.)
const styleAfterStart = {
  name: 'style-after-start',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const links = html.match(/\s*<link rel="stylesheet"[^>]*>/g) ?? []
      const early = links.map((l) => l.replace('rel="stylesheet"', 'rel="preload" as="style"')) // still fetched first
      return links.reduce((h, l) => h.replace(l, ''), html)
        .replace('<script type="module"', (s) => `${early.join('').trim()}\n    ${s}`)
        .replace('</body>', () => `${links.join('')}\n  </body>`)
    },
  },
}

export default defineConfig({
  plugins: [vue(), styleAfterStart],
  build: {
    rolldownOptions: {
      output: {
        // Libraries change rarely: in their own files they stay in the browser's cache between deploys.
        codeSplitting: {
          groups: [
            { name: 'firebase', test: /node_modules[\\/](@firebase|firebase)[\\/]/ },
            { name: 'vue', test: /node_modules[\\/](@vue|vue|vue-router|pinia)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { port: 5173 },
  test: {
    environment: 'jsdom',
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000,
  },
})
