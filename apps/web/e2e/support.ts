import { randomBytes } from 'node:crypto';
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

export interface SeededPlayer {
  playerId: string;
  displayName: string;
}

/** Creates a demo player straight on the API (the provider key stays in the test process). */
export async function seedPlayer(label: string, openingBalance = '1000.00'): Promise<SeededPlayer> {
  const suffix = randomBytes(3).toString('hex');
  const player = { playerId: `e2e-${label}-${suffix}`, displayName: `E2E ${label} ${suffix}` };
  const response = await fetch(`${API_URL}/v1/demo/players`, {
    method: 'POST',
    headers: PROVIDER_HEADERS,
    body: JSON.stringify({
      players: [{ ...player, openingBalance, currency: 'EUR', profile: 'casual' }],
    }),
  });
  expect(response.status).toBe(201);
  return player;
}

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

/** Picks the seeded player and the first selection of the first market. */
export async function pickPlayerAndSelection(
  page: Page,
  t: (key: string) => string,
  player: SeededPlayer,
): Promise<void> {
  await page.getByLabel(t('player.picker')).selectOption({ label: player.displayName });
  await page.getByRole('group').first().getByRole('button').first().click();
}

export function balanceOf(page: Page): Locator {
  return page.locator('strong[aria-live="polite"]');
}

export async function placeBet(
  page: Page,
  t: (key: string) => string,
  stake: string,
): Promise<void> {
  await page.getByLabel(t('slip.stakeLabel'), { exact: true }).fill(stake);
  await page.getByRole('button', { name: t('slip.place') }).click();
}
