import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'marketing-home.spec.ts',
  timeout: 60_000,
  use: { baseURL: 'http://127.0.0.1:3107', headless: true },
  webServer: {
    command: 'npm run start --workspace=apps/web -- -p 3107',
    url: 'http://127.0.0.1:3107',
    timeout: 120_000,
    reuseExistingServer: false,
  },
  reporter: 'list',
});
