import { defineConfig } from '@playwright/test'

const port = Number(process.env.PW_PORT ?? 4173)
export default defineConfig({
  testDir: './tests/browser',
  use: {
    baseURL: 'http://127.0.0.1:' + port,
    channel: process.env.PW_CHANNEL || undefined,
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ' + port + ' --strictPort',
    url: 'http://127.0.0.1:' + port + '/',
  },
})
