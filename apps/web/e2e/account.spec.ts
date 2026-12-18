import { expect, openPlayerFront, test } from './support';

// T41b / T55: account menu of the signed-in player; log out ends the session; drawer on mobile.
test('log out ends the session: the header offers Log in and the old cookie is refused', async ({
  app,
  t,
}) => {
  await openPlayerFront(app);
  await app.getByRole('button', { name: t('account.menuLabel') }).click();
  await expect(app.getByRole('menu')).toContainText(t('account.noBets'));
  await app.getByRole('menuitem', { name: t('nav.signOut') }).click();
  await expect(app.getByRole('link', { name: t('playerLogin.logIn') })).toBeVisible();
  expect((await app.request.get('/api/player/me')).status()).toBe(401);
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
