import { create } from 'zustand';
import { groupKeyOf, type OpenBet } from './settle-match';

interface OpenBetsState {
  bets: OpenBet[];
  add: (bet: OpenBet) => void;
  removeGroup: (groupKey: string) => void;
  clear: () => void;
}

/** Bets this browser session placed and has not settled yet (the API holds the truth). */
export const useOpenBetsStore = create<OpenBetsState>()((set) => ({
  bets: [],
  add: (bet) => {
    set((state) => ({ bets: [...state.bets, bet] }));
  },
  removeGroup: (groupKey) => {
    set((state) => ({ bets: state.bets.filter((bet) => groupKeyOf(bet) !== groupKey) }));
  },
  clear: () => {
    set({ bets: [] });
  },
}));
