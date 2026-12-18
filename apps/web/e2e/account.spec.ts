import { expect, openPlayerFront, test, OPENING_BALANCE, walletTotal } from './support';

// T41b: account menu of the anonymous demo player, sign out = a new demo player, drawer on mobile.
test('sign out starts over with a new demo player and a fresh balance', async ({ app, t }) => {
  const first = await openPlayerFront(app);
  await app.getByRole('button', { name: t('account.menuLabel') }).click();
  await expect(app.getByRole('menu')).toContainText(t('account.noBets'));
  const second = app.waitForResponse(
    (response) =>
      response.url().endsWith('/api/demo/session') && response.request().method() === 'POST',
  );
  await app.getByRole('menuitem', { name: t('nav.signOut') }).click();
  const body = (await (await second).json()) as { playerId: string };
  expect(body.playerId).not.toBe(first);
  expect(await walletTotal(body.playerId)).toBe(OPENING_BALANCE);
});

test('the side menu opens as a drawer on a phone and shows only real destinations', async ({
  app,
  t,
}) => {
  await app.setViewportSize({ width: 390, height: 844 });
  await openPlayerFront(app);
  await app.getByRole('button', { name: t('menu.open') }).click();
  const drawer = app.getByRole('dialog');
  await expect(drawer.getByRole('link', { name: t('menu.responsibleGaming') })).toBeVisible();
  await drawer.getByRole('link', { name: t('menu.history') }).click();
  await expect(app).toHaveURL(/\/bets$/);
  await expect(app.getByRole('heading', { name: t('myBets.title') })).toBeVisible();
});
