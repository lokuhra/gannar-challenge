import { beforeAll, describe, expect, it } from 'vitest';
import {
  configureLiveBudget,
  generateCatalogue,
  listCatalogue,
  resetLiveCache,
} from '../../src/demo/match-generator';

// T107: ten matches are in play, and pricing one from its simulations takes tens of milliseconds of
// CPU. The list must let other requests (bets) run between one match and the next.
const NOW = new Date('2026-12-18T20:30:00.000Z');
const SECRET = 'yield-secret-0123456789abcdef0123456';

beforeAll(() => {
  configureLiveBudget(1_000_000, 1_000_000);
});

describe('the list the API serves', () => {
  it('is the catalogue, and gives the event loop a turn between matches', async () => {
    resetLiveCache();
    let turns = 0;
    let isDone = false;
    const count = (): void => {
      turns += 1;
      if (!isDone) setImmediate(count);
    };
    setImmediate(count);
    const list = await listCatalogue(NOW, SECRET, 'p-a');
    isDone = true;
    expect(list).toEqual(generateCatalogue(NOW, SECRET, 'p-a'));
    expect(turns).toBeGreaterThanOrEqual(list.filter((match) => match.isLive).length);
  });
});
