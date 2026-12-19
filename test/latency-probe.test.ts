import { describe, expect, it } from 'vitest';
import { betSlipOf, findBettable, type ProbeMatch } from '../scripts/latency-probe.ts';

const match = (matchId: string, phase: string, suspended = false): ProbeMatch => ({
  matchId,
  phase,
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
      picks: [{ market: 'match_winner', selectionId: 'home', odds: '2.10' }],
    });
    expect(slip.key).toMatch(/^[A-Za-z0-9-]{16,64}$/);
  });
});
