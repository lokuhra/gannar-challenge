import { defineConfig } from '@playwright/test';
import { WEB_URL } from './e2e/env';
import type { Locale } from './e2e/support';

const LOCALES = ['en', 'es', 'pt'] as const;

/**
 * One worker (the stack and its database are shared). The smoke path (place a bet) and the back office style pass (axe, no sideways scroll) run once per
 * locale; every other spec runs in English only. `rules-edit` restores the rules it changes.
 */
export default defineConfig<{ uiLocale: Locale }>({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: 'e2e/.results',
  use: { baseURL: WEB_URL, trace: 'retain-on-failure' },
  projects: LOCALES.map((locale) => ({
    name: locale,
    testMatch:
      locale === 'en'
        ? /.*\.spec\.ts/
        : /(place-bet|backoffice-style|date-filters|side-menu|pointer|balance-menu|header-layout|console-clean)\.spec\.ts/,
    use: { browserName: 'chromium' as const, uiLocale: locale },
  })),
});
