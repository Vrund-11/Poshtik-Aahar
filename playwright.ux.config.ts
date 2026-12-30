import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: ['prepaid-rewards-ux.spec.ts', 'ux-payment-flow.spec.ts', 'refund-retry.spec.ts', 'prepaid-reconciliation.spec.ts', 'offline-mocked-recovery.spec.ts', 'offline-settlement-ordering.spec.ts', 'offline-storage-safety.spec.ts'],
  timeout: 60_000,
  use: { baseURL: 'http://localhost:3000', headless: true },
  webServer: {
    command: 'npm run dev:web',
    url: 'http://localhost:3000/scan',
    timeout: 120_000,
    reuseExistingServer: false,
  },
  reporter: 'list',
});
