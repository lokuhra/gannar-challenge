import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bettingApi } from '../features/betting/betting-api';
import { useOpenBetsStore } from '../features/betting/open-bets-store';
import { groupKeyOf, type OpenBet } from '../features/betting/settle-match';
import { useFinishMatch } from '../features/betting/use-betting';

// T142: "Finish" removes from the browser only the bets whose tickets it sent.

const openBet = (reserveId: string, matchIds: readonly string[]): OpenBet => ({
  reserveId,
  matchId: matchIds[0] ?? '',
  stake: '10.00',
  potentialPayout: '20.00',
  ticket: `ticket-${reserveId}`,
  selections: matchIds.map((eventId) => ({
    ...(matchIds.length > 1 ? { eventId } : {}),
    market: 'match_winner',
    selectionId: 'home',
    label: 'home',
    odds: '2.00',
  })),
});

const answer: Awaited<ReturnType<typeof bettingApi.settleMatch>> = {
  results: { matchId: 'LM-01', outcomes: [] },
  settled: [],
  balance: {
    playerId: 'player1',
    currency: 'USD',
    total: '1000.00',
    held: '0.00',
    available: '1000.00',
  },
};

function wrapper({ children }: { children: ReactNode }): ReactNode {
  return createElement(QueryClientProvider, { client: new QueryClient() }, children);
}

beforeEach(() => {
  useOpenBetsStore.getState().clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('finishing a match while another bet is accepted', () => {
  it.each([
    ['singles', ['LM-01']],
    ['accumulators', ['LM-01', 'LM-02']],
  ])('keeps the late bet of the same group open: %s', async (_name, matchIds) => {
    const { add } = useOpenBetsStore.getState();
    const sent = openBet('W-sent', matchIds);
    const late = openBet('W-late', matchIds);
    add(sent);
    const settle = vi.spyOn(bettingApi, 'settleMatch').mockImplementation(() => {
      // Accepted while the settle request is in flight.
      add(late);
      return Promise.resolve(answer);
    });
    const onDone = vi.fn();
    const { result } = renderHook(() => useFinishMatch(groupKeyOf(sent), onDone), { wrapper });

    act(() => {
      result.current.mutate();
    });
    await waitFor(() => {
      expect(onDone).toHaveBeenCalled();
    });

    expect(settle).toHaveBeenCalledWith({ matchId: 'LM-01', tickets: ['ticket-W-sent'] });
    expect(useOpenBetsStore.getState().bets).toEqual([late]);
  });
});
