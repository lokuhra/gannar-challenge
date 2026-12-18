import { CATALOGUE_IDS, INSTANCE_MS, instanceOf, instanceStart } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { configureLiveBudget, generateMatch } from '../../src/demo/match-generator';

// T56a: `demo.http` N4 failed once late in the evening and passed at other times. Cause: the test
// bet on LM-06 / LM-07, matches that are live from their seed, and in the last minute of each
// 90-minute instance (minute 90) every market of a live match is decided, so the match offers none
// ("no market"). That minute comes once per instance, at a different time of day for each match
// (LM-06 at :29 and :59 UTC every 90 minutes shifted, LM-07 at :00/:30). These tests pin the rule
// at the exact boundary times with an explicit clock, for every catalogue match, so a test never
// depends on the wall clock again.
const PLAYER = 'clock-1';
const BASE = Date.parse('2026-12-18T00:00:00.000Z');

beforeAll(() => {
  configureLiveBudget(1_000_000, 1_000_000); // scanning the catalogue is not the budget test
});

describe(
  'when a catalogue match offers markets, at the boundary times',
  { timeout: 120_000 },
  () => {
    it('a pre-match is bettable at every minute of the day', () => {
      for (const id of CATALOGUE_IDS) {
        if (generateMatch(id, new Date(BASE), null, PLAYER).isLive) continue;
        for (let minute = 0; minute < 24 * 60; minute += 7) {
          const match = generateMatch(id, new Date(BASE + minute * 60_000), null, PLAYER);
          expect(match.markets.length, `${id} at +${String(minute)} min`).toBeGreaterThan(0);
        }
      }
    });

    it('a live match offers no market only in minute 90 of its instance, never at kickoff or after', () => {
      for (const id of CATALOGUE_IDS) {
        if (!generateMatch(id, new Date(BASE), null, PLAYER).isLive) continue;
        const instance = instanceOf(id, new Date(BASE + INSTANCE_MS));
        const kickoff = instanceStart(id, instance).getTime();
        const at = (offsetMs: number): ReturnType<typeof generateMatch> =>
          generateMatch(id, new Date(kickoff + offsetMs), null, PLAYER);
        // The first second, a minute in, and the first minute of the next instance: all on offer.
        for (const offset of [0, 1_000, 60_000, INSTANCE_MS - 61_000]) {
          expect(at(offset).live?.minute, `${id} +${String(offset)} ms`).toBeLessThan(90);
          expect(at(offset).markets.length, `${id} +${String(offset)} ms`).toBeGreaterThan(0);
        }
        expect(at(INSTANCE_MS).live?.minute, `${id} next kickoff`).toBe(1);
        expect(at(INSTANCE_MS).markets.length, `${id} next kickoff`).toBeGreaterThan(0);
        // Minute 90 is the only one that may offer nothing; the one before it still offers.
        const lastButOne = at(88 * 60_000 + 30_000);
        expect(lastButOne.live?.minute, id).toBe(89);
        expect(lastButOne.markets.length, `${id} minute 89`).toBeGreaterThan(0);
      }
    });

    it('the evening that failed: LM-06 and LM-07 are live matches, empty only in minute 90 of each instance', () => {
      for (const id of ['LM-06', 'LM-07']) {
        expect(generateMatch(id, new Date(BASE), null, PLAYER).isLive, id).toBe(true);
        // Every instance of the day (16 of them): minute 89 on offer, minute 90 empty, next kickoff on offer.
        const first = instanceOf(id, new Date(BASE));
        for (let instance = first; instance < first + 17; instance += 1) {
          const kickoff = instanceStart(id, instance).getTime();
          if (kickoff < BASE || kickoff + INSTANCE_MS > BASE + 24 * 3_600_000) continue;
          const minute89 = generateMatch(
            id,
            new Date(kickoff + 88 * 60_000 + 30_000),
            null,
            PLAYER,
          );
          const minute90 = generateMatch(
            id,
            new Date(kickoff + 89 * 60_000 + 30_000),
            null,
            PLAYER,
          );
          const next = generateMatch(id, new Date(kickoff + INSTANCE_MS), null, PLAYER);
          expect(minute89.markets.length, `${id} #${String(instance)} minute 89`).toBeGreaterThan(
            0,
          );
          expect(minute90.live?.minute).toBe(90);
          expect(minute90.markets, `${id} #${String(instance)} minute 90`).toEqual([]);
          expect(next.markets.length, `${id} #${String(instance)} next kickoff`).toBeGreaterThan(0);
        }
      }
      expect(generateMatch('LM-05', new Date(BASE), null, PLAYER).isLive).toBe(false); // always on offer
    });
  },
);
