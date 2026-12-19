import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, open, signIn, test } from './support';

// T102: the side menu stays below the sticky header like the bet slip, and scrolls on its own.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const DESKTOPS = [
  { width: 1920, height: 900 },
  { width: 1440, height: 900 },
];
/** Back office: `top-20`. Player front (T106): the menu starts under banner + header, the slip 12 px lower. */
const BACKOFFICE_TOP = 80;
const PLAYER_TOP = 87;
const SLIP_TOP = PLAYER_TOP + 12;

async function expectNoViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${String(v.nodes.length)}`)).toEqual([]);
}

/** Makes the page surely scrollable, whatever the number of matches at this hour, and goes to the end. */
async function scrollToEnd(page: Page): Promise<void> {
  await page.locator('main').evaluate((main) => {
    main.style.minHeight = '3000px';
  });
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
}

/** The box that scrolls inside each side menu: the first child of the player rail and of the back office nav. */
const PLAYER_MENU = '#side-rail > :first-child';
const BACKOFFICE_MENU = 'nav.gnr-sidebar > :first-child';

async function topOf(locator: Locator): Promise<number> {
  return (await locator.boundingBox())?.y ?? Number.NaN;
}

for (const viewport of DESKTOPS) {
  test(`the side menu stays in view like the bet slip at ${String(viewport.width)}x${String(viewport.height)}`, async ({
    app,
    t,
  }) => {
    await app.setViewportSize(viewport);
    // Signed out: browsing needs no login (T55), and the suite stays under the login rate limit.
    await open(app, '/upcoming');
    const menu = app.locator(PLAYER_MENU);
    await scrollToEnd(app);
    await expect(menu.getByRole('link', { name: t('menu.football') })).toBeInViewport();
    expect(await topOf(menu)).toBeCloseTo(PLAYER_TOP, 0);
    expect(await topOf(app.getByRole('complementary', { name: t('slip.panel') }))).toBeCloseTo(
      SLIP_TOP,
      0,
    );
    await expectNoViolations(app);

    for (const path of ['/bets', '/responsible-gaming']) {
      await open(app, path);
      await scrollToEnd(app);
      await expect(menu.getByRole('link', { name: t('menu.football') })).toBeInViewport();
      expect(await topOf(menu)).toBeCloseTo(PLAYER_TOP, 0);
      await expectNoViolations(app);
    }
  });
}

test('a side menu taller than the screen scrolls on its own, by mouse and by keyboard', async ({
  app,
}) => {
  await app.setViewportSize({ width: 1440, height: 320 });
  await open(app, '/upcoming');
  const menu = app.locator(PLAYER_MENU);
  const last = menu.getByRole('button').last();
  // The first load hides the menu (T106): a hover that retries meanwhile scrolls the page itself (T111)
  await expect(app.getByRole('article').first()).toBeVisible();
  await scrollToEnd(app);
  await expect(last).not.toBeInViewport();
  const pageY = await app.evaluate(() => window.scrollY);

  await menu.hover();
  await app.mouse.wheel(0, 2000);
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await app.evaluate(() => window.scrollY)).toBe(pageY);

  await menu.evaluate((node) => {
    node.scrollTop = 0;
  });
  await menu.getByRole('link').last().focus();
  await app.keyboard.press('Tab');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
});

test('the back office side menu stays in view too', async ({ app, t }) => {
  await app.setViewportSize({ width: 1440, height: 900 });
  await signIn(app, t, 'operator');
  await open(app, '/backoffice/decisions');
  await scrollToEnd(app);
  const menu = app.locator(BACKOFFICE_MENU);
  await expect(app.getByRole('link', { name: t('nav.overview') }).first()).toBeInViewport();
  expect(await topOf(menu)).toBeCloseTo(BACKOFFICE_TOP, 0);
  await expectNoViolations(app);
});
