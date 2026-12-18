import { create } from 'zustand';
import { MAX_PICKS } from './bff-schemas';

/** Same cap the BFF enforces on a bet (spec 004). */
export const MAX_SELECTIONS = MAX_PICKS;
export const DEFAULT_STAKE = '10.00';

export interface SlipSelection {
  eventId: string;
  market: string;
  selectionId: string;
  label: string;
  odds: string;
  isLive: boolean;
}

interface SlipState {
  selections: SlipSelection[];
  stake: string;
  /** Click on an odd: adds, replaces the pick of the same market, removes the same pick, or says it is full. */
  toggle: (selection: SlipSelection) => 'added' | 'removed' | 'full';
  remove: (eventId: string, market: string) => void;
  setStake: (stake: string) => void;
  clear: () => void;
}

const sameMarket = (a: SlipSelection, b: { eventId: string; market: string }): boolean =>
  a.eventId === b.eventId && a.market === b.market;

/** Bet slip: client-only state. Balances and matches live in TanStack Query. */
export const useSlipStore = create<SlipState>()((set, get) => ({
  selections: [],
  stake: DEFAULT_STAKE,
  toggle: (selection) => {
    const current = get().selections;
    const existing = current.find((item) => sameMarket(item, selection));
    if (existing?.selectionId === selection.selectionId) {
      set({ selections: current.filter((item) => item !== existing) });
      return 'removed';
    }
    if (existing) {
      set({ selections: current.map((item) => (item === existing ? selection : item)) });
      return 'added';
    }
    if (current.length >= MAX_SELECTIONS) return 'full';
    set({ selections: [...current, selection] });
    return 'added';
  },
  remove: (eventId, market) => {
    set({ selections: get().selections.filter((item) => !sameMarket(item, { eventId, market })) });
  },
  setStake: (stake) => {
    set({ stake });
  },
  clear: () => {
    set({ selections: [], stake: DEFAULT_STAKE });
  },
}));
