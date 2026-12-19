import type { Page } from '@playwright/test';
import {
  expect,
  openBettableList,
  open,
  pickFirstSelection,
  placeBet,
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

/** Bets as the context's demo player (the session cookie keeps it across visits, D913); returns its id. */
async function tryBet(page: Page, t: T, stake: string, again?: string): Promise<string> {
  // The first bet logs a fresh account in; the second one keeps the session cookie of that account.
  const playerId = again ?? (await openBettableList(page));
  if (again !== undefined) await open(page, '/upcoming');
  await pickFirstSelection(page);
  await placeBet(page, t, stake);
  return playerId;
}

// CA-5: an operator edit changes the next decision and is listed in the history with reason and author.
test('a lowered maximum stake rejects the next bet and shows in the history', async ({
  app,
  t,
}) => {
  await signIn(app, t, 'operator');

  const playerId = await tryBet(app, t, '100.00');
  const reason = `e2e lower max stake ${playerId}`;
  await expect(app.getByRole('status').filter({ hasText: t('player.betAccepted') })).toBeVisible();
  await expect.poll(() => walletTotal(playerId)).toBe('900.00');

  await publishMaxStake(app, t, { base: '50.00', live: '25.00', reason });
  expect(await tryBet(app, t, '100.00', playerId)).toBe(playerId);
  const alert = app.getByRole('alert').filter({ hasText: t('player.betRejected') });
  await expect(alert).toContainText(t('reason.STAKE_ABOVE_MAX'));
  expect(await walletTotal(playerId)).toBe('900.00');

  await open(app, '/backoffice/rules');
  const history = app.getByRole('table', { name: t('backoffice.rules.history') });
  await expect(history).toContainText(reason);
  await expect(history).toContainText('operator');

  await publishMaxStake(app, t, {
    base: '500.00',
    live: '250.00',
    reason: `e2e restore ${playerId}`,
  });
});
