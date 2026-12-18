import { render } from '@testing-library/react';
import { bettingApi } from '../features/betting/betting-api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountryFlag } from '../components/country-flag';
import { FAVORITES_KEY, matchKey, useFavoritesStore } from '../features/sportsbook/favorites-store';

describe('country flags (T48c)', () => {
  // Every country of the T47 catalogue (GB = Premier League, shown as England), plus the explicit GB-ENG and US
  it.each(['CO', 'GB', 'GB-ENG', 'US', 'AR', 'BR', 'PT', 'ES', 'IT', 'DE', 'FR', 'NL', 'gb-eng'])(
    '%s draws its own flag, not the globe',
    (code) => {
      const { container } = render(<CountryFlag code={code} />);
      expect(container.querySelector('svg.lucide-globe')).toBeNull();
      expect(container.querySelector('svg[data-flag]')).not.toBeNull();
    },
  );

  it.each([undefined, 'XX', 'CONMEBOL'])('%s falls back to the globe', (code) => {
    const { container } = render(<CountryFlag code={code} />);
    expect(container.querySelector('svg.lucide-globe')).not.toBeNull();
  });

  it('GB and GB-ENG are the same flag (England)', () => {
    const drawing = (code: string): string =>
      render(<CountryFlag code={code} />).container.innerHTML.replace(/data-flag="[^"]*"/, '');
    expect(drawing('GB')).toBe(drawing('GB-ENG'));
  });
});

describe('stars persist in localStorage under a versioned key (T48c)', () => {
  beforeEach(() => {
    localStorage.clear();
    useFavoritesStore.setState({ starred: new Set() });
  });

  it('writes the starred keys under a versioned key', () => {
    expect(FAVORITES_KEY).toMatch(/:v\d+$/);
    useFavoritesStore.getState().toggle(matchKey('E-1'));
    const saved = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? 'null') as {
      state: { starred: string[] };
    };
    expect(saved.state.starred).toEqual(['match:E-1']);
  });

  it('restores the stars on the next visit', async () => {
    localStorage.setItem(
      FAVORITES_KEY,
      JSON.stringify({ state: { starred: ['league:Serie A'] }, version: 1 }),
    );
    await useFavoritesStore.persist.rehydrate();
    expect(useFavoritesStore.getState().starred.has('league:Serie A')).toBe(true);
  });

  it('ignores a corrupt or foreign value instead of breaking the page', async () => {
    localStorage.setItem(FAVORITES_KEY, '{not json');
    await useFavoritesStore.persist.rehydrate();
    expect(useFavoritesStore.getState().starred.size).toBe(0);
    localStorage.setItem(FAVORITES_KEY, JSON.stringify({ state: { starred: 'nope' }, version: 1 }));
    await useFavoritesStore.persist.rehydrate();
    expect(useFavoritesStore.getState().starred.size).toBe(0);
  });
});

describe('the match list request (T48c)', () => {
  const one = {
    matchId: 'E-1',
    homeTeam: 'A',
    awayTeam: 'B',
    startsAt: '2026-12-19T10:00:00Z',
    isLive: false,
    markets: [],
  };
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the catalogue from the list route when the BFF serves it', async () => {
    const fetcher = vi.fn<(url: string) => Promise<Response>>(() =>
      Promise.resolve(Response.json([one, { ...one, matchId: 'E-2' }])),
    );
    vi.stubGlobal('fetch', fetcher);
    const list = await bettingApi.getMatches();
    expect(list.map((m) => m.matchId)).toEqual(['E-1', 'E-2']);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe('/api/demo/matches');
  });

  it('falls back to the single demo match while the BFF has no list route yet (404)', async () => {
    const fetcher = vi.fn((url: string) =>
      Promise.resolve(
        url === '/api/demo/matches'
          ? Response.json({ code: 'NOT_FOUND', message: 'x', requestId: 'r' }, { status: 404 })
          : Response.json(one),
      ),
    );
    vi.stubGlobal('fetch', fetcher);
    expect((await bettingApi.getMatches()).map((m) => m.matchId)).toEqual(['E-1']);
  });

  it('does not hide a real failure behind the fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json({ code: 'INTERNAL', message: 'x', requestId: 'r' }, { status: 500 }),
        ),
      ),
    );
    await expect(bettingApi.getMatches()).rejects.toMatchObject({ status: 500 });
  });
});
