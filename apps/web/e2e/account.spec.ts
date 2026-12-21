import type { APIRequestContext } from '@playwright/test';
import { DEMO_PASSWORD, expect, openPlayerFront, test } from './support';

/** The session ended: `me` answers the visitor's 200 (T168), the wallet still refuses. */
async function expectLoggedOut(request: APIRequestContext): Promise<void> {
  expect(await (await request.get('/api/player/me')).json()).toEqual({ authenticated: false });
  expect((await request.get('/api/demo/wallet')).status()).toBe(401);
}

// T41b / T55: account menu of the signed-in player; log out ends the session; drawer on mobile.
test('log out ends the session: the header offers Log in and the old cookie is refused', async ({
  app,
  t,
}) => {
  await openPlayerFront(app);
  await app.getByRole('button', { name: t('account.menuLabel') }).click();
  await expect(app.getByRole('menu')).toContainText(t('account.noBets'));
  await app.getByRole('menuitem', { name: t('nav.signOut'), exact: true }).click();
  await expect(app.getByRole('link', { name: t('playerLogin.logIn') })).toBeVisible();
  await expectLoggedOut(app.request);
});

test('logging out ends only this session; Log out everywhere ends the others too; Reset demo balance answers (T55a)', async ({
  app,
  request,
  t,
}) => {
  const username = await openPlayerFront(app);
  const other = await request.post('/api/player/login', {
    data: { username, password: DEMO_PASSWORD },
  });
  expect(other.status()).toBe(200);
  expect((await request.get('/api/player/me')).status()).toBe(200);

  await app.getByRole('button', { name: t('account.menuLabel') }).click();
  await app.getByRole('menuitem', { name: t('account.resetBalance') }).click();
  await expect(
    app.getByRole('status').filter({ hasText: t('account.resetNotNeeded') }),
  ).toBeVisible();
  await app.keyboard.press('Escape');

  await app.getByRole('button', { name: t('account.menuLabel') }).click();
  await app.getByRole('menuitem', { name: t('nav.signOut'), exact: true }).click();
  await expect(app.getByRole('link', { name: t('playerLogin.logIn') })).toBeVisible();
  await expectLoggedOut(app.request);
  expect((await request.get('/api/demo/wallet')).status()).toBe(200);

  expect((await request.post('/api/player/logout-all')).status()).toBe(204);
  await expectLoggedOut(request);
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
