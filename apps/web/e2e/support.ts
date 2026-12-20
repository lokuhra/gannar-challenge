import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { DemoMatch } from 'contracts';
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

export const DEMO_PASSWORD = 'player-demo';
let accountCounter = 0;

/**
 * Logs the page's browser context in as an account of its own (an `e2e-<worker>-<n>` copy of player1, see
 * global-setup.ts) and returns its player id. The session cookie is set by the real login route (T55).
 */
export async function loginAsNewPlayer(page: Page): Promise<string> {
  const username = `e2e-${String(test.info().workerIndex)}-${String(accountCounter)}`;
  accountCounter += 1;
  // Each setup login has an address of its own: the BFF allows 20 a minute per address, and a whole run
  // signs in more often than that.
  const address = `198.18.${String(test.info().workerIndex % 256)}.${String(accountCounter % 256)}`;
  const response = await page.request.post('/api/player/login', {
    data: { username, password: DEMO_PASSWORD },
    headers: { 'x-forwarded-for': address },
  });
  expect(response.status()).toBe(200);
  return username;
}

/** Opens the player front as a signed-in player with a fresh account and returns its id (T55: browsing alone needs no login). */
export async function openPlayerFront(page: Page): Promise<string> {
  const playerId = await loginAsNewPlayer(page);
  await open(page, '/');
  return playerId;
}

const KICKOFF_MARGIN_MS = 5 * 60_000;

/**
 * A match kicks off every 3 minutes (D161) and the next one leads the list: picked there, it can start in the
 * middle of a test and change its price (T111). The page gets the list without those about to start.
 */
async function hideImminentKickoffs(page: Page): Promise<void> {
  await page.route('**/api/demo/matches', async (route) => {
    try {
      const response = await route.fetch();
      const matches = (await response.json()) as DemoMatch[];
      const soon = Date.now() + KICKOFF_MARGIN_MS;
      await route.fulfill({
        response,
        json: matches.filter(
          (match) => match.isLive || match.phase === 'FT' || Date.parse(match.startsAt) > soon,
        ),
      });
    } catch {
      // the test ended with this poll in flight
      await route.abort().catch(() => undefined);
    }
  });
}

/**
 * Opens the list a spec bets from, as a signed-in player with a fresh account, and returns its id. It is the
 * Upcoming page (no live match): the home list holds a single match in play for most of the time, and that
 * one can be at full time, without markets or locked for a goal. The page opens on the first section with
 * matches, and the generator always has some kicking off within 12 h.
 */
export async function openBettableList(page: Page): Promise<string> {
  await hideImminentKickoffs(page);
  const playerId = await loginAsNewPlayer(page);
  await open(page, '/upcoming');
  // The page opens on the first section with matches, and late in the Bogota day "Today" holds one or
  // two: take the section tab with the most cards (the tab names end in their count), so the specs
  // that need several cards do not depend on the hour.
  const tabs = page.getByRole('tab');
  const sectionCounts = async (): Promise<number[]> =>
    (await tabs.allInnerTexts()).map((text) => Number(/(\d+)\s*$/.exec(text)?.[1] ?? -1));
  // The counts arrive with the list: wait until one section has several cards.
  await expect
    .poll(async () => Math.max(...(await sectionCounts())), { timeout: 15_000 })
    .toBeGreaterThan(1);
  const counts = await sectionCounts();
  await tabs.nth(counts.indexOf(Math.max(...counts))).click();
  return playerId;
}

/** Every demo account starts with this balance (the migration and global-setup seed 1000.00 USD). */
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

/**
 * The first odds button of the page that offers odds. Odds buttons are toggles (`aria-pressed`) whose name ends
 * in the price, in every language; a live match whose markets are "Not offered" has none, and the list is time
 * dependent. Works on the list, whatever element a card is (article or group), and on the event page.
 */
export function firstOdds(page: Page): Locator {
  // A locked price is disabled (Tab skips it) and carries the "locked" text after the number.
  // The price follows the language: "1.56" in English, "1,56" in Spanish and Portuguese (T71)
  const odds = page.locator('button[aria-pressed]:enabled').filter({ hasText: /\d[.,]\d\d$/ });
  // A card is an article (list rows) or a group; the featured carousel is skipped (its slides scroll sideways).
  const cards = page.locator('main :is(article, [role="group"]):not(section[aria-label] *)');
  return cards
    .filter({ has: odds })
    .first()
    .locator('button[aria-pressed]:enabled')
    .filter({ hasText: /\d[.,]\d\d$/ })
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
