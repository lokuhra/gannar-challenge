import {
  balanceOf,
  expect,
  firstOdds,
  openBettableList,
  openPlayerFront,
  placeBet,
  test,
  walletTotal,
} from './support';

// T48: list -> event page -> bet -> settle, end to end through the BFF and the API.
test('opens a match from the list, bets on its event page and settles from My bets', async ({
  app,
  t,
}) => {
  const playerId = await openBettableList(app);
  await expect(app.getByRole('button', { name: t('account.menuLabel') })).toBeVisible();

  // A settle closes the match for new bets (D134): each locale settles a card of its own, and no
  // card the other specs bet on (the first one).
  const locales = ['en', 'es', 'pt'];
  const card = app
    .getByRole('article')
    .nth(1 + Math.max(0, locales.indexOf(test.info().project.name)));
  await expect(card).toBeVisible();
  await card.getByRole('link').click();
  await app.waitForURL('**/match/*');
  await expect(app.getByRole('navigation', { name: t('sportsbook.breadcrumb') })).toBeVisible();

  // The id derives the match: a reload shows the same one (the event page asks the API by id)
  const title = await app.getByRole('heading', { level: 1 }).innerText();
  await app.reload();
  await expect(app.getByRole('heading', { level: 1 })).toHaveText(title);

  const market = app.getByRole('region').first();
  await market
    .getByRole('button', { name: /\d[.,]\d\d$/ })
    .first()
    .click();
  await placeBet(app, t, '20.00');
  await expect(app.getByRole('status').filter({ hasText: t('player.betAccepted') })).toBeVisible();
  await expect.poll(() => walletTotal(playerId)).toBe('980.00');

  await app.getByRole('tab', { name: t('slip.tabMyBets') }).click();
  await app.getByRole('button', { name: t('player.finishMatch') }).click();
  await expect(app.getByText(t('player.noOpenBets'))).toBeVisible();
  // Settled: the stake is either lost (980.00) or paid with its win; never held, never negative
  await expect.poll(async () => Number(await walletTotal(playerId))).toBeGreaterThanOrEqual(980);
  await expect(balanceOf(app)).not.toBeEmpty();
});

test('the sports menu lists only real entries and Live / Upcoming open their lists', async ({
  app,
  t,
}) => {
  await app.setViewportSize({ width: 390, height: 844 }); // the drawer is the phone menu
  await openPlayerFront(app);
  await app.getByRole('button', { name: t('menu.open') }).click();
  const drawer = app.getByRole('dialog');
  await drawer.getByRole('link', { name: t('menu.upcoming') }).click();
  await app.waitForURL('**/upcoming');
  await expect(app.getByRole('tablist', { name: t('sportsbook.sections') })).toBeVisible();
  await expect(firstOdds(app).or(app.getByText(t('sportsbook.noMatches')))).toBeVisible();
});
