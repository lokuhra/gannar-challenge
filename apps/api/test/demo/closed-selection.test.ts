import { CATALOGUE_IDS, instanceOf, instanceStart, parseOdds } from 'contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { configureLiveBudget, generateMatch, resetLiveCache } from '../../src/demo/match-generator';

// T164 (D182): a live selection priced under the live floor is flagged `closed`, so the front can
// say so; the backend refuses it anyway (ODDS_OUT_OF_RANGE, test/risk/closed-market.test.ts).
const SECRET = 'secret-for-the-t164-tests-0123456789';
const FLOOR = parseOdds('1.05');

interface Tally {
  live: number;
  closed: number;
  wrong: string[];
  preMatchClosed: number;
}

type Market = ReturnType<typeof generateMatch>['markets'][number];

function tally(id: string, market: Market, result: Tally): void {
  for (const item of market.selections) {
    const isClosed = item.closed === true;
    if (!market.isLive) {
      result.preMatchClosed += isClosed ? 1 : 0;
      continue;
    }
    result.live += 1;
    result.closed += isClosed ? 1 : 0;
    if (isClosed !== parseOdds(item.odds) < FLOOR) result.wrong.push(`${id} ${item.selectionId}`);
  }
}

function sweep(): Tally {
  const result: Tally = { live: 0, closed: 0, wrong: [], preMatchClosed: 0 };
  const day = new Date('2026-12-18T20:30:00.000Z');
  for (const id of CATALOGUE_IDS) {
    const start = instanceStart(id, instanceOf(id, day));
    for (let minute = 4; minute < 90; minute += 12) {
      const at = new Date(start.getTime() + minute * 60_000 + 20_000);
      generateMatch(id, at, SECRET, 'viewer-1').markets.forEach((m) => {
        tally(id, m, result);
      });
    }
  }
  return result;
}

describe('closed selection flag', () => {
  beforeEach(() => {
    configureLiveBudget(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
    resetLiveCache();
  });

  it('is true exactly for live selections under the live floor, and never pre-match', () => {
    const { live, closed, wrong, preMatchClosed } = sweep();
    expect(live).toBeGreaterThan(0);
    expect(closed).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
    expect(preMatchClosed).toBe(0);
  }, 120_000);
});
