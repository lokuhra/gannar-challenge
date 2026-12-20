import type { Locator, Page } from '@playwright/test';
import { screensDir } from './screens';
import { expect, openBettableList, test, walletTotal } from './support';

// T136, CA-13 and CA-14: an accumulator of two matches end to end (real API behind the BFF).

// Its own visitor address: the BFF allows 20 logins a minute per address.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.136' } });

/** The first odds button of the n-th match card that offers odds. */
function oddsOfCard(page: Page, index: number): Locator {
  const odds = page.locator('button[aria-pressed]:enabled').filter({ hasText: /\d[.,]\d\d$/ });
  return page
    .locator('main :is(article, [role="group"]:not(article *)):not(section[aria-label] *)')
    .filter({ has: odds })
    .nth(index)
    .locator('button[aria-pressed]:enabled')
    .filter({ hasText: /\d[.,]\d\d$/ })
    .first();
}

for (const width of [1280, 390]) {
  test(`an accumulator of two matches is placed and settled at ${String(width)} px`, async ({
    app,
    t,
  }) => {
    await app.setViewportSize({ width, height: 844 });
    const playerId = await openBettableList(app);
    await oddsOfCard(app, 0).click();
    await oddsOfCard(app, 1).click();
    const isPhone = width < 1101;
    if (isPhone) await app.locator('#bet-slip').click();
    const legs = app.getByRole('list', { name: t('slip.title') }).getByRole('listitem');
    await expect(legs).toHaveCount(2);
    await expect(app.getByText(t('slip.accumulator'))).toBeVisible();
    await app.getByLabel(t('slip.stakeLabel'), { exact: true }).fill('10');
    await app.screenshot({ path: `${screensDir('T136-screens')}/slip-combo-${String(width)}.png` });
    await app.getByRole('button', { name: t('slip.place') }).click();
    await expect(app.getByText(t('player.betAccepted'))).toBeVisible();
    await expect.poll(() => walletTotal(playerId)).toBe('990.00');

    await app.getByRole('tab', { name: t('slip.tabMyBets') }).click();
    await app.getByRole('button', { name: t('player.finishMatches') }).click();
    await expect(app.getByText(t('player.finished'))).toBeVisible();
    await expect(app.getByText(t('player.noOpenBets'))).toBeVisible();

    // The history names the accumulator and lists both legs with their teams
    await app.goto('/bets');
    const title = t('myBets.accumulator').split(' ·')[0] ?? '';
    const entry = app.locator('main li').filter({ hasText: title }).first();
    await expect(entry).toBeVisible();
    await expect(entry.getByRole('listitem')).toHaveText([/^\D+ vs .+ · /, /^\D+ vs .+ · /]);
  });
}
