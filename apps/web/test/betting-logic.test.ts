import { beforeEach, describe, expect, it, vi } from 'vitest';
import { potentialPayout, totalOdds, isValidStake } from '../features/betting/slip-math';
import { MAX_SELECTIONS, useSlipStore, type SlipSelection } from '../features/betting/slip-store';
import { placeBet } from '../features/betting/place-bet';
import { settleOpenBets, type OpenBet } from '../features/betting/settle-match';

function selection(
  market: string,
  selectionId: string,
  odds = '2.00',
  eventId = 'E-1',
): SlipSelection {
  return { eventId, market, selectionId, label: 'home', odds, isLive: false };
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

describe('slip store', () => {
  beforeEach(() => {
    useSlipStore.getState().clear();
  });

  it('adds up to three selections and refuses the fourth', () => {
    const { toggle } = useSlipStore.getState();
    expect(toggle(selection('match_winner', 'home'))).toBe('added');
    expect(toggle(selection('total_goals', 'over'))).toBe('added');
    expect(toggle(selection('both_teams_to_score', 'yes'))).toBe('added');
    expect(toggle(selection('double_chance', 'home_or_draw'))).toBe('full');
    expect(useSlipStore.getState().selections).toHaveLength(MAX_SELECTIONS);
  });

  it('replaces the pick of the same market and removes on a second click', () => {
    const { toggle } = useSlipStore.getState();
    toggle(selection('match_winner', 'home'));
    expect(toggle(selection('match_winner', 'away'))).toBe('added');
    expect(useSlipStore.getState().selections.map((s) => s.selectionId)).toEqual(['away']);
    expect(toggle(selection('match_winner', 'away'))).toBe('removed');
    expect(useSlipStore.getState().selections).toEqual([]);
  });
});

const balance = {
  playerId: 'P-1',
  currency: 'USD',
  total: '100.00',
  held: '0.00',
  available: '100.00',
};

function reserveResponse(decision: 'ACCEPTED' | 'REJECTED', reasonCodes: string[] = []): Response {
  return Response.json({
    reserveId: 'R-1',
    decisionId: '0b0f1e0a-1c3b-4d5e-8f70-123456789abc',
    decision,
    reasonCodes,
    riskLevel: 'LOW',
    ruleSetVersion: 1,
    balance,
    idempotentReplay: false,
    decidedAt: '2026-12-17T10:00:00.000Z',
  });
}

describe('placeBet', () => {
  const input = {
    playerId: 'P-1',
    currency: 'USD',
    stake: '20.00',
    selections: [
      selection('match_winner', 'home', '2.30'),
      selection('total_goals', 'over', '4.00'),
    ],
  };

  it('reserves with the computed payout, then debits the same reserve', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> });
      if (url.endsWith('/reserve')) return Promise.resolve(reserveResponse('ACCEPTED'));
      return Promise.resolve(
        Response.json({
          reserveId: 'R-1',
          operation: 'DEBIT',
          outcome: 'APPLIED',
          betState: 'DEBITED',
          balance: { ...balance, total: '80.00', available: '80.00' },
          idempotentReplay: false,
          processedAt: '2026-12-17T10:00:01.000Z',
        }),
      );
    });
    const result = await placeBet(input);
    expect(calls.map((c) => c.url)).toEqual(['/api/wallet/reserve', '/api/wallet/debit']);
    expect(calls[0]?.body).toMatchObject({
      stake: '20.00',
      potentialPayout: '184.00',
      currency: 'USD',
    });
    expect(calls[1]?.body).toMatchObject({ amount: '20.00', playerId: 'P-1' });
    expect(calls[0]?.body['reserveId']).toBe(calls[1]?.body['reserveId']);
    expect(result).toMatchObject({ kind: 'accepted', balance: { available: '80.00' } });
    vi.unstubAllGlobals();
  });

  it('does not debit a rejected bet and returns the reasons with the unchanged balance', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      urls.push(url);
      return Promise.resolve(reserveResponse('REJECTED', ['STAKE_ABOVE_MAX']));
    });
    const result = await placeBet(input);
    expect(urls).toEqual(['/api/wallet/reserve']);
    expect(result).toEqual({ kind: 'rejected', reasonCodes: ['STAKE_ABOVE_MAX'], balance });
    vi.unstubAllGlobals();
  });

  it('reports an API error code without debiting', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json({ code: 'OVERLOADED', message: 'busy', requestId: 'x' }, { status: 503 }),
      ),
    );
    expect(await placeBet(input)).toEqual({ kind: 'error', code: 'OVERLOADED' });
    vi.unstubAllGlobals();
  });
});

describe('settleOpenBets', () => {
  const bets: OpenBet[] = [
    {
      reserveId: 'R-W',
      playerId: 'P-1',
      matchId: 'E-1',
      stake: '10.00',
      potentialPayout: '23.00',
      selections: [{ market: 'match_winner', selectionId: 'home', label: 'home', odds: '2.30' }],
    },
    {
      reserveId: 'R-L',
      playerId: 'P-1',
      matchId: 'E-1',
      stake: '5.00',
      potentialPayout: '10.00',
      selections: [{ market: 'total_goals', selectionId: 'over', label: 'over', odds: '2.00' }],
    },
  ];

  it('asks for the results and settles each bet as WON with its payout or LOST with 0.00', async () => {
    const settles: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url === '/api/demo/matches/E-1/results') {
        return Promise.resolve(
          Response.json({
            matchId: 'E-1',
            outcomes: [
              { market: 'match_winner', selectionId: 'home', isWinning: true },
              { market: 'total_goals', selectionId: 'under', isWinning: true },
            ],
          }),
        );
      }
      settles.push(JSON.parse(init?.body as string) as Record<string, unknown>);
      return Promise.resolve(
        Response.json({
          reserveId: 'x',
          operation: 'SETTLE',
          outcome: 'APPLIED',
          betState: 'SETTLED',
          balance,
          idempotentReplay: false,
          processedAt: '2026-12-17T10:00:01.000Z',
        }),
      );
    });
    await settleOpenBets('E-1', bets);
    expect(settles).toEqual([
      { reserveId: 'R-W', playerId: 'P-1', result: 'WON', payout: '23.00' },
      { reserveId: 'R-L', playerId: 'P-1', result: 'LOST', payout: '0.00' },
    ]);
    vi.unstubAllGlobals();
  });
});
