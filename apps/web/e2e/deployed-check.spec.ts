import { mkdirSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { message, type Locale } from './support';

/**
 * T167: read-only UI checks against the deployed server. Skipped unless both URLs are set, and it refuses any
 * host other than the two of the challenge. It never signs in as player1..player5 and never bets (there is no
 * anonymous "new demo player" since T55, see docs/agent-tasks/T167 report): the operator account only reads.
 */
const PLAY = process.env['DEPLOYED_URL'] ?? '';
const BACKOFFICE = process.env['DEPLOYED_BACKOFFICE_URL'] ?? '';
const ALLOWED = new Set(['gannar.sealwise.org', 'gannar-backoffice.sealwise.org']);
const LOCALES: Locale[] = ['en', 'es', 'pt'];
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SCREENS = path.resolve(__dirname, '../../../docs/video/deployed');
const configured = PLAY !== '' && BACKOFFICE !== '';
if (configured) {
  for (const url of [PLAY, BACKOFFICE]) {
    if (new URL(url).protocol !== 'https:' || !ALLOWED.has(new URL(url).host)) {
      throw new Error(`refusing to run against ${url}`);
    }
  }
}

const test = base.extend<{ uiLocale: Locale }>({ uiLocale: ['en', { option: true }] });
test.skip(!configured, 'set DEPLOYED_URL and DEPLOYED_BACKOFFICE_URL');
test.setTimeout(90_000);

async function setLocale(page: Page, baseUrl: string, locale: Locale): Promise<void> {
  await page.context().addCookies([{ name: 'gannar-locale', value: locale, url: baseUrl }]);
}

async function go(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.locator('html[data-hydrated="true"]').waitFor({ state: 'attached' });
  await page.waitForLoadState('networkidle');
}

/** A screenshot once nothing on the page is still loading; a loader that never ends is a finding. */
async function shot(page: Page, locale: Locale, name: string): Promise<void> {
  await expect
    .soft(
      page.getByRole('status', { name: message(locale, 'common.loading') }),
      `${name}: still loading`,
    )
    .toHaveCount(0);
  mkdirSync(SCREENS, { recursive: true });
  await page.screenshot({
    path: path.join(SCREENS, `${name}-${locale}.jpg`),
    type: 'jpeg',
    quality: 40,
    scale: 'css',
  });
}

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([]);
}

async function expectNoSideScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function expectBackofficeFitsPhone(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const p of ['', '/players', '/decisions', '/rules']) {
    await go(page, `${BACKOFFICE}/backoffice${p}`);
    await expectNoSideScroll(page);
  }
}

/**
 * Console errors and failed responses of a page, collected from the start, with no exception (T170): the only
 * deliberate failure, the wrong password, runs in its own unwatched page.
 */
function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${String(response.status())} ${response.url()}`);
  });
  return errors;
}

const VISITOR_PAGES = ['/', '/live', '/upcoming', '/login', '/responsible-gaming', '/bets'];

/**
 * Loads one visitor page in a new tab and returns what went wrong while it loaded, requests that never got an
 * answer included. A tab per page: leaving a page aborts its requests, which is not a failure of the load.
 */
async function loadAsVisitor(
  page: Page,
  url: string,
  seen: (tab: Page) => Promise<void>,
): Promise<string[]> {
  const tab = await page.context().newPage();
  const errors = watchConsole(tab);
  tab.on('requestfailed', (request) => {
    errors.push(`failed ${request.url()} ${request.failure()?.errorText ?? ''}`);
  });
  await go(tab, url);
  const found = errors.map((error) => `${new URL(url).pathname}: ${error}`);
  await seen(tab);
  await tab.close();
  return found;
}

/** Picking odds asks a visitor to log in (use-login-gate), and comes back to the same page. */
async function pickOddsAsVisitor(page: Page, locale: Locale): Promise<void> {
  const odds = page
    .locator('button[aria-pressed]:enabled')
    .filter({ hasText: /\d[.,]\d\d$/ })
    .first();
  await expect(odds).toBeVisible();
  await odds.click();
  await page.waitForURL('**/login?next=%2Fupcoming');
  await expect(page.locator('main').getByRole('heading', { level: 1 })).toBeInViewport();
  await shot(page, locale, 'odds-login');
}

/** Every visitor page and one match in play, each loaded as a visitor: what went wrong on any of them. */
async function loadEveryVisitorPage(page: Page, locale: Locale): Promise<string[]> {
  const found: string[] = [];
  let matchPath = '';
  for (const p of VISITOR_PAGES) {
    found.push(
      ...(await loadAsVisitor(page, `${PLAY}${p}`, async (tab) => {
        if (p === '/live' || p === '/bets') await shot(tab, locale, p.slice(1));
        if (p !== '/live') return;
        // a match in play: its row is not finished
        const link = tab
          .locator('main article')
          .filter({ hasNotText: message(locale, 'sportsbook.matchFinished') })
          .locator('a[href^="/match/"]')
          .first();
        if ((await link.count()) > 0) matchPath = (await link.getAttribute('href')) ?? '';
      })),
    );
  }
  expect(matchPath, 'a live match to open').not.toBe('');
  found.push(
    ...(await loadAsVisitor(page, `${PLAY}${matchPath}`, async (tab) => {
      await shot(tab, locale, 'match-live');
    })),
  );
  return found;
}

/** A wrong password shows an error and opens no session: the players page still sends to the login. */
async function refuseWrongPassword(watched: Page, locale: Locale): Promise<void> {
  const t = (key: string): string => message(locale, key);
  // its 401 is on purpose: an unwatched tab, so the watched one needs no exception
  const page = await watched.context().newPage();
  await go(page, `${BACKOFFICE}/backoffice/login`);
  await shot(page, locale, 'bo-login');
  await expectNoSeriousViolations(page);
  await page.getByLabel(t('backoffice.login.username'), { exact: true }).fill('operator');
  await page.getByLabel(t('backoffice.login.password'), { exact: true }).fill('not-the-password');
  await page.getByRole('button', { name: t('backoffice.login.submit'), exact: true }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: t('backoffice.login.invalid') }),
  ).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/backoffice/login');
  await page.goto(`${BACKOFFICE}/backoffice/players`);
  await page.waitForURL('**/backoffice/login**');
  await page.close();
}

for (const locale of LOCALES) {
  test.describe(`deployed play front (${locale})`, () => {
    const t = (key: string): string => message(locale, key);

    test('home lists matches, odds ask to log in, locale switch keeps the page, no console errors', async ({
      page,
    }) => {
      const errors = watchConsole(page);
      await setLocale(page, PLAY, locale);
      await go(page, PLAY);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await shot(page, locale, 'home');
      await expectNoSeriousViolations(page);

      // live and upcoming sections
      await expect(
        page.getByRole('link', { name: t('menu.live'), exact: false }).first(),
      ).toBeVisible();
      await go(page, `${PLAY}/upcoming`);
      await expect(page.getByRole('tab').first()).toBeVisible();
      await shot(page, locale, 'upcoming');

      await pickOddsAsVisitor(page, locale);

      // match page
      await go(page, `${PLAY}/upcoming`);
      const match = page.locator('main a[href^="/match/"]').first();
      if ((await match.count()) > 0) {
        await match.click();
        await page.waitForURL('**/match/**');
        await page.waitForLoadState('networkidle');
        await shot(page, locale, 'match');
        await expectNoSeriousViolations(page);
      }

      // locale switch keeps the page
      const here = new URL(page.url()).pathname;
      const other: Locale = locale === 'en' ? 'es' : 'en';
      await page
        .getByRole('button', { name: new RegExp(`${t('menu.language')}|${t('locale.label')}`) })
        .first()
        .click();
      await page.getByRole('menuitemradio', { name: message(other, `locale.${other}`) }).click();
      await expect(page.locator('html')).toHaveAttribute('lang', other);
      expect(new URL(page.url()).pathname).toBe(here);

      expect(errors).toEqual([]);
    });

    test('a visitor page load has no console error and no failed request', async ({ page }) => {
      await setLocale(page, PLAY, locale);
      expect(await loadEveryVisitorPage(page, locale)).toEqual([]);
    });

    test('mobile width 390 px has no horizontal scroll', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await setLocale(page, PLAY, locale);
      for (const p of ['/', '/upcoming', '/login']) {
        await go(page, `${PLAY}${p}`);
        await expectNoSideScroll(page);
      }
      await go(page, PLAY);
      await shot(page, locale, 'mobile-home');
    });

    // BLOCKED: accepted bet, My bets and the rejected bet need a wallet, and the only wallets are the public
    // accounts player1..5 (forbidden on production). Reported to the supervisor.
    test.fixme('one bet from a fresh demo player, My bets, rejected bet', () => undefined);
  });

  test.describe(`deployed back office (${locale})`, () => {
    const t = (key: string): string => message(locale, key);

    test('read-only walk: login, players, decision, rules, history, bad password', async ({
      page,
    }) => {
      const errors = watchConsole(page);
      await setLocale(page, BACKOFFICE, locale);

      await refuseWrongPassword(page, locale);

      // real login
      await go(page, `${BACKOFFICE}/backoffice/login`);
      await page.getByLabel(t('backoffice.login.username'), { exact: true }).fill('operator');
      await page.getByLabel(t('backoffice.login.password'), { exact: true }).fill('operator-demo');
      await page.getByRole('button', { name: t('backoffice.login.submit'), exact: true }).click();
      await page.waitForURL('**/backoffice');
      await page.waitForLoadState('networkidle');
      await shot(page, locale, 'bo-overview');
      await expectNoSeriousViolations(page);

      // players
      await go(page, `${BACKOFFICE}/backoffice/players`);
      const players = page.getByRole('table', { name: t('backoffice.players.title') });
      await expect(players.getByRole('row').nth(1)).toBeVisible();
      await shot(page, locale, 'bo-players');
      await expectNoSeriousViolations(page);

      // decisions: explanation, rule set version, stage timings
      await go(page, `${BACKOFFICE}/backoffice/decisions`);
      const explain = page
        .getByRole('button', { name: t('backoffice.decisions.explanation') })
        .first();
      await expect(explain).toBeVisible();
      await shot(page, locale, 'bo-decisions');
      await expectNoSeriousViolations(page);
      await explain.click();
      const drawer = page.getByRole('dialog');
      await expect(drawer.getByText(t('backoffice.decisions.ruleSetVersion'))).toBeVisible();
      await expect(drawer.getByText(t('backoffice.decisions.stageTimings')).first()).toBeVisible();
      await shot(page, locale, 'bo-decision');
      await page.keyboard.press('Escape');

      // rules and history
      await go(page, `${BACKOFFICE}/backoffice/rules`);
      await expect(
        page.getByRole('heading', { name: t('backoffice.rules.title') }).first(),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: t('backoffice.rules.history') }),
      ).toBeVisible();
      await expect(page.getByRole('table').last().getByRole('row').nth(1)).toBeVisible();
      await shot(page, locale, 'bo-rules');
      await expectNoSeriousViolations(page);

      await expectBackofficeFitsPhone(page);
      expect(errors).toEqual([]);
    });
  });
}
