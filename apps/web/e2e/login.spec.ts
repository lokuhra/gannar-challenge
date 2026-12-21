import AxeBuilder from '@axe-core/playwright';
import { balanceOf, expect, firstOdds, open, test } from './support';
import { DEMO_PASSWORD } from './support';

// T55: browsing is open; picking an odd or placing a bet asks for a login and returns to the same page.
test('a visitor browses without a session, picking an odd sends them to log in and back', async ({
  app,
  t,
}) => {
  await open(app, '/upcoming');
  await expect(app.getByRole('link', { name: t('playerLogin.logIn') }).first()).toBeVisible();
  await expect(balanceOf(app)).toHaveCount(0);
  await firstOdds(app).click();
  await expect(app).toHaveURL(/\/login\?next=%2Fupcoming$/);
  await expect(app.getByRole('heading', { name: t('playerLogin.title') })).toBeVisible();
  // no sign-up anywhere on the page
  await expect(
    app.getByRole('link', { name: /sign.?up|register|crear cuenta|cadastr/i }),
  ).toHaveCount(0);

  await app.getByLabel(t('playerLogin.username'), { exact: true }).fill('player1');
  await app.getByLabel(t('playerLogin.password'), { exact: true }).fill('wrong-password');
  await app.getByRole('button', { name: t('playerLogin.submit') }).click();
  await expect(app.getByRole('alert').filter({ hasText: t('playerLogin.invalid') })).toBeVisible();
  await expect(app).toHaveURL(/\/login/);

  await app.getByRole('button', { name: 'player5', exact: true }).click();
  await app.getByRole('button', { name: t('playerLogin.submit') }).click();
  await expect(app).toHaveURL(/\/upcoming$/);
  await expect(balanceOf(app)).toBeVisible();
  await app.getByRole('button', { name: t('account.menuLabel') }).click();
  await expect(app.getByRole('menu')).toContainText('player5');
});

test('the login page has no accessibility violations and lists the demo accounts', async ({
  app,
  t,
}) => {
  await open(app, '/login');
  await expect(app.getByRole('heading', { name: t('playerLogin.demoAccounts') })).toBeVisible();
  await expect(app.getByText(DEMO_PASSWORD)).toBeVisible();
  const results = await new AxeBuilder({ page: app })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('a request without a session cannot bet or read a wallet', async ({ app }) => {
  expect((await app.request.get('/api/demo/wallet')).status()).toBe(401);
  expect(await (await app.request.get('/api/player/me')).json()).toEqual({ authenticated: false });
  const bet = await app.request.post('/api/wallet/bet', {
    data: {
      matchId: 'LM-01',
      stake: '1.00',
      picks: [{ market: 'match_winner', selectionId: 'home' }],
    },
  });
  expect(bet.status()).toBe(401);
});
