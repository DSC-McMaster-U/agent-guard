import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:' + (process.env.AG_TEST_PORT ?? '5173'),
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
})
