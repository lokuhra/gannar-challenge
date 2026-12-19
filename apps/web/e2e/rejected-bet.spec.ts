import {
  balanceOf,
  expect,
  OPENING_BALANCE,
  openBettableList,
  pickFirstSelection,
  placeBet,
  test,
  walletTotal,
} from './support';

// CA-3: a rejected bet shows the localized reason and the balance is unchanged.
test('rejects a stake above the maximum with a localized reason and no debit', async ({
  app,
  t,
}) => {
  const playerId = await openBettableList(app);
  await expect(app.getByRole('button', { name: t('account.menuLabel') })).toBeVisible();
  await pickFirstSelection(app);
  const before = await balanceOf(app).innerText();
  await placeBet(app, t, '900.00');
  const alert = app.getByRole('alert').filter({ hasText: t('player.betRejected') });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(t('reason.STAKE_ABOVE_MAX'));
  await expect(alert).toContainText(t('player.balanceUnchanged'));
  await expect(balanceOf(app)).toHaveText(before);
  expect(await walletTotal(playerId)).toBe(OPENING_BALANCE);
});
