import { randomUUID } from 'node:crypto';
import type { DemoMatch } from 'contracts';
import {
  expect,
  firstOdds,
  OPENING_BALANCE,
  openBettableList,
  openPlayerFront,
  test,
  walletTotal,
} from './support';

// T68, CA-11: a pick that stops being offered is said so in the slip and blocks Place bet; the BFF refuses a gone
// pick or a price the player did not see, with the money untouched (real API behind the BFF).

// Its own visitor address: the BFF allows 20 logins a minute per address, and these two logins would
// otherwise use up the budget of the specs that run after this one.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.68' } });
test('a pick that is no longer offered blocks Place bet and can be removed', async ({ app, t }) => {
  let isGone = false;
  await app.route('**/api/demo/match?**', async (route) => {
    if (!isGone) {
      await route.continue();
      return;
    }
    const match = (await (await route.fetch()).json()) as DemoMatch;
    await route.fulfill({ json: { ...match, markets: [] } });
  });
  await openBettableList(app);
  await firstOdds(app).click();
  const place = app.getByRole('button', { name: t('slip.place') });
  await expect(place).toBeEnabled();

  isGone = true;
  await expect(app.getByText(t('slip.notOffered'))).toBeVisible();
  await expect(place).toBeDisabled();
  await app.getByRole('button', { name: t('slip.remove') }).click();
  await expect(app.getByText(t('slip.empty'))).toBeVisible();
});

test('the BFF refuses a gone pick and an unseen price, and moves no money', async ({ app }) => {
  const playerId = await openPlayerFront(app);
  const list = (await (await app.request.get('/api/demo/matches')).json()) as DemoMatch[];
  const match = list.find((item) => !item.isLive && item.markets.length > 0);
  const market = match?.markets[0];
  const selection = market?.selections[0];
  if (!match || !market || !selection) throw new Error('no upcoming match with a market');
  const bet = async (pick: { selectionId: string; odds: string }): Promise<unknown> => {
    const response = await app.request.post('/api/wallet/bet', {
      headers: { origin: new URL(app.url()).origin },
      data: {
        key: randomUUID(),
        matchId: match.matchId,
        stake: '10.00',
        picks: [{ market: market.market, ...pick }],
      },
    });
    return response.json();
  };

  expect(await bet({ selectionId: 'gone', odds: selection.odds })).toMatchObject({
    decision: 'REJECTED',
    reasonCodes: ['MARKET_SUSPENDED'],
  });
  expect(await bet({ selectionId: selection.selectionId, odds: '999.00' })).toMatchObject({
    decision: 'REJECTED',
    reasonCodes: ['ODDS_CHANGED'],
  });
  expect(await walletTotal(playerId)).toBe(OPENING_BALANCE);
});
