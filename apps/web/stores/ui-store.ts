import { create } from 'zustand';

/** Client-only UI state. Server data (balances, matches) lives in TanStack Query, never here. */
interface UiState {
  selectedPlayerId: string | null;
  selectPlayer: (playerId: string) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  selectedPlayerId: null,
  selectPlayer: (playerId) => {
    set({ selectedPlayerId: playerId });
  },
}));
