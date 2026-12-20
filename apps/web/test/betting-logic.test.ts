import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  potentialPayout,
  totalOdds,
  isValidStake,
  normalizeStake,
} from '../features/betting/slip-math';
import { MAX_SELECTIONS, useSlipStore, type SlipSelection } from '../features/betting/slip-store';
import { placeBet } from '../features/betting/place-bet';
import { settleOpenBets, type OpenBet } from '../features/betting/settle-match';

function selection(
  market: string,
  selectionId: string,
  odds = '2.00',
  eventId = 'E-1',
): SlipSelection {
  const startsAt = '2026-12-18T20:00:00.000Z';
  return { eventId, market, selectionId, label: 'home', odds, isLive: false, startsAt };
}

describe('slip math (contract helpers, no float)', () => {
  it('multiplies the odds and rounds the payout once, half up', () => {
    expect(totalOdds(['2.30', '4.00'])).toBe('9.20');
    expect(potentialPayout('20.00', ['2.30', '4.00'])).toBe('184.00');
    expect(potentialPayout('0.10', ['1.05'])).toBe('0.11');
    expect(potentialPayout('0.01', ['1.50'])).toBe('0.02');
  });

  it('returns null for an empty slip or an invalid stake', () => {
    expect(potentialPayout('20.00', [])).toBeNull();
    expect(potentialPayout('abc', ['2.00'])).toBeNull();
    expect(potentialPayout('0.00', ['2.00'])).toBeNull();
  });

  it('validates the stake as a positive money string', () => {
    expect(isValidStake('10.00')).toBe(true);
    expect(isValidStake('0.00')).toBe(false);
    expect(isValidStake('10')).toBe(false);
    expect(isValidStake('-1.00')).toBe(false);
  });
});

describe('normalizeStake: what a player types becomes a Money string (T71)', () => {
  it.each([
    ['10', '10.00'],
    ['10.5', '10.50'],
    ['10,5', '10.50'],
    ['10,25', '10.25'],
    ['  7 ', '7.00'],
    ['10.00', '10.00'],
  ])('%j -> %j', (typed, money) => {
    expect(normalizeStake(typed)).toBe(money);
    expect(isValidStake(normalizeStake(typed))).toBe(true);
  });
  it.each(['', 'abc', '1.234', '1,2,3', '-5', '1e3', '.5'])('leaves %j invalid', (typed) => {
    expect(isValidStake(normalizeStake(typed))).toBe(false);
  });
});

describe('slip store', () => {
  beforeEach(() => {
    useSlipStore.getState().clear();
  });

  it('adds up to three matches and refuses the fourth', () => {
    const { toggle } = useSlipStore.getState();
    const of = (eventId: string): SlipSelection =>
      selection('match_winner', 'home', '2.00', eventId);
    expect(toggle(of('E-1'))).toBe('added');
    expect(toggle(of('E-2'))).toBe('added');
    expect(toggle(of('E-3'))).toBe('added');
    expect(toggle(of('E-4'))).toBe('full');
    expect(useSlipStore.getState().selections).toHaveLength(MAX_SELECTIONS);
  });

  it('replaces the pick of the same match and removes on a second click', () => {
    const { toggle } = useSlipStore.getState();
    toggle(selection('match_winner', 'home'));
    expect(toggle(selection('match_winner', 'away'))).toBe('added');
    expect(useSlipStore.getState().selections.map((s) => s.selectionId)).toEqual(['away']);
    expect(toggle(selection('match_winner', 'away'))).toBe('removed');
    expect(useSlipStore.getState().selections).toEqual([]);
  });

  it('keeps the pick of one match when another match is added (D949)', () => {
    const { toggle } = useSlipStore.getState();
    toggle(selection('match_winner', 'home'));
    expect(toggle({ ...selection('match_winner', 'away'), eventId: 'E-2' })).toBe('added');
    expect(useSlipStore.getState().selections.map((s) => `${s.eventId}:${s.selectionId}`)).toEqual([
      'E-1:home',
      'E-2:away',
    ]);
  });
});

describe('slip store: one id, another fixture', () => {
  it('replaces the pick on another fixture of the same id, instead of removing it (T124)', () => {
    useSlipStore.getState().clear();
    const { toggle } = useSlipStore.getState();
    toggle(selection('match_winner', 'home'));
    const later = { ...selection('match_winner', 'home'), startsAt: '2026-12-19T08:00:00.000Z' };
    expect(toggle(later)).toBe('added');
    expect(useSlipStore.getState().selections).toEqual([later]);
  });
});

const balance = {
  playerId: 'web-abc',
  currency: 'USD',
  total: '100.00',
  held: '0.00',
  available: '100.00',
};

const comboInput = {
  key: 'attempt-0000000000000001',
  matchId: 'E-1',
  stake: '20.00',
  selections: [
    selection('match_winner', 'home', '2.30'),
    selection('total_goals', 'over', '4.00', 'E-2'),
  ],
};

describe('placeBet (through the player BFF, D913)', () => {
  it('sends the match, the stake and the picks with the price shown: no player or payout', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> });
      return Promise.resolve(
        Response.json({
          decision: 'ACCEPTED',
          reserveId: 'W-1',
          potentialPayout: '184.00',
          balance: { ...balance, total: '80.00', available: '80.00' },
          ticket: 'signed.ticket',
        }),
      );
    });
    const result = await placeBet(comboInput);
    expect(calls).toEqual([
      {
        url: '/api/wallet/bet',
        body: {
          key: 'attempt-0000000000000001',
          matchId: 'E-1',
          stake: '20.00',
          picks: [
            {
              market: 'match_winner',
              selectionId: 'home',
              odds: '2.30',
              startsAt: '2026-12-18T20:00:00.000Z',
              eventId: 'E-1',
            },
            {
              market: 'total_goals',
              selectionId: 'over',
              odds: '4.00',
              startsAt: '2026-12-18T20:00:00.000Z',
              eventId: 'E-2',
            },
          ],
        },
      },
    ]);
    expect(result).toEqual({
      kind: 'accepted',
      reserveId: 'W-1',
      potentialPayout: '184.00',
      balance: { ...balance, total: '80.00', available: '80.00' },
      ticket: 'signed.ticket',
    });
    vi.unstubAllGlobals();
  });
});

describe('placeBet: rejections and errors', () => {
  const input = {
    key: 'attempt-0000000000000001',
    matchId: 'E-1',
    stake: '20.00',
    selections: [selection('match_winner', 'home', '2.30')],
  };

  it('returns the reasons of a rejected bet with the unchanged balance', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json({ decision: 'REJECTED', reasonCodes: ['STAKE_ABOVE_MAX'], balance }),
      ),
    );
    const result = await placeBet(input);
    expect(result).toEqual({ kind: 'rejected', reasonCodes: ['STAKE_ABOVE_MAX'], balance });
    vi.unstubAllGlobals();
  });

  it('reports an API error code', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json({ code: 'OVERLOADED', message: 'busy', requestId: 'x' }, { status: 503 }),
      ),
    );
    expect(await placeBet(input)).toEqual({ kind: 'error', code: 'OVERLOADED' });
    vi.unstubAllGlobals();
  });

  it('refuses an invalid stake or an empty slip before calling the BFF', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    expect(await placeBet({ ...input, stake: '0.00' })).toEqual({
      kind: 'error',
      code: 'VALIDATION_FAILED',
    });
    expect(await placeBet({ ...input, selections: [] })).toMatchObject({ kind: 'error' });
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('settleOpenBets', () => {
  const bet = (reserveId: string, matchId: string): OpenBet => ({
    reserveId,
    matchId,
    stake: '10.00',
    potentialPayout: '23.00',
    ticket: `ticket-${reserveId}`,
    selections: [{ market: 'match_winner', selectionId: 'home', label: 'home', odds: '2.30' }],
  });
  const answer = {
    results: { matchId: 'E-1', outcomes: [] },
    settled: [],
    balance,
  };

  it("hands back only the match's tickets; the server decides result and payout", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      expect(url).toBe('/api/wallet/settle');
      bodies.push(JSON.parse(init?.body as string));
      return Promise.resolve(Response.json(answer));
    });
    const settled = await settleOpenBets('E-1', [
      bet('R-1', 'E-1'),
      bet('R-2', 'E-2'),
      bet('R-3', 'E-1'),
    ]);
    expect(bodies).toEqual([{ matchId: 'E-1', tickets: ['ticket-R-1', 'ticket-R-3'] }]);
    expect(settled).toEqual({ results: answer.results, balance, reserveIds: ['R-1', 'R-3'] });
    vi.unstubAllGlobals();
  });

  it('splits a long list into calls the BFF accepts, and does nothing without bets', async () => {
    const sizes: number[] = [];
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      sizes.push((JSON.parse(init?.body as string) as { tickets: string[] }).tickets.length);
      return Promise.resolve(Response.json(answer));
    });
    const many = Array.from({ length: 51 }, (_, index) => bet(`R-${String(index)}`, 'E-1'));
    await settleOpenBets('E-1', many);
    expect(sizes).toEqual([50, 1]);
    expect(await settleOpenBets('E-9', many)).toBeNull();
    expect(sizes).toEqual([50, 1]);
    vi.unstubAllGlobals();
  });
});
