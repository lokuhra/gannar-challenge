import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { firstOdds, expect, open, openBettableList, signIn, test, walletTotal } from './support';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// Measured (T53a/T55b): 75 presses to the first odds (the featured carousel comes first). The bettable list is
// the fullest section (up to a dozen cards): 400 is a bound that still fails if something cannot be reached.
const MAX_TABS = 400;
/** From the focused slip to its stake field: the two tabs and little else (T118). */
const TABS_INSIDE_SLIP = 8;

/** Presses Tab until the locator has focus; fails when it is not reachable by keyboard. */
async function tabTo(page: Page, target: Locator, max = MAX_TABS): Promise<void> {
  for (let presses = 0; presses < max; presses++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((node) => node === document.activeElement)) return;
  }
  throw new Error('not reachable with the Tab key');
}

async function expectNoViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`,
  );
  expect(summary).toEqual([]);
}

// CA-9: keyboard-only use of the bet slip and the rules form, labels on every control, AA contrast.
test('the bet slip works with the keyboard only', async ({ app, t }) => {
  const playerId = await openBettableList(app);
  await expect(app.getByRole('button', { name: t('account.menuLabel') })).toBeVisible();

  // The first Tab stop is "Skip to matches": it jumps over the header and the side menu (T53a).
  const skip = app.getByRole('link', { name: t('menu.skipToMain') });
  await tabTo(app, skip);
  await expect(skip).toBeVisible();
  await app.keyboard.press('Enter');
  const firstSelection = firstOdds(app);
  await tabTo(app, firstSelection);
  await app.keyboard.press('Enter');
  await expect(firstSelection).toHaveAttribute('aria-pressed', 'true');

  // The next stop after the picked odd skips the other cards and lands in the slip (T118).
  await app.keyboard.press('Tab');
  const skipToSlip = app.locator('a[href="#bet-slip"]:focus');
  await expect(skipToSlip).toHaveText(t('slip.skipTo'));
  await expect(skipToSlip).toBeVisible();
  await app.keyboard.press('Enter');

  const stake = app.getByLabel(t('slip.stakeLabel'), { exact: true });
  await tabTo(app, stake, TABS_INSIDE_SLIP);
  await app.keyboard.press('Control+A');
  await app.keyboard.type('15.00');
  await tabTo(app, app.getByRole('button', { name: t('slip.place') }));
  await app.keyboard.press('Enter');
  await expect(app.getByRole('status').filter({ hasText: t('player.betAccepted') })).toBeVisible();
  await expect.poll(() => walletTotal(playerId)).toBe('985.00');
});

test('the rules form works with the keyboard only', async ({ app, t }) => {
  await signIn(app, t, 'operator');
  await open(app, '/backoffice/rules');
  const group = app.getByRole('group', { name: t('backoffice.rules.limit.minStake') });
  const field = group.getByLabel(t('backoffice.rules.base'), { exact: true });
  await tabTo(app, field);
  await expect(field).toBeFocused();
  const reason = app.getByLabel(t('backoffice.rules.reasonLabel'));
  await tabTo(app, reason);
  await app.keyboard.type('x');
  await tabTo(app, app.getByRole('button', { name: t('backoffice.rules.save') }));
  await app.keyboard.press('Enter');
  // A too-short reason is refused and announced next to the field, reachable without a mouse.
  await expect(app.getByText(t('backoffice.rules.reasonRequired'))).toBeVisible();
});

for (const [name, url, operator] of [
  ['player front', '/', false],
  ['back office login', '/backoffice/login', false],
  ['back office overview', '/backoffice', true],
  ['back office players', '/backoffice/players', true],
  ['back office decisions', '/backoffice/decisions', true],
  ['back office rules', '/backoffice/rules', true],
] as const) {
  test(`axe finds no WCAG A/AA violations on the ${name}`, async ({ app, t }) => {
    if (operator) await signIn(app, t, 'operator');
    await open(app, url);
    await app.waitForLoadState('networkidle');
    await expectNoViolations(app);
  });
}
