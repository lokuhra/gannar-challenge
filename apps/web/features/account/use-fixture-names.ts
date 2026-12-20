import { useQueries } from '@tanstack/react-query';
import { catalogueSlot, instanceOf, type DemoMatch } from 'contracts';
import { useTranslations } from 'next-intl';
import { bettingApi } from '../betting/betting-api';

/**
 * The teams of `eventId` as the bet of `betAt` saw them. A catalogue fixture pairs the same two clubs
 * every cycle and swaps who hosts (spec 005), so an odd number of cycles since the bet swaps them back.
 */
function teamsAt(match: DemoMatch, betAt: string): { home: string; away: string } {
  const cycles =
    instanceOf(match.matchId, new Date(betAt)) -
    instanceOf(match.matchId, new Date(match.startsAt));
  return cycles % 2 === 0
    ? { home: match.homeTeam, away: match.awayTeam }
    : { home: match.awayTeam, away: match.homeTeam };
}

/**
 * "Home vs Away" of each catalogue event of a bet, by event id (T141). The history carries only ids, so the
 * names are read from the public match view, once: they do not change. An id with no name yet is absent.
 */
export function useFixtureNames(
  eventIds: readonly string[],
  betAt: string,
): ReadonlyMap<string, string> {
  const t = useTranslations('sportsbook');
  const ids = eventIds.filter((id) => catalogueSlot(id) >= 0);
  const matches = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['fixture', id],
      queryFn: () => bettingApi.getMatch(id),
      staleTime: Infinity,
      retry: 1,
    })),
  });
  return new Map(
    matches.flatMap(({ data }, index) =>
      data === undefined ? [] : [[ids[index] ?? '', t('vs', teamsAt(data, betAt))] as const],
    ),
  );
}
