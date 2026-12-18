import { expect, open, runSimulator, signIn, test } from './support';

// CA-4: the back office shows level, signals and requests analysed for a risky simulated player.
test('shows a risky simulated player with level, signals and requests analysed', async ({
  app,
  t,
}) => {
  runSimulator();
  await signIn(app, t, 'operator');
  await open(app, '/backoffice/players');
  await app.getByLabel(t('backoffice.players.onlyRisky')).check();
  const table = app.getByRole('table', { name: t('backoffice.players.title') });
  const row = table
    .getByRole('row')
    .filter({ hasText: t('backoffice.players.riskYes') })
    .first();
  await expect(row).toBeVisible();
  const cells = row.getByRole('cell');
  await expect(cells.nth(2)).not.toHaveText('');
  await expect(cells.nth(4).getByRole('listitem').first()).toBeVisible();
  await expect(cells.nth(5)).toHaveText(/^[1-9]\d*$/);
  await row.getByRole('link').click();
  await expect(
    app.getByRole('table', { name: t('backoffice.players.signalBreakdown') }),
  ).toBeVisible();
  await expect(
    app.getByRole('heading', { name: t('backoffice.players.levelHistory') }),
  ).toBeVisible();
});
