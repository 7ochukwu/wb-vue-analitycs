import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const apiProxyTarget = 'https://rest.well-good.ru'

export default defineConfig(({ command }) => ({
  base: '/',
  plugins: [vue()],
  server: {
    host: 'local.well-good.ru',
    port: 5173,
    https: {
      key: readFileSync(new URL('./certs/local.well-good.ru-key.pem', import.meta.url)),
      cert: readFileSync(new URL('./certs/local.well-good.ru.pem', import.meta.url)),
    },
    proxy: {
      '/api/wb': 'http://localhost:3000',
      '/api/print': 'http://localhost:3000',
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true,
      },
      '/sanctum': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true,
      },
      '/login': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true,
      },
      '/logout': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true,
      },
      '/webauthn': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true,
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
}))
