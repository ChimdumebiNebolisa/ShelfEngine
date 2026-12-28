import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'node_modules/.cache/shelfengine-e2e',
  use: { actionTimeout: 12000,
    baseURL: process.env.BASE_URL || 'http://localhost:5173', viewport: { width: 1280, height: 860 } },
  timeout: 120000,
  workers: 1,
  expect: { timeout: 10000 },
  reporter: 'list',
});
