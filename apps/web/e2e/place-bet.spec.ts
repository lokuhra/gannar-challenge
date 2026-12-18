import {
  balanceOf,
  expect,
  open,
  pickPlayerAndSelection,
  placeBet,
  seedPlayer,
  test,
  walletTotal,
} from './support';

// CA-2: an accepted bet end to end; runs once per locale (smoke path).
test('places an accepted bet and the balance drops by the stake', async ({ app, t }) => {
  const player = await seedPlayer('accepted');
  await open(app, '/');
  await expect(app.getByLabel(t('player.picker'))).toBeVisible();
  await pickPlayerAndSelection(app, t, player);
  await placeBet(app, t, '25.00');
  await expect(app.getByRole('status').filter({ hasText: t('player.betAccepted') })).toBeVisible();
  await expect.poll(() => walletTotal(player.playerId)).toBe('975.00');
  await expect(balanceOf(app)).toContainText('975');
  await expect(app.getByRole('heading', { name: t('player.openBets') })).toBeVisible();
  await expect(app.getByText(t('player.noOpenBets'))).toHaveCount(0);
});
