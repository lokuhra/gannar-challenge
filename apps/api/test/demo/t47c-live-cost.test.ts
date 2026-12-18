import { instanceOf, instanceStart, CATALOGUE_IDS } from 'contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  configureLiveBudget,
  generateMatch,
  liveSimulationsRun,
  liveStateKey,
  resetLiveCache,
} from '../../src/demo/match-generator';

// T47c #1: live pricing is keyed by the elapsed state, not by the player, so the CPU a viewer
// costs does not grow with the number of players (each miss is ~35 ms of synchronous work).
const SECRET = 'secret-for-the-t47c-tests-0123456789';
const PLAYERS = Array.from({ length: 40 }, (_, index) => `viewer-${String(index)}`);

const liveId = (at: Date): string => {
  const found = CATALOGUE_IDS.find((id) => generateMatch(id, at, SECRET).live !== undefined);
  if (found === undefined) throw new Error('no live match');
  return found;
};

/** Early in an instance, where most players have seen nothing yet and so share a state. */
function earlyMoment(id: string): Date {
  const start = instanceStart(id, instanceOf(id, new Date('2026-12-18T20:30:00.000Z')));
  return new Date(start.getTime() + 90_000);
}

describe('live pricing is shared by players in the same state', () => {
  beforeEach(() => {
    configureLiveBudget(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
    resetLiveCache();
  });

  it('N players run one simulation per distinct state, not one per player', () => {
    const id = liveId(new Date('2026-12-18T20:30:00.000Z'));
    // The id is live at any moment (liveness is seeded by the id), so the early moment works too.
    const at = earlyMoment(id);
    resetLiveCache(); // choosing the id priced other matches
    const states = new Set(PLAYERS.map((player) => liveStateKey(id, at, SECRET, player)));
    PLAYERS.forEach((player) => generateMatch(id, at, SECRET, player));
    expect(liveSimulationsRun()).toBe(states.size);
    expect(states.size).toBeLessThan(PLAYERS.length);
  });

  it('a second look at the same state costs nothing', () => {
    const id = liveId(new Date('2026-12-18T20:30:00.000Z'));
    const at = earlyMoment(id);
    generateMatch(id, at, SECRET, 'viewer-0');
    const before = liveSimulationsRun();
    for (const player of PLAYERS) generateMatch(id, at, SECRET, player);
    generateMatch(id, at, SECRET, 'viewer-0');
    expect(liveSimulationsRun() - before).toBeLessThanOrEqual(PLAYERS.length);
    const again = liveSimulationsRun();
    for (const player of PLAYERS) generateMatch(id, at, SECRET, player);
    expect(liveSimulationsRun()).toBe(again);
  });

  it('the same state gives the same prices for two players', () => {
    const id = liveId(new Date('2026-12-18T20:30:00.000Z'));
    const at = earlyMoment(id);
    const byKey = new Map<string, string>();
    for (const player of PLAYERS) {
      const key = liveStateKey(id, at, SECRET, player);
      const prices = JSON.stringify(generateMatch(id, at, SECRET, player).markets);
      expect(byKey.get(key) ?? prices).toBe(prices);
      byKey.set(key, prices);
    }
  });

  it('a flood of distinct players cannot make more than the budget of simulations', () => {
    const id = liveId(new Date('2026-12-18T20:30:00.000Z'));
    const late = new Date(
      instanceStart(id, instanceOf(id, new Date('2026-12-18T20:30:00.000Z'))).getTime() +
        70 * 60_000,
    );
    configureLiveBudget(40, 6);
    resetLiveCache();
    const flood = Array.from({ length: 300 }, (_, index) => `flood-${String(index)}`);
    const startedAt = performance.now();
    const shown = flood.map((player) => generateMatch(id, late, SECRET, player));
    // The allowance is the burst (40 here) plus what the clock refilled meanwhile (6 per second).
    const refilled = Math.ceil(((performance.now() - startedAt) / 1000) * 6);
    expect(liveSimulationsRun()).toBeLessThanOrEqual(40 + refilled + 1);
    // Every answer is still a valid live match with its clock and score; the rest has no markets.
    expect(shown.every((match) => match.live !== undefined)).toBe(true);
    expect(shown.some((match) => match.markets.length === 0)).toBe(true);
  }, 30_000);
});
