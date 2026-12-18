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
  /** Display only ("Home vs Away"); the BFF never receives it. */
  eventName?: string;
}

interface SlipState {
  selections: SlipSelection[];
  stake: string;
  /** True after a click was refused because the slip holds the maximum; any later change clears it. */
  full: boolean;
  /** Click on an odd: adds, replaces the pick of the same market, removes the same pick, or says it is full. */
  toggle: (selection: SlipSelection) => 'added' | 'removed' | 'full';
  remove: (eventId: string, market: string) => void;
  /** The player accepted a new price for a pick (T67): the slip holds it from now on. */
  acceptOdds: (eventId: string, market: string, odds: string) => void;
  setStake: (stake: string) => void;
  clear: () => void;
}

const sameMarket = (a: SlipSelection, b: { eventId: string; market: string }): boolean =>
  a.eventId === b.eventId && a.market === b.market;

/** Bet slip: client-only state. Balances and matches live in TanStack Query. */
export const useSlipStore = create<SlipState>()((set, get) => ({
  selections: [],
  stake: DEFAULT_STAKE,
  full: false,
  toggle: (selection) => {
    // A bet names one match (spec 004): a pick of another match starts a new slip (D917).
    if (get().selections.some((item) => item.eventId !== selection.eventId)) {
      set({ selections: [selection], full: false });
      return 'added';
    }
    const current = get().selections;
    const existing = current.find((item) => sameMarket(item, selection));
    if (existing?.selectionId === selection.selectionId) {
      set({ selections: current.filter((item) => item !== existing), full: false });
      return 'removed';
    }
    if (existing) {
      set({
        selections: current.map((item) => (item === existing ? selection : item)),
        full: false,
      });
      return 'added';
    }
    if (current.length >= MAX_SELECTIONS) {
      set({ full: true });
      return 'full';
    }
    set({ selections: [...current, selection], full: false });
    return 'added';
  },
  remove: (eventId, market) => {
    set({
      selections: get().selections.filter((item) => !sameMarket(item, { eventId, market })),
      full: false,
    });
  },
  acceptOdds: (eventId, market, odds) => {
    set({
      selections: get().selections.map((item) =>
        sameMarket(item, { eventId, market }) ? { ...item, odds } : item,
      ),
    });
  },
  setStake: (stake) => {
    set({ stake });
  },
  clear: () => {
    set({ selections: [], stake: DEFAULT_STAKE, full: false });
  },
}));
