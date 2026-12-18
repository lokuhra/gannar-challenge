import { parseOdds, type Selection } from 'contracts';
import { generateMatch } from './match-generator';

/** Event ids the API itself prices (`M-...` from `GET /v1/demo/match`, `LM-...` of the catalogue). */
const DEMO_EVENT = /^L?M-/;

/** How many selections of a bet the server refuses, by reason. */
export interface PriceVerdict {
  /** The market is not on offer for the match (closed by the live play, or unknown). */
  readonly suspended: number;
  /** The price or the live flag differs from what the server offers now. */
  readonly changed: number;
}

/**
 * Server-side price control of the demo matches (T47, owner review): the odds of a bet on a match
 * this API generates must be the odds the server offers at reserve time, on a market that is still
 * open. A reviewer who sees a score on a live match cannot bet on a market it already decided, and
 * a price copied from an earlier page is refused instead of honoured. Events priced by someone
 * else (the simulator's `SIM-E...`, the provider's own ids) are not touched.
 */
export class DemoPriceGuard {
  constructor(
    private readonly clock: () => Date,
    private readonly secret: string | null,
  ) {}

  verdict(selections: readonly Selection[]): PriceVerdict {
    let suspended = 0;
    let changed = 0;
    const now = this.clock();
    const matches = new Map<string, ReturnType<typeof generateMatch>>();
    for (const selection of selections) {
      if (!DEMO_EVENT.test(selection.eventId)) continue;
      const match =
        matches.get(selection.eventId) ?? generateMatch(selection.eventId, now, this.secret);
      matches.set(selection.eventId, match);
      const market = match.markets.find((item) => item.market === selection.market);
      if (market === undefined) {
        suspended += 1;
        continue;
      }
      const offered = market.selections.some(
        (item) => parseOdds(item.odds) === parseOdds(selection.odds),
      );
      if (!offered || selection.isLive !== match.isLive) changed += 1;
    }
    return { suspended, changed };
  }
}
