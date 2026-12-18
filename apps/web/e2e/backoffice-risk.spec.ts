import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { API_URL, PROVIDER_KEY } from './env';
import { expect, open, signIn, test } from './support';

const REPO_ROOT = path.resolve(__dirname, '../../..');

/** Drives the real API with the seeded simulator CLI: probers and bots look risky within seconds. */
function runSimulator(): void {
  const args = [
    '--filter',
    'simulator',
    'start',
    '--base-url',
    API_URL,
    '--provider-key',
    PROVIDER_KEY,
    '--seed',
    '42',
    '--rate',
    '40',
    '--duration',
    '8',
    '--players',
    '6',
    '--mix',
    'prober=1,bot=1,sharp=1',
  ];
  const result = spawnSync('pnpm', args, { cwd: REPO_ROOT, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`simulator failed:\n${result.stdout}${result.stderr}`);
}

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
