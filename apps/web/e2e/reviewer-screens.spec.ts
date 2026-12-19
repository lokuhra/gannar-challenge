import path from 'node:path';
import type { Page } from '@playwright/test';
import { screensDir } from './screens';
import {
  expect,
  firstOdds,
  message,
  open,
  openBettableList,
  openPlayerFront,
  placeBet,
  runSimulator,
  signIn,
  test,
} from './support';

// T121: the screens the reviewer documents point to (home, live tab, bet slip, back office). English only;
// `E2E_SAVE_SCREENS=1` refreshes docs/test-evidence/T121-screens.
const OUT = screensDir('T121-screens');
const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
] as const;

/**
 * The viewport once nothing in it is still loading. Not `networkidle`: the back office polls, so the network
 * of a busy overview never goes quiet.
 */
async function shot(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('status', { name: message('en', 'common.loading') })).toHaveCount(0);
  await expect(page.locator('[data-page-loader]:visible')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

test.beforeAll(() => {
  // Decisions, players with a risk level and live figures for the back office screens
  runSimulator(1000 + Math.floor(Math.random() * 90_000));
});

for (const size of SIZES) {
  test(`reviewer screens of the player front at ${size.name}`, async ({ app, t }) => {
    await app.setViewportSize({ width: size.width, height: size.height });
    for (const [url, name] of [
      ['/', 'home'],
      ['/live', 'live'],
    ] as const) {
      if (url === '/') await openPlayerFront(app);
      else await open(app, url);
      await expect(app.getByRole('article').first()).toBeVisible();
      await shot(app, `${size.name}-${name}`);
    }

    await openBettableList(app);
    await firstOdds(app).click();
    if (size.width < 1101) await app.getByRole('button', { name: /^Bet slip \(/ }).click();
    await app.getByLabel(t('slip.stakeLabel'), { exact: true }).fill('10');
    await shot(app, `${size.name}-bet-slip`);
    await placeBet(app, t, '10');
    await expect(
      app.getByRole('status').filter({ hasText: t('player.betAccepted') }),
    ).toBeVisible();
    await shot(app, `${size.name}-bet-accepted`);
  });

  test(`reviewer screens of the back office at ${size.name}`, async ({ app, t }) => {
    await app.setViewportSize({ width: size.width, height: size.height });
    await signIn(app, t, 'operator');
    await expect(app.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(app, `${size.name}-backoffice-overview`);

    await open(app, '/backoffice/decisions');
    await expect(app.getByRole('table').getByRole('row').nth(1)).toBeVisible();
    await shot(app, `${size.name}-backoffice-decisions`);
    await app
      .getByRole('button', { name: t('backoffice.decisions.details') })
      .first()
      .click();
    const drawer = app.getByRole('dialog');
    await expect(drawer.getByRole('table').first()).toBeVisible();
    // Every limit check shows its value, limit and result without scrolling the drawer's tables sideways
    const overflow = await drawer
      .locator('.gnr-table-panel')
      .evaluateAll((panels) => panels.map((panel) => panel.scrollWidth - panel.clientWidth));
    expect(Math.max(...overflow), 'table wider than the drawer').toBeLessThanOrEqual(0);
    await shot(app, `${size.name}-backoffice-decision`);

    await open(app, '/backoffice/rules');
    await expect(app.getByRole('heading', { name: t('backoffice.rules.history') })).toBeVisible();
    await shot(app, `${size.name}-backoffice-rules`);
  });
}
