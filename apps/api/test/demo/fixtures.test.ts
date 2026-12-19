import {
  CATALOGUE_IDS,
  FIXTURE_CYCLE_MS,
  SLOT_STAGGER_MS,
  catalogueSlot,
  instanceOf,
} from 'contracts';
import { describe, expect, it } from 'vitest';
import { LEAGUES, fixtureOf } from '../../src/demo/fixtures';
import { configureLiveBudget, generateMatch } from '../../src/demo/match-generator';

// T67, T107 (D161): the catalogue is a fixture schedule. Two properties the owner saw broken on
// prod: a team never plays twice inside 12 hours, and every team belongs to the league of its match.
const FIRST_CYCLE = 100;
const CYCLES = 8;

interface Played {
  readonly league: string;
  readonly home: string;
  readonly away: string;
  readonly kickoffMs: number;
}

function schedule(): Played[] {
  return CATALOGUE_IDS.flatMap((id) =>
    Array.from({ length: CYCLES }, (_, cycle): Played => {
      const fixture = fixtureOf(id, catalogueSlot(id), FIRST_CYCLE + cycle);
      return {
        league: fixture.league.name,
        home: fixture.homeTeam,
        away: fixture.awayTeam,
        kickoffMs: fixture.kickoff.getTime(),
      };
    }),
  );
}

describe('the clubs and leagues', () => {
  it('has 16 leagues of 30 distinct clubs, and no club name used twice anywhere', () => {
    expect(LEAGUES).toHaveLength(16);
    const names = LEAGUES.flatMap((league) => league.teams);
    for (const league of LEAGUES) expect(new Set(league.teams).size, league.name).toBe(30);
    expect(new Set(names).size).toBe(names.length);
    expect(CATALOGUE_IDS).toHaveLength(LEAGUES.length * 15);
  });

  it('keeps the clubs of the 144 first slots what they were', () => {
    const teamsOf = (id: string): string[] => {
      const fixture = fixtureOf(id, catalogueSlot(id), 0);
      return [fixture.homeTeam, fixture.awayTeam];
    };
    expect(teamsOf('LM-01')).toEqual(['Deportivo Medellín Norte', 'Atlético Cali Valle']);
    expect(teamsOf('LM-04')).toEqual(['Racing Quito Andino', 'Unión Barranquilla Mar']);
  });
});

describe('the fixture schedule', () => {
  const played = schedule();

  it('every club of a fixture belongs to the league of that fixture, and plays a different club', () => {
    for (const match of played) {
      const league = LEAGUES.find((item) => item.name === match.league);
      expect(league?.teams, match.league).toContain(match.home);
      expect(league?.teams, match.league).toContain(match.away);
      expect(match.home).not.toBe(match.away);
    }
  });

  it('no club plays twice inside 12 hours, over several cycles', () => {
    const byClub = new Map<string, number[]>();
    for (const match of played) {
      for (const club of [match.home, match.away]) {
        byClub.set(club, [...(byClub.get(club) ?? []), match.kickoffMs]);
      }
    }
    expect(byClub.size).toBe(LEAGUES.length * 30);
    for (const [club, kickoffs] of byClub) {
      const sorted = [...kickoffs].sort((a, b) => a - b);
      for (let index = 1; index < sorted.length; index += 1) {
        const gap = (sorted[index] ?? 0) - (sorted[index - 1] ?? 0);
        expect(gap, club).toBeGreaterThanOrEqual(FIXTURE_CYCLE_MS);
      }
    }
  });

  it('kicks off a match every 3 minutes around the clock, and the same pair does not host twice in a row', () => {
    const cycle = played.filter(
      (match) => match.kickoffMs < (played[0]?.kickoffMs ?? 0) + FIXTURE_CYCLE_MS,
    );
    const kickoffs = cycle.map((match) => match.kickoffMs).sort((a, b) => a - b);
    for (let index = 1; index < kickoffs.length; index += 1) {
      expect((kickoffs[index] ?? 0) - (kickoffs[index - 1] ?? 0)).toBe(SLOT_STAGGER_MS);
    }
    const first = fixtureOf('LM-01', 0, FIRST_CYCLE);
    const second = fixtureOf('LM-01', 0, FIRST_CYCLE + 1);
    expect(second.homeTeam).toBe(first.awayTeam);
  });

  // T113: its own timeout. The time is inherent: 40 clocks over the whole catalogue price dozens of
  // matches in play (thousands of simulated futures each), about 1.3 s alone and several times that shared.
  it(
    'the matches the API serves carry their league and clubs, at any clock',
    { timeout: 30_000 },
    () => {
      configureLiveBudget(1_000_000, 1_000_000);
      const base = Date.UTC(2026, 11, 18, 0, 0, 0);
      for (let step = 0; step < 40; step += 1) {
        const at = new Date(base + step * 97 * 60_000 + 11_000);
        for (const id of CATALOGUE_IDS.filter((_, index) => index % 7 === step % 7)) {
          const match = generateMatch(id, at);
          const league = LEAGUES.find((item) => item.name === match.competition);
          expect(league?.teams, `${id} ${at.toISOString()}`).toContain(match.homeTeam);
          expect(league?.teams, `${id} ${at.toISOString()}`).toContain(match.awayTeam);
          const fixture = fixtureOf(id, catalogueSlot(id), instanceOf(id, at));
          expect(match.startsAt).toBe(fixture.kickoff.toISOString());
        }
      }
    },
  );
});
