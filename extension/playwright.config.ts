import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: '../node_modules/.cache/extension-e2e',
  workers: 1,
  expect: { timeout: 15000 },
  reporter: 'list',
});
