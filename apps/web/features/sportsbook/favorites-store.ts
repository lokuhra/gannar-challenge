import { create } from 'zustand';

interface FavoritesState {
  /** Starred leagues (by name) and matches (by id) on the list page; client-only. */
  starred: ReadonlySet<string>;
  toggle: (key: string) => void;
}

export const leagueKey = (league: string): string => `league:${league}`;
export const matchKey = (matchId: string): string => `match:${matchId}`;

export const useFavoritesStore = create<FavoritesState>()((set) => ({
  starred: new Set<string>(),
  toggle: (key) => {
    set((state) => {
      const next = new Set(state.starred);
      if (!next.delete(key)) next.add(key);
      return { starred: next };
    });
  },
}));
