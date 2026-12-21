import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { screensDir } from './screens';
import { expect, open, openPlayerFront, test } from './support';

// T106: header, side menu and loading screen laid out like gannar.com (design/gannar/reference-*.png, not part of the public copy).
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const ROOT = path.resolve(__dirname, '../../..');
const OUT = screensDir('T106-screens');
const SIZES = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
  { width: 1920, height: 904 },
];

async function expectNoViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${String(v.nodes.length)}`)).toEqual([]);
}

/** The reference above ours, both at their own pixels. */
async function compare(
  page: Page,
  referenceFile: string,
  ours: Buffer,
  name: string,
): Promise<void> {
  const referencePath = path.join(ROOT, 'design/gannar', referenceFile);
  // The public copy does not ship the gannar.com screenshots: no side-by-side sheet, the assertions still run
  if (!existsSync(referencePath)) return;
  const reference = readFileSync(referencePath);
  const image = (label: string, png: Buffer): string =>
    `<figure style="margin:0 0 12px"><figcaption>${label}</figcaption><img src="data:image/png;base64,${png.toString('base64')}"></figure>`;
  const sheet = await page.context().newPage();
  await sheet.setContent(
    `<body style="margin:0;width:max-content;background:#fff;font:14px sans-serif">${image('gannar.com', reference)}${image('ours', ours)}</body>`,
  );
  await sheet.locator('body').screenshot({ path: path.join(OUT, `${name}.png`) });
  await sheet.close();
}

const box = async (
  page: Page,
  selector: string,
): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await page.locator(selector).boundingBox();
  if (found === null) throw new Error(`${selector} is not on screen`);
  return found;
};

/** Menu flush and full height, header block of its width, logo over the content, same after scrolling. */
async function expectDesktopLayout(app: Page, height: number): Promise<void> {
  const left = await box(app, '[data-header-left]');
  const rail = await box(app, '#side-rail');
  expect(rail.x).toBe(0);
  expect(rail.width).toBeCloseTo(230, 0);
  expect(left.width).toBeCloseTo(rail.width, 0);
  expect(rail.y).toBeCloseTo(87, 0);
  const menu = await box(app, '#side-rail > :first-child');
  expect(menu.y + menu.height).toBeCloseTo(height, 0);
  const logo = await box(app, '[data-header-content] a[href="/"]');
  const content = await box(app, 'main > div');
  expect(Math.abs(logo.x - content.x)).toBeLessThanOrEqual(8);

  await app.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  expect((await box(app, '#side-rail > :first-child')).y).toBeCloseTo(87, 0);
  await expect(app.getByRole('note')).toBeInViewport();
  await app.evaluate(() => {
    window.scrollTo(0, 0);
  });
}

// T171: on a phone the demo banner stays on one line in every language
test('the demo banner is one line at 390px', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 844 });
  await open(app, '/');
  const lines = await app
    .getByRole('note')
    .first()
    .evaluate((note) => {
      const range = document.createRange();
      range.selectNodeContents(note);
      return range.getClientRects().length;
    });
  expect(lines).toBe(1);
});

for (const viewport of SIZES) {
  const size = String(viewport.width);

  test(`loading screen, then header and side menu at ${size}px`, async ({ app, t, uiLocale }) => {
    await app.setViewportSize(viewport);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await app.route('**/api/demo/matches', async (route) => {
      await gate;
      await route.continue();
    });
    const errors: string[] = [];
    app.on('pageerror', (error) => errors.push(error.message));
    await app.goto('/');
    // Measure after hydration: React may replace the server's nodes while it takes over
    await app.locator('html[data-hydrated="true"]').waitFor({ state: 'attached' });
    const loader = app.locator('[data-page-loader]');
    await expect(loader.getByRole('status', { name: t('common.loading') })).toBeVisible();
    await expect(app.locator('main h1')).toBeHidden();
    await expect(app.locator('#side-rail')).toBeHidden();
    const covered = await box(app, '[data-page-loader]');
    expect(covered.y).toBeCloseTo(87, 0);
    expect(covered.width).toBeCloseTo(viewport.width, 0);
    expect(covered.y + covered.height).toBeCloseTo(viewport.height, 0);
    // T111: banner + header end where the loading screen starts, so none of it is hidden under them
    expect((await box(app, '.player-top')).height).toBeCloseTo(87, 0);
    await expectNoViolations(app);
    await compare(
      app,
      'reference-loading.png',
      await app.screenshot(),
      `${uiLocale}-${size}-loading`,
    );
    release();
    await expect(loader).toBeHidden();

    await openPlayerFront(app);
    await expect(app.getByRole('article').first()).toBeVisible();
    if (viewport.width > 1100) await expectDesktopLayout(app, viewport.height);
    expect(await app.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );
    await expectNoViolations(app);
    await compare(app, 'reference-home-sidebar.png', await app.screenshot(), `${uiLocale}-${size}`);

    // Another tab never blanks the page again
    await open(app, '/responsible-gaming');
    await expectNoViolations(app);
    expect(errors).toEqual([]);
  });
}
