import type { Page } from '@playwright/test';

/** The wire shape of a match (contracts `DemoMatch`), written out so the fixture needs no build of the package. */
export interface FixtureMatch {
  matchId: string;
  competition: string;
  countryCode?: string;
  homeTeam: string;
  awayTeam: string;
  startsAt: string;
  isLive: boolean;
  phase: 'PRE' | '1H' | '2H';
  asOf: string;
  live?: {
    minute: number;
    elapsedSeconds: number;
    running: boolean;
    homeScore: number;
    awayScore: number;
    events: never[];
  };
  markets: {
    market: string;
    group?: string;
    line?: string;
    isLive: boolean;
    isSuspended: boolean;
    selections: { selectionId: string; label: string; odds: string }[];
  }[];
}

function markets(isLive: boolean, seed: number): FixtureMatch['markets'] {
  const price = (base: number): string => (base + (seed % 7) * 0.11).toFixed(2);
  return [
    {
      market: 'match_winner',
      isLive,
      isSuspended: false,
      selections: [
        { selectionId: 'home', label: 'home', odds: price(1.9) },
        { selectionId: 'draw', label: 'draw', odds: price(3.4) },
        { selectionId: 'away', label: 'away', odds: price(3.9) },
      ],
    },
    {
      market: 'total_goals_2_5',
      group: 'total_goals',
      line: '2.5',
      isLive,
      isSuspended: false,
      selections: [
        { selectionId: 'over', label: 'over', odds: price(1.7) },
        { selectionId: 'under', label: 'under', odds: price(2.1) },
      ],
    },
  ];
}

const hoursFromNow = (hours: number): string => new Date(Date.now() + hours * 36e5).toISOString();

const LIVE: [string, string | undefined, string, string, number, number, number][] = [
  ['Serie A', 'IT', 'Frosinone', 'Lazio', 38, 0, 0],
  ['Bundesliga 2', 'DE', 'Nuremberg', 'Osnabruck', 25, 1, 0],
  ['Copa Libertadores', undefined, 'Atletico Nacional', 'Flamengo', 61, 2, 1],
  ['Liga BetPlay DIMAYOR', 'CO', 'Millonarios', 'Junior', 12, 0, 1],
];

const UPCOMING: [string, string | undefined, string, string, number][] = [
  ['Premier League', 'GB', 'Brentford', 'Newcastle', 20],
  ['LaLiga', 'ES', 'Sevilla', 'Racing Santander', 21],
  ['Major League Soccer', 'US', 'Inter Miami', 'LA Galaxy', 30],
  ['Liga Portugal', 'PT', 'Benfica', 'Porto', 45],
  ['Brasileirao', 'BR', 'Palmeiras', 'Santos', 50],
  ['Ligue 1', 'FR', 'Lyon', 'Marseille', 80],
];

/** Ten matches, four of them live: the busiest list the page has to lay out (T48c). */
export const FIXTURE_MATCHES: readonly FixtureMatch[] = [
  ...LIVE.map(
    ([competition, countryCode, homeTeam, awayTeam, minute, homeScore, awayScore], i) => ({
      matchId: `FX-L${String(i + 1)}`,
      competition,
      ...(countryCode === undefined ? {} : { countryCode }),
      homeTeam,
      awayTeam,
      startsAt: hoursFromNow(-1),
      isLive: true,
      phase: minute <= 45 ? ('1H' as const) : ('2H' as const),
      asOf: new Date().toISOString(),
      live: {
        minute,
        elapsedSeconds: minute * 60,
        running: true,
        homeScore,
        awayScore,
        events: [],
      },
      markets: markets(true, i),
    }),
  ),
  ...UPCOMING.map(([competition, countryCode, homeTeam, awayTeam, hours], i) => ({
    matchId: `FX-U${String(i + 1)}`,
    competition,
    ...(countryCode === undefined ? {} : { countryCode }),
    homeTeam,
    awayTeam,
    startsAt: hoursFromNow(hours),
    isLive: false,
    phase: 'PRE' as const,
    asOf: new Date().toISOString(),
    markets: markets(false, i + 4),
  })),
];

/** Answers the BFF list and by-id routes from the fixture, so the list shows many live rows on any stack. */
export async function mockMatches(
  page: Page,
  list: readonly FixtureMatch[] = FIXTURE_MATCHES,
): Promise<void> {
  await page.route(/\/api\/demo\/matches$/, (route) => route.fulfill({ json: list }));
  await page.route(/\/api\/demo\/match\?matchId=/, (route) => {
    const id = new URL(route.request().url()).searchParams.get('matchId');
    const found = list.find((match) => match.matchId === id);
    return found === undefined
      ? route.fulfill({
          status: 404,
          json: { code: 'NOT_FOUND', message: 'no such match', requestId: 'fixture' },
        })
      : route.fulfill({ json: found });
  });
}
