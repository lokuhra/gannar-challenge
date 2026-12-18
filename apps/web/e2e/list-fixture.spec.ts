import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { FIXTURE_MATCHES, mockMatches } from './fixtures/matches';
import { expect, openPlayerFront, test } from './support';

// T48c: the football list with ten matches, four of them live, from a route-mocked BFF (no stack data
// needed), covered by e2e and axe. Screens at 1440 and 390 go next to the other evidence.
const OUT = path.resolve(__dirname, '../../../docs/test-evidence/T48e-screens');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * `modalOpen` skips only `aria-hidden-focus`: while the Radix listbox is open it hides the page behind it
 * and traps focus inside, which axe cannot see, so it reports the hidden buttons as focusable.
 */
async function expectNoViolations(page: Page, modalOpen = false): Promise<void> {
  const builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  const results = await (
    modalOpen ? builder.disableRules(['aria-hidden-focus']) : builder
  ).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([]);
}

test.beforeEach(async ({ app }) => {
  await mockMatches(app);
});

test('the list shows the four live matches as rows with badge, minute, score and flags', async ({
  app,
  t,
}) => {
  await app.setViewportSize({ width: 1440, height: 900 });
  await openPlayerFront(app);
  const live = FIXTURE_MATCHES.filter((match) => match.isLive);
  await expect(app.getByRole('article')).toHaveCount(live.length);
  for (const match of live) {
    const row = app.getByRole('article', {
      name: new RegExp(`${match.homeTeam} vs ${match.awayTeam}`),
    });
    await expect(row.getByText(t('sportsbook.liveBadge'))).toBeVisible();
    await expect(
      row.getByRole('img', { name: new RegExp(`${match.homeTeam} \\d, ${match.awayTeam} \\d`) }),
    ).toBeVisible();
  }
  await expect(
    app.getByRole('tab', { name: new RegExp(`^${t('sportsbook.live')}\\s*4$`) }),
  ).toBeVisible();
  // Italy and Germany draw their flags, CONMEBOL keeps the globe
  await expect(app.locator('article svg[data-flag="IT"]')).toHaveCount(1);
  await expect(app.locator('article svg[data-flag="CO"]')).toHaveCount(1);
  await expect(app.locator('article svg.lucide-globe')).toHaveCount(1);
});

test('the featured carousel shows wide readable cards at 1440', async ({ app, t }) => {
  await app.setViewportSize({ width: 1440, height: 900 });
  await openPlayerFront(app);
  const carousel = app.getByRole('region', { name: t('sportsbook.featured') });
  const cards = carousel.getByRole('group');
  // six upcoming matches first, then live ones up to ten cards
  await expect(cards).toHaveCount(10);
  const track = await carousel.getByRole('list').boundingBox();
  const boxes = await cards.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().toJSON() as { x: number; width: number }),
  );
  const visible = boxes.filter(
    (box) => track !== null && box.x + box.width <= track.x + track.width + 1,
  );
  // 255 px cards beside the rail and the 300 px slip: two whole cards and a part of the third
  expect(visible.length).toBeGreaterThanOrEqual(2);
  expect(visible.length).toBeLessThanOrEqual(5);
  expect(boxes[0]?.width ?? 0).toBeGreaterThanOrEqual(180);
  // the Draw label must fit whole, not "Dr..."
  const draw = cards
    .first()
    .getByRole('button', { name: new RegExp(`${t('selection.draw')}.*\\d\\.\\d\\d$`) });
  const label = draw.locator('span').first();
  expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test('stars survive a reload', async ({ app }) => {
  await openPlayerFront(app);
  const star = app.getByRole('button', { name: / - Serie A$/ }).first();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  expect(await app.evaluate(() => localStorage.getItem('gannar:favorites:v1'))).toContain(
    'league:Serie A',
  );
  await app.reload();
  await expect(app.getByRole('button', { name: / - Serie A$/, pressed: true })).toBeVisible();
  await app.evaluate(() => {
    localStorage.removeItem('gannar:favorites:v1');
  });
});

test('the market dropdowns open with the keyboard and change the odds column', async ({
  app,
  t,
}) => {
  await openPlayerFront(app);
  const second = app.getByRole('combobox', { name: t('sportsbook.marketColumn2') });
  await second.focus();
  await app.keyboard.press('Enter');
  await expect(app.getByRole('listbox')).toBeVisible();
  await expect(app.getByRole('option').first()).toBeVisible();
  // Radix moves focus to the chosen option once the list is mounted
  await expect(app.getByRole('option', { selected: true })).toBeFocused();
  await app.keyboard.press('ArrowUp');
  // Wait for the arrow to move the focus before choosing (Enter too early picked the old option under load)
  await expect(
    app.getByRole('option', { name: t('sportsbook.shortMarket.match_winner') }),
  ).toBeFocused();
  await app.keyboard.press('Enter');
  await expect(app.getByRole('listbox')).toBeHidden();
  await expect(second).toBeFocused();
  await expect(second).toHaveText(t('sportsbook.shortMarket.match_winner'));
});

test('the list and the open dropdown have no accessibility violations', async ({ app, t }) => {
  await app.setViewportSize({ width: 1440, height: 900 });
  await openPlayerFront(app);
  await expect(app.getByRole('article')).toHaveCount(4);
  await expectNoViolations(app);
  await app.getByRole('combobox', { name: t('sportsbook.marketColumn1') }).click();
  await expect(app.getByRole('listbox')).toBeVisible();
  await expectNoViolations(app, true);
});

test('at 1920 at least four whole cards fit the carousel', async ({ app, t }) => {
  await app.setViewportSize({ width: 1920, height: 1080 });
  await openPlayerFront(app);
  const carousel = app.getByRole('region', { name: t('sportsbook.featured') });
  const cards = carousel.getByRole('group');
  await expect(cards).toHaveCount(10);
  const track = await carousel.getByRole('list').boundingBox();
  const boxes = await cards.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().toJSON() as { x: number; width: number }),
  );
  const whole = boxes.filter(
    (box) =>
      track !== null && box.x >= track.x - 1 && box.x + box.width <= track.x + track.width + 1,
  );
  expect(whole.length).toBeGreaterThanOrEqual(4);
});

test('a live row writes its league whole at 1440, not cut with an ellipsis', async ({ app }) => {
  await app.setViewportSize({ width: 1440, height: 900 });
  await openPlayerFront(app);
  const row = app.getByRole('article').first();
  const league = row.getByText(/ - Serie A$/);
  await expect(league).toBeVisible();
  expect(await league.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
});

for (const size of [
  { name: '1920', width: 1920, height: 1080 },
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
] as const) {
  test(`list with ten matches at ${size.name}: no sideways overflow, screens saved`, async ({
    app,
    t,
  }) => {
    await app.setViewportSize({ width: size.width, height: size.height });
    await openPlayerFront(app);
    await expect(app.getByRole('article').first()).toBeVisible();
    expect(
      await app.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await app.screenshot({ path: path.join(OUT, `list-${size.name}.png`), fullPage: true });
    await app.getByRole('combobox', { name: t('sportsbook.marketColumn1') }).click();
    await expect(app.getByRole('listbox')).toBeVisible();
    await app.screenshot({ path: path.join(OUT, `list-${size.name}-select-open.png`) });
    await app.keyboard.press('Escape');
  });
}
