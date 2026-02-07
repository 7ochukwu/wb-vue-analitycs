import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/' : '/wb-vue-analytics/',
  plugins: [vue()],
  server: {
    host: 'wb.well-good.ru',
    port: 5173,
    https: {
      key: readFileSync(new URL('./certs/wb.well-good.ru-key.pem', import.meta.url)),
      cert: readFileSync(new URL('./certs/wb.well-good.ru.pem', import.meta.url)),
    },
    proxy: {
      '/api/wb': 'http://localhost:3000',
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
}))
