import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, firstOdds, open, openBettableList, placeBet, test } from './support';

// T111: home, live tab and history on the real schedule with about ten matches in play (D161).
const OUT = path.resolve(__dirname, '../../../docs/test-evidence/T111-screens');
const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function check(page: Page, name: string): Promise<void> {
  const { width, scroll } = await page.evaluate(() => ({
    width: window.innerWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(scroll, `${name}: no sideways scroll`).toBeLessThanOrEqual(width);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${String(v.nodes.length)}`),
    name,
  ).toEqual([]);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

for (const viewport of SIZES) {
  const size = String(viewport.width);

  test(`home, live and history with ten live matches at ${size}px`, async ({ app, t }) => {
    await app.setViewportSize(viewport);
    await openBettableList(app);
    await firstOdds(app).click();
    if (viewport.width < 1101) {
      await app.getByRole('button', { name: /^Bet slip \(/ }).click();
    }
    await placeBet(app, t, '5');
    await expect(
      app.getByRole('status').filter({ hasText: t('player.betAccepted') }),
    ).toBeVisible();

    for (const [url, name] of [
      ['/', 'home'],
      ['/live', 'live'],
    ] as const) {
      await open(app, url);
      const tab = app.getByRole('tab', { name: new RegExp(`^${t('sportsbook.live')}`) });
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      const count = Number(/(\d+)\s*$/.exec(await tab.innerText())?.[1]);
      expect(count, 'matches in the live list').toBeGreaterThanOrEqual(8);
      await check(app, `${size}-${name}`);
      await app.screenshot({ path: path.join(OUT, `${size}-${name}-full.png`), fullPage: true });
    }

    await open(app, '/bets');
    await expect(app.getByRole('main').getByRole('listitem').first()).toBeVisible();
    await check(app, `${size}-history`);
  });
}
