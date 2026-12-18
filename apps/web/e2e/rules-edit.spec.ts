import type { Page } from '@playwright/test';
import {
  expect,
  open,
  pickPlayerAndSelection,
  placeBet,
  seedPlayer,
  signIn,
  test,
  walletTotal,
} from './support';

type T = (key: string) => string;

interface MaxStakeChange {
  base: string;
  live: string;
  reason: string;
}

async function publishMaxStake(page: Page, t: T, change: MaxStakeChange): Promise<void> {
  const { base, live, reason } = change;
  await open(page, '/backoffice/rules');
  const group = page.getByRole('group', { name: t('backoffice.rules.limit.maxStake') });
  await group.getByLabel(t('backoffice.rules.base'), { exact: true }).fill(base);
  await group.getByLabel(t('backoffice.rules.live'), { exact: true }).fill(live);
  await page.getByLabel(t('backoffice.rules.reasonLabel')).fill(reason);
  await page.getByRole('button', { name: t('backoffice.rules.save') }).click();
  await expect(
    page.getByRole('status').filter({ hasText: t('backoffice.rules.saved') }),
  ).toBeVisible();
}

async function tryBet(page: Page, t: T, playerName: string, stake: string): Promise<void> {
  await open(page, '/');
  await expect(page.getByLabel(t('player.picker'))).toBeVisible();
  await pickPlayerAndSelection(page, t, { playerId: '', displayName: playerName });
  await placeBet(page, t, stake);
}

// CA-5: an operator edit changes the next decision and is listed in the history with reason and author.
test('a lowered maximum stake rejects the next bet and shows in the history', async ({
  app,
  t,
}) => {
  const player = await seedPlayer('rules', '3000.00');
  const reason = `e2e lower max stake ${player.playerId}`;
  await signIn(app, t, 'operator');

  await tryBet(app, t, player.displayName, '100.00');
  await expect(app.getByRole('status').filter({ hasText: t('player.betAccepted') })).toBeVisible();
  await expect.poll(() => walletTotal(player.playerId)).toBe('2900.00');

  await publishMaxStake(app, t, { base: '50.00', live: '25.00', reason });
  await tryBet(app, t, player.displayName, '100.00');
  const alert = app.getByRole('alert').filter({ hasText: t('player.betRejected') });
  await expect(alert).toContainText(t('reason.STAKE_ABOVE_MAX'));
  expect(await walletTotal(player.playerId)).toBe('2900.00');

  await open(app, '/backoffice/rules');
  const history = app.getByRole('table', { name: t('backoffice.rules.history') });
  await expect(history).toContainText(reason);
  await expect(history).toContainText('operator');

  await publishMaxStake(app, t, {
    base: '500.00',
    live: '250.00',
    reason: `e2e restore ${player.playerId}`,
  });
});
