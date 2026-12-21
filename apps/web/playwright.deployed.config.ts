import { defineConfig } from '@playwright/test';

/** T167: the read-only check of the deployed server. No local stack: `e2e/deployed-check.spec.ts` only. */
export default defineConfig({
  testDir: './e2e',
  testMatch: /deployed-check\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'e2e/.results',
  use: { browserName: 'chromium', trace: 'retain-on-failure' },
});
