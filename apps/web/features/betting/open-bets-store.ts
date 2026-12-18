import { create } from 'zustand';
import type { OpenBet } from './settle-match';

interface OpenBetsState {
  bets: OpenBet[];
  add: (bet: OpenBet) => void;
  removeMatch: (matchId: string) => void;
  clear: () => void;
}

/** Bets this browser session placed and has not settled yet (the API holds the truth). */
export const useOpenBetsStore = create<OpenBetsState>()((set) => ({
  bets: [],
  add: (bet) => {
    set((state) => ({ bets: [...state.bets, bet] }));
  },
  removeMatch: (matchId) => {
    set((state) => ({ bets: state.bets.filter((bet) => bet.matchId !== matchId) }));
  },
  clear: () => {
    set({ bets: [] });
  },
}));
