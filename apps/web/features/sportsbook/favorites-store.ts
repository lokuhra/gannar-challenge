import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface FavoritesState {
  /** Starred leagues (by name) and matches (by id) on the list page; kept in this browser. */
  starred: ReadonlySet<string>;
  toggle: (key: string) => void;
}

export const leagueKey = (league: string): string => `league:${league}`;
export const matchKey = (matchId: string): string => `match:${matchId}`;

/** Bump the suffix when the saved shape changes: an old value is then ignored, never misread. */
export const FAVORITES_KEY = 'gannar:favorites:v1';

/** The saved list, or nothing when the value is not the list this version wrote. */
function savedKeys(value: unknown): ReadonlySet<string> | undefined {
  const starred = (value as { starred?: unknown } | null | undefined)?.starred;
  if (!Array.isArray(starred)) return undefined;
  return new Set(starred.filter((item): item is string => typeof item === 'string'));
}

export const useFavoritesStore = create<FavoritesState>()(
  persist(
    (set) => ({
      starred: new Set<string>(),
      toggle: (key) => {
        set((state) => {
          const next = new Set(state.starred);
          if (!next.delete(key)) next.add(key);
          return { starred: next };
        });
      },
    }),
    {
      name: FAVORITES_KEY,
      version: 1,
      // A missing localStorage (server render, private mode) leaves the store in memory only
      storage: createJSONStorage(() => localStorage, {
        // A Set is not JSON: it is saved as an array and restored as a Set
        replacer: (_key, value: unknown) => (value instanceof Set ? [...value] : value),
      }),
      partialize: (state) => ({ starred: state.starred }),
      merge: (saved, current) => ({ ...current, starred: savedKeys(saved) ?? current.starred }),
    },
  ),
);
