import {
  balanceOf,
  expect,
  openBettableList,
  pickFirstSelection,
  placeBet,
  test,
  walletTotal,
} from './support';

// CA-2: an accepted bet end to end; runs once per locale (smoke path). The visitor's own demo player (D913).
test('places an accepted bet and the balance drops by the stake', async ({ app, t }) => {
  const playerId = await openBettableList(app);
  await expect(app.getByRole('button', { name: t('account.menuLabel') })).toBeVisible();
  await pickFirstSelection(app);
  await placeBet(app, t, '25.00');
  await expect(app.getByRole('status').filter({ hasText: t('player.betAccepted') })).toBeVisible();
  await expect.poll(() => walletTotal(playerId)).toBe('975.00');
  await expect(balanceOf(app)).toContainText('975');
  await app.getByRole('tab', { name: t('slip.tabMyBets') }).click();
  await expect(app.getByRole('heading', { name: t('player.openBets') })).toBeVisible();
  await expect(app.getByText(t('player.noOpenBets'))).toHaveCount(0);
});
