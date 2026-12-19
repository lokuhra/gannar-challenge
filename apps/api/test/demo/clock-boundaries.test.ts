import {
  CATALOGUE_IDS,
  HALF_REAL_MS,
  HALF_TIME_REAL_MS,
  MARKET_DEFS,
  instanceStart,
  realTimeOfMatchSecond,
} from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { configureLiveBudget, generateMatch } from '../../src/demo/match-generator';

// T56a, restored for the fixture schedule (T67 review L1): which markets a catalogue match offers,
// for every catalogue id, with an explicit clock so no test depends on the time of day.
const PLAYER = 'clock-1';
const INSTANCE = 100;
/** Match minutes sampled in play (one price simulation each, per match). */
const MINUTES = [1, 20, 45, 46, 70, 89];

beforeAll(() => {
  configureLiveBudget(1_000_000, 1_000_000); // scanning the catalogue is not the budget test
});

describe('the markets of every catalogue match', { timeout: 300_000 }, () => {
  it('are all on offer before kickoff, through the whole pre-match window', () => {
    for (const id of CATALOGUE_IDS) {
      const kickoff = instanceStart(id, INSTANCE).getTime();
      for (const before of [36 * 3_600_000, 12 * 3_600_000, 3_600_000, 1]) {
        const match = generateMatch(id, new Date(kickoff - before), null, PLAYER);
        expect(match.phase, id).toBe('PRE');
        expect(match.markets, `${id} ${String(before)} ms before`).toHaveLength(MARKET_DEFS.length);
        expect(match.markets.every((m) => !m.isSuspended && m.selections.length > 0)).toBe(true);
      }
    }
  });

  it('are never empty in play: only decided ones leave, and a lock suspends without removing', () => {
    for (const id of CATALOGUE_IDS) {
      const kickoff = instanceStart(id, INSTANCE).getTime();
      const moments = [
        ...MINUTES.map((minute) => realTimeOfMatchSecond(kickoff, (minute - 1) * 60) + 9_000),
        kickoff + HALF_REAL_MS + HALF_TIME_REAL_MS / 2,
      ];
      for (const moment of moments) {
        const match = generateMatch(id, new Date(moment), null, PLAYER);
        const where = `${id} +${String(moment - kickoff)} ms`;
        expect(match.isLive, where).toBe(true);
        expect(match.markets.length, where).toBeGreaterThan(0);
        expect(
          match.markets.every((m) => m.selections.length > 0),
          where,
        ).toBe(true);
        const isLocked = match.live?.suspension !== undefined;
        expect(
          match.markets.every((m) => m.isSuspended === isLocked),
          where,
        ).toBe(true);
      }
    }
  });
});
