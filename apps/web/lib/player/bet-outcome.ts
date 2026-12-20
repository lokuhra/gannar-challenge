import type { DemoMatchResults } from 'contracts';
import type { Leg } from '../../features/betting/bff-schemas';

export interface BetOutcome {
  result: 'WON' | 'LOST';
  payout: string;
}

/**
 * A bet wins when every one of its picks is the winning selection of its market (D904), read from the
 * results of its own match (D949): two matches name their selections alike. A pick without a match is of
 * the first results given.
 */
export function betOutcome(
  picks: readonly Leg[],
  potentialPayout: string,
  results: DemoMatchResults | readonly DemoMatchResults[],
): BetOutcome {
  const matches = 'outcomes' in results ? [results] : results;
  const won = picks.every((pick) => {
    const eventId = pick.eventId ?? matches[0]?.matchId;
    return matches
      .find((match) => match.matchId === eventId)
      ?.outcomes.some(
        (outcome) =>
          outcome.market === pick.market &&
          outcome.selectionId === pick.selectionId &&
          outcome.isWinning,
      );
  });
  return won ? { result: 'WON', payout: potentialPayout } : { result: 'LOST', payout: '0.00' };
}
