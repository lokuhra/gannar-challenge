import {
  CATALOGUE_IDS,
  FULL_TIME_WINDOW_MS,
  HALF_REAL_MS,
  HALF_TIME_REAL_MS,
  MATCH_REAL_MS,
  clockAt,
  instanceOf,
  instanceStart,
  realTimeOfMatchSecond,
  type DemoMatch,
} from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { DemoPriceGuard } from '../../src/demo/demo-price-guard';
import {
  configureLiveBudget,
  drawFacts,
  generateCatalogue,
  generateMatch,
} from '../../src/demo/match-generator';
import { selection } from '../wallet/reserve-helpers';

// T67: the life of a match on the accelerated clock, always with an explicit moment (T56a: a test
// that reads the wall clock fails at some hour of the day).
const SECRET = 'lifecycle-secret-0123456789abcdef0123';
const ID = 'LM-10';
const INSTANCE = 100;
const K = instanceStart(ID, INSTANCE).getTime();
const at = (offsetMs: number): Date => new Date(K + offsetMs);
const view = (offsetMs: number, player = 'p-a'): DemoMatch =>
  generateMatch(ID, at(offsetMs), SECRET, player);

beforeAll(() => {
  configureLiveBudget(1_000_000, 1_000_000);
});

describe('the lifecycle of a match', () => {
  it('is PRE before kickoff, with its prices and no clock', () => {
    const match = view(-1_000);
    expect(match.phase).toBe('PRE');
    expect(match.isLive).toBe(false);
    expect(match.live).toBeUndefined();
    expect(match.markets.length).toBeGreaterThan(0);
    expect(match.startsAt).toBe(new Date(K).toISOString());
    expect(match.asOf).toBe(at(-1_000).toISOString());
  });

  it('is 1H with a clock that has seconds, then HT frozen, then 2H, then FT', () => {
    const first = view(5_000);
    expect(first).toMatchObject({ phase: '1H', isLive: true });
    expect(first.live).toMatchObject({ minute: 1, elapsedSeconds: 16, running: true });
    expect(view(59_000).live?.elapsedSeconds).toBe(196);
    const seconds = new Set(
      Array.from(
        { length: 30 },
        (_, index) => (view(index * 13_000).live?.elapsedSeconds ?? 0) % 60,
      ),
    );
    expect(seconds.size).toBeGreaterThan(10); // not always :00

    const halfTime = view(HALF_REAL_MS + 1_000);
    expect(halfTime).toMatchObject({ phase: 'HT', isLive: true });
    expect(halfTime.live).toMatchObject({ minute: 45, elapsedSeconds: 2700, running: false });
    expect(view(HALF_REAL_MS + HALF_TIME_REAL_MS - 1_000).live?.events).toEqual(
      halfTime.live?.events,
    );

    const second = view(HALF_REAL_MS + HALF_TIME_REAL_MS + 1_000);
    expect(second).toMatchObject({ phase: '2H', isLive: true });
    expect(second.live).toMatchObject({ minute: 46, running: true });

    const fullTime = view(MATCH_REAL_MS + 1_000);
    expect(fullTime).toMatchObject({ phase: 'FT', isLive: false });
    expect(fullTime.live).toMatchObject({ minute: 90, elapsedSeconds: 5400, running: false });
  });

  it('shows the final score of the player at full time: exactly the goals of that timeline', () => {
    const facts = drawFacts(ID, SECRET, INSTANCE, 'p-a');
    const final = view(MATCH_REAL_MS + 5_000);
    expect(final.live?.homeScore).toBe(facts.goals.filter((g) => g.team === 'home').length);
    expect(final.live?.awayScore).toBe(facts.goals.filter((g) => g.team === 'away').length);
  });
});

describe('a finished match', () => {
  it('never offers a market, or lists the match, once it is finished; a bet on it is refused', () => {
    const guard = (ms: number): DemoPriceGuard => new DemoPriceGuard(() => at(ms), SECRET);
    for (const offset of [
      MATCH_REAL_MS + 1_000,
      MATCH_REAL_MS + FULL_TIME_WINDOW_MS + 1_000,
      12 * 3_600_000,
    ]) {
      const match = view(offset);
      expect(match.isLive, String(offset)).toBe(false);
      expect(match.markets, String(offset)).toEqual([]);
      const leg = selection(ID, '2.00', {
        market: 'match_winner',
        selectionId: 'match_winner.home',
      });
      expect(guard(offset).verdict([leg], 'p-a').suspended, String(offset)).toBe(1);
    }
    const listed = (ms: number): string[] =>
      generateCatalogue(at(ms), SECRET).map((m) => m.matchId);
    expect(listed(MATCH_REAL_MS + 1_000)).toContain(ID); // full time, inside its two minutes
    expect(listed(MATCH_REAL_MS + FULL_TIME_WINDOW_MS - 1_000)).toContain(ID);
    expect(listed(MATCH_REAL_MS + FULL_TIME_WINDOW_MS)).not.toContain(ID);
    expect(listed(6 * 3_600_000)).not.toContain(ID);
  });

  it('the list holds only what is in play, just ended, or kicks off in 12 hours; never a finished match', () => {
    const base = Date.UTC(2026, 11, 18, 0, 0, 0);
    for (let step = 0; step < 24; step += 1) {
      const now = new Date(base + step * 61 * 60_000 + 17_000);
      const list = generateCatalogue(now, SECRET);
      expect(
        list.some((m) => m.isLive),
        now.toISOString(),
      ).toBe(true);
      for (const match of list) {
        const sinceKickoff = now.getTime() - Date.parse(match.startsAt);
        if (match.phase === 'PRE') {
          expect(-sinceKickoff).toBeLessThanOrEqual(12 * 3_600_000);
        } else {
          expect(sinceKickoff).toBeLessThan(MATCH_REAL_MS + FULL_TIME_WINDOW_MS);
          expect(match.isLive || match.phase === 'FT').toBe(true);
        }
        if (match.phase === 'FT') expect(match.markets).toEqual([]);
      }
    }
  });
});

describe('how many matches the list has in play at once', () => {
  // A match lasts 32 min on the list (30 + 2 of full time) and a slot kicks off every 30: the Live
  // tab holds one match, and two for the 2 minutes of a full-time overlap. Web tests must not need
  // a second live card (docs/e2e-live-list-findings.md).
  it('is one, or two during a full-time overlap, at any minute of the 3-day cycle', () => {
    const base = Date.UTC(2026, 11, 18, 0, 0, 0);
    const counts = new Set<number>();
    for (let minute = 0; minute < 3 * 24 * 60; minute += 1) {
      const now = new Date(base + minute * 60_000 + 30_000);
      const inPlay = CATALOGUE_IDS.filter((id) => {
        const kickoff = instanceStart(id, instanceOf(id, now)).getTime();
        const clock = clockAt(kickoff, now.getTime());
        return clock.phase !== 'PRE' && !clock.isFinished;
      });
      counts.add(inPlay.length);
    }
    expect([...counts].sort()).toEqual([1, 2]);
  });
});

describe('the events of a match', () => {
  it('are the goals, corners and cards of the viewing player so far, in order, never a future one', () => {
    const facts = drawFacts(ID, SECRET, INSTANCE, 'p-a');
    for (const offset of [60_000, 300_000, 600_000, HALF_REAL_MS + HALF_TIME_REAL_MS + 400_000]) {
      const match = view(offset);
      const minute = match.live?.minute ?? 0;
      const events = match.live?.events ?? [];
      for (const event of events) expect(event.minute).toBeLessThanOrEqual(minute);
      const minutes = events.map((event) => event.minute);
      expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
      const goals = events.filter((event) => event.type === 'GOAL').length;
      expect(goals).toBe(facts.goals.filter((goal) => goal.minute <= minute).length);
    }
    const all = view(MATCH_REAL_MS + 1_000).live?.events ?? [];
    expect(all.filter((e) => e.type === 'CORNER')).toHaveLength(facts.corners.length);
    expect(all.filter((e) => e.type === 'YELLOW_CARD' || e.type === 'RED_CARD')).toHaveLength(
      facts.cards.length,
    );
  });

  it('differ between players, and are stable for one', () => {
    const feeds = new Set(
      ['p-a', 'p-b', 'p-c', 'p-d', 'p-e'].map((p) =>
        JSON.stringify(view(MATCH_REAL_MS + 1_000, p).live?.events),
      ),
    );
    expect(feeds.size).toBeGreaterThan(1);
    expect(view(MATCH_REAL_MS + 1_000)).toEqual(view(MATCH_REAL_MS + 1_000));
  });
});

/** A player and a goal minute (before minute 80) at which that player's timeline scores. */
function goalOf(match: string, player: string, instance: number): number | undefined {
  return drawFacts(match, SECRET, instance, player).goals.find((g) => g.minute > 2 && g.minute < 80)
    ?.minute;
}

describe('suspension after a goal', () => {
  const player = 'p-a';
  const minute = goalOf(ID, player, INSTANCE) ?? goalOf(ID, 'p-b', INSTANCE) ?? 10;
  const who = goalOf(ID, player, INSTANCE) === undefined ? 'p-b' : player;
  const happened = realTimeOfMatchSecond(K, (minute - 1) * 60) - K;
  const view2 = (offset: number): DemoMatch => view(happened + offset, who);

  it('locks the markets for 8 seconds at their last price, then reprices them', () => {
    const before = view2(-1_000);
    const locked = view2(1_000);
    const after = view2(9_000);
    expect(locked.live?.suspension).toMatchObject({ reason: 'GOAL' });
    expect(Date.parse(locked.live?.suspension?.until ?? '') - (K + happened)).toBe(8_000);
    expect(locked.markets.length).toBeGreaterThan(0);
    expect(locked.markets.every((m) => m.isSuspended)).toBe(true);
    // The scoreboard moved at once; the prices did not.
    expect((locked.live?.homeScore ?? 0) + (locked.live?.awayScore ?? 0)).toBe(
      (before.live?.homeScore ?? 0) + (before.live?.awayScore ?? 0) + 1,
    );
    expect(locked.markets.map((m) => m.selections)).toEqual(
      before.markets.map((m) => m.selections),
    );
    expect(after.live?.suspension).toBeUndefined();
    expect(after.markets.every((m) => !m.isSuspended)).toBe(true);
    expect(JSON.stringify(after.markets)).not.toBe(
      JSON.stringify(locked.markets.map((m) => ({ ...m, isSuspended: false }))),
    );
  });

  it('refuses a bet on a locked market with MARKET_SUSPENDED and accepts it after the lock', () => {
    const locked = view2(1_000);
    const market = locked.markets[0];
    const chosen = market?.selections[0];
    const leg = selection(ID, chosen?.odds ?? '', {
      market: market?.market ?? '',
      isLive: true,
      selectionId: chosen?.selectionId ?? '',
    });
    expect(
      new DemoPriceGuard(() => at(happened + 1_000), SECRET).verdict([leg], who),
    ).toMatchObject({ suspended: 1 });
    const open = view2(9_000).markets.find((m) => m.market === market?.market)?.selections[0];
    const fresh = selection(ID, open?.odds ?? '', {
      market: market?.market ?? '',
      isLive: true,
      selectionId: open?.selectionId ?? '',
    });
    expect(
      new DemoPriceGuard(() => at(happened + 9_000), SECRET).verdict([fresh], who),
    ).toMatchObject({
      suspended: 0,
      changed: 0,
    });
  });
});

describe('suspension after a red card, and when it does not apply', () => {
  it('locks after a red card too', () => {
    const players = Array.from({ length: 80 }, (_, index) => `rc-${String(index)}`);
    const found = CATALOGUE_IDS.slice(0, 6).flatMap((id) =>
      players.flatMap((p) => {
        const end = generateMatch(
          id,
          new Date(instanceStart(id, 100).getTime() + MATCH_REAL_MS + 1_000),
          SECRET,
          p,
        );
        const red = end.live?.events.find(
          (e) => e.type === 'RED_CARD' && e.minute > 2 && e.minute < 80,
        );
        return red === undefined ? [] : [{ id, p, minute: red.minute }];
      }),
    );
    const hit = found[0];
    expect(hit).toBeDefined();
    if (hit === undefined) return;
    const kickoff = instanceStart(hit.id, 100).getTime();
    const moment = realTimeOfMatchSecond(kickoff, (hit.minute - 1) * 60) + 1_000;
    const match = generateMatch(hit.id, new Date(moment), SECRET, hit.p);
    expect(match.live?.suspension).toBeDefined();
    expect(match.markets.every((m) => m.isSuspended)).toBe(true);
  });

  it('does not lock at half-time or at full time', () => {
    expect(view(HALF_REAL_MS + 1_000, 'p-a').live?.suspension).toBeUndefined();
    expect(view(MATCH_REAL_MS + 1_000, 'p-a').live?.suspension).toBeUndefined();
  });
});
