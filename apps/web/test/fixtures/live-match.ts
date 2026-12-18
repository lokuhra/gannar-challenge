import type { DemoMatch } from 'contracts';

/**
 * Committed fixture of the T67 contract (lane A, D927): the shapes lane B builds against. `asOf` is the time
 * the server computed the state; `elapsedSeconds` ticks from there at MATCH_CLOCK_SPEED while `running`.
 */
export const AS_OF = '2026-12-18T20:10:00.000Z';

const markets = (suspended: boolean): DemoMatch['markets'] => [
  {
    market: 'match_winner',
    isLive: true,
    isSuspended: suspended,
    selections: [
      { selectionId: 'home', label: 'home', odds: '1.80' },
      { selectionId: 'draw', label: 'draw', odds: '3.60' },
      { selectionId: 'away', label: 'away', odds: '4.50' },
    ],
  },
];

export function liveMatch(overrides: Partial<DemoMatch> = {}): DemoMatch {
  return {
    matchId: 'LM-05',
    competition: 'Premier League',
    countryCode: 'GB',
    homeTeam: 'Lions',
    awayTeam: 'Tigers',
    startsAt: '2026-12-18T19:55:00.000Z',
    isLive: true,
    phase: '1H',
    asOf: AS_OF,
    live: {
      minute: 10,
      homeScore: 1,
      awayScore: 0,
      elapsedSeconds: 600,
      running: true,
      events: [
        { minute: 4, team: 'home', type: 'CORNER' },
        { minute: 7, team: 'home', type: 'GOAL' },
        { minute: 9, team: 'away', type: 'YELLOW_CARD' },
      ],
    },
    markets: markets(false),
    ...overrides,
  };
}

export const halfTime = (): DemoMatch =>
  liveMatch({
    phase: 'HT',
    live: {
      minute: 45,
      homeScore: 1,
      awayScore: 1,
      elapsedSeconds: 2700,
      running: false,
      events: [],
    },
  });

export const fullTime = (): DemoMatch =>
  liveMatch({
    isLive: false,
    phase: 'FT',
    markets: [],
    live: {
      minute: 90,
      homeScore: 2,
      awayScore: 1,
      elapsedSeconds: 5400,
      running: false,
      events: [{ minute: 88, team: 'away', type: 'GOAL' }],
    },
  });

export const suspended = (until: string): DemoMatch =>
  liveMatch({
    markets: markets(true),
    live: {
      minute: 10,
      homeScore: 1,
      awayScore: 0,
      elapsedSeconds: 600,
      running: true,
      events: [{ minute: 10, team: 'home', type: 'GOAL' }],
      suspension: { reason: 'GOAL', until },
    },
  });
