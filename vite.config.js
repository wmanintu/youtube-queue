import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: { port: 5173 },
  test: {
    environment: 'jsdom',
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000,
  },
})
