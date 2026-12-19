import { describe, expect, it } from 'vitest';
import {
  betSlipOf,
  DecisionTally,
  findBettable,
  PairPicker,
  type ProbeMatch,
} from '../scripts/latency-probe.ts';

const match = (matchId: string, phase: string, suspended = false): ProbeMatch => ({
  matchId,
  phase,
  startsAt: '2026-12-19T20:00:00.000Z',
  markets: [
    {
      market: 'match_winner',
      isSuspended: suspended,
      selections: [
        { selectionId: 'home', odds: '2.10' },
        { selectionId: 'away', odds: '3.40' },
      ],
    },
  ],
});

describe('public latency probe: the bet it places (T75)', () => {
  it('takes the first PRE match of the catalogue with an open market', () => {
    const list = [match('LM-01', '1H'), match('LM-02', 'PRE', true), match('LM-03', 'PRE')];
    expect(findBettable(list)?.matchId).toBe('LM-03');
  });

  it('finds nothing when every match is live, finished or locked', () => {
    expect(findBettable([match('LM-01', 'FT'), match('LM-02', 'PRE', true)])).toBeUndefined();
    expect(findBettable([])).toBeUndefined();
  });

  it('skips a market without selections', () => {
    const empty: ProbeMatch = {
      matchId: 'LM-04',
      phase: 'PRE',
      startsAt: '2026-12-19T20:00:00.000Z',
      markets: [{ market: 'x', isSuspended: false, selections: [] }],
    };
    expect(findBettable([empty, match('LM-05', 'PRE')])?.matchId).toBe('LM-05');
  });

  it('builds the slip the BFF accepts: a fresh key, stake 1.00 and the price as the match offers it', () => {
    const slip = betSlipOf(match('LM-03', 'PRE'), 'a1b2c3d4-e5f6-4789-a012-3456789abcde');
    expect(slip).toEqual({
      key: 'a1b2c3d4-e5f6-4789-a012-3456789abcde',
      matchId: 'LM-03',
      stake: '1.00',
      picks: [
        {
          market: 'match_winner',
          selectionId: 'home',
          odds: '2.10',
          startsAt: '2026-12-19T20:00:00.000Z',
        },
      ],
    });
    expect(slip.key).toMatch(/^[A-Za-z0-9-]{16,64}$/);
  });
});

describe('public latency probe: pairs of (player, match) that are still open (T83)', () => {
  const players = ['player1', 'player2', 'player3'];

  it('rotates the players over the matches so consecutive bets do not repeat a pair', () => {
    const pairs = new PairPicker(players);
    const seen = new Set<string>();
    for (let i = 0; i < 6; i += 1) {
      const pair = pairs.next(['LM-01', 'LM-02']);
      expect(pair).toBeDefined();
      seen.add(`${String(pair?.player)}/${String(pair?.matchId)}`);
    }
    expect(seen.size).toBe(6);
  });

  it('never offers a burnt pair again, but the same match stays open for the other players', () => {
    const pairs = new PairPicker(players);
    pairs.burn('player1', 'LM-01');
    for (let i = 0; i < 10; i += 1) {
      const pair = pairs.next(['LM-01']);
      expect(pair?.player).not.toBe('player1');
    }
  });

  it('answers undefined when every pair is burnt', () => {
    const pairs = new PairPicker(['player1']);
    pairs.burn('player1', 'LM-01');
    expect(pairs.next(['LM-01'])).toBeUndefined();
    expect(pairs.burntCount).toBe(1);
  });
});

describe('public latency probe: decisions tally (T83)', () => {
  it('counts accepted and rejected by reason, and says how many were accepted', () => {
    const tally = new DecisionTally();
    tally.add('ACCEPTED', []);
    tally.add('REJECTED', ['EVENT_CLOSED']);
    tally.add('REJECTED', ['EVENT_CLOSED']);
    tally.add('REJECTED', ['LIMIT', 'X']);
    expect(tally.accepted).toBe(1);
    expect(tally.lines()).toEqual([
      'bets: 4 placed, 1 accepted, 3 rejected',
      'rejected by reason: {"EVENT_CLOSED":2,"LIMIT,X":1}',
    ]);
  });
});
