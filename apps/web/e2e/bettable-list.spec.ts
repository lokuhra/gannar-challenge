import { FIXTURE_MATCHES, mockMatches, type FixtureMatch } from './fixtures/matches';
import { expect, firstOdds, openBettableList, test } from './support';

// T40 (e2e flakiness): the live list holds a single match in play for most of the time, and that match can be
// without markets, locked for a goal or at full time. A spec that must bet picks a match it can bet on, never
// "whatever comes first on the home page".
const UPCOMING = FIXTURE_MATCHES.filter((match) => !match.isLive);
const [LIVE] = FIXTURE_MATCHES.filter((match) => match.isLive);

test('a list whose only live match has no markets still offers a bettable pick', async ({
  app,
}) => {
  if (!LIVE) throw new Error('the fixture has no live match');
  const noMarkets: FixtureMatch = { ...LIVE, markets: [] };
  await mockMatches(app, [noMarkets, ...UPCOMING]);
  await openBettableList(app);
  await firstOdds(app).click();
  await expect(firstOdds(app)).toHaveAttribute('aria-pressed', 'true');
});
