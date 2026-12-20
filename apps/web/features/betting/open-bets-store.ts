import { create } from 'zustand';
import type { OpenBet } from './settle-match';

interface OpenBetsState {
  bets: OpenBet[];
  add: (bet: OpenBet) => void;
  remove: (reserveIds: readonly string[]) => void;
  clear: () => void;
}

/** Bets this browser session placed and has not settled yet (the API holds the truth). */
export const useOpenBetsStore = create<OpenBetsState>()((set) => ({
  bets: [],
  add: (bet) => {
    set((state) => ({ bets: [...state.bets, bet] }));
  },
  remove: (reserveIds) => {
    const sent = new Set(reserveIds);
    set((state) => ({ bets: state.bets.filter((bet) => !sent.has(bet.reserveId)) }));
  },
  clear: () => {
    set({ bets: [] });
  },
}));
