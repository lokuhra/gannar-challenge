import type { DemoMatchResults } from 'contracts';
import type { Pick } from '../../features/betting/bff-schemas';

export interface BetOutcome {
  result: 'WON' | 'LOST';
  payout: string;
}

/** A bet wins when every one of its picks is the winning selection of its market (D904). */
export function betOutcome(
  picks: readonly Pick[],
  potentialPayout: string,
  results: DemoMatchResults,
): BetOutcome {
  const won = picks.every((pick) =>
    results.outcomes.some(
      (outcome) =>
        outcome.market === pick.market &&
        outcome.selectionId === pick.selectionId &&
        outcome.isWinning,
    ),
  );
  return won ? { result: 'WON', payout: potentialPayout } : { result: 'LOST', payout: '0.00' };
}
