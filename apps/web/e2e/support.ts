import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { API_URL, PROVIDER_KEY } from './env';

export type Locale = 'en' | 'es' | 'pt';
type Messages = Record<string, unknown>;

const MESSAGES_DIR = path.resolve(__dirname, '../../../packages/i18n/messages');

function load(locale: Locale): Messages {
  return JSON.parse(readFileSync(path.join(MESSAGES_DIR, `${locale}.json`), 'utf8')) as Messages;
}
const CATALOGS: Record<Locale, Messages> = { en: load('en'), es: load('es'), pt: load('pt') };

/** Looks a message up by dotted key in the locale's catalog; the test fails loudly on a missing key. */
export function message(locale: Locale, key: string): string {
  let node: unknown = CATALOGS[locale];
  for (const part of key.split('.')) node = (node as Messages | undefined)?.[part];
  if (typeof node !== 'string') throw new Error(`missing message ${locale}:${key}`);
  return node;
}

interface Fixtures {
  /** UI language of the test: an option set per project (the built-in `locale` is the browser's). */
  uiLocale: Locale;
  t: (key: string) => string;
  /** A page with the locale cookie set, like a player who picked the language. */
  app: Page;
}

/** Fixed locale per test (from the project), cookie set before the first request. */
export const test = base.extend<Fixtures>({
  uiLocale: ['en', { option: true }],
  t: async ({ uiLocale }, use) => {
    await use((key) => message(uiLocale, key));
  },
  app: async ({ page, context, uiLocale, baseURL }, use) => {
    await context.addCookies([{ name: 'gannar-locale', value: uiLocale, url: baseURL ?? '' }]);
    await use(page);
  },
});
export { expect };

/** Waits for React to hydrate (the layout sets the flag), so the first click is never lost. */
export async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.locator('html[data-hydrated="true"]').waitFor({ state: 'attached' });
}

const PROVIDER_HEADERS = { 'x-provider-key': PROVIDER_KEY, 'content-type': 'application/json' };

/**
 * Opens the player front as a new visitor and returns the id of the demo player its session cookie is
 * bound to (D913), read from the page's own `POST /api/demo/session` answer. A page that already holds
 * the cookie (same browser context) gets the same player back.
 */
export async function openPlayerFront(page: Page): Promise<string> {
  const session = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/demo/session') && response.request().method() === 'POST',
  );
  await open(page, '/');
  const response = await session;
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { playerId: string };
  return body.playerId;
}

/** Every visitor's demo player starts with this balance (lib/player/session.ts). */
export const OPENING_BALANCE = '1000.00';

export async function walletTotal(playerId: string): Promise<string> {
  const response = await fetch(`${API_URL}/v1/demo/players/${playerId}/wallet`, {
    headers: PROVIDER_HEADERS,
  });
  const wallet = (await response.json()) as { total: string };
  return wallet.total;
}

export type Role = 'operator' | 'viewer';

/** Signs in through the login page with the one-click demo button (spec 004). */
export async function signIn(page: Page, t: (key: string) => string, role: Role): Promise<void> {
  await open(page, '/backoffice/login');
  const key =
    role === 'operator' ? 'backoffice.login.enterAsOperator' : 'backoffice.login.enterAsViewer';
  await page.getByRole('button', { name: t(key) }).click();
  await page.waitForURL('**/backoffice');
}

/** The first odds button of the first match card (its name ends in the odds, in every language). */
export function firstOdds(page: Page): Locator {
  return page
    .getByRole('article')
    .first()
    .getByRole('button', { name: /\d\.\d\d$/ })
    .first();
}

/** Picks the first selection of the first match card of the list. */
export async function pickFirstSelection(page: Page): Promise<void> {
  await firstOdds(page).click();
}

export function balanceOf(page: Page): Locator {
  return page.locator('header [aria-live="polite"]');
}

export async function placeBet(
  page: Page,
  t: (key: string) => string,
  stake: string,
): Promise<void> {
  await page.getByLabel(t('slip.stakeLabel'), { exact: true }).fill(stake);
  await page.getByRole('button', { name: t('slip.place') }).click();
}

const REPO_ROOT = path.resolve(__dirname, '../../..');

/** Drives the real API with the seeded simulator CLI: probers and bots look risky within seconds. */
/** `seed` picks the simulated players: the same seed against the same database only replays the same bets. */
export function runSimulator(seed = 42): void {
  const args = [
    '--filter',
    'simulator',
    'start',
    '--base-url',
    API_URL,
    '--provider-key',
    PROVIDER_KEY,
    '--seed',
    String(seed),
    '--rate',
    '40',
    '--duration',
    '8',
    '--players',
    '6',
    '--mix',
    'prober=1,bot=1,sharp=1',
  ];
  const result = spawnSync('pnpm', args, { cwd: REPO_ROOT, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`simulator failed:\n${result.stdout}${result.stderr}`);
}
