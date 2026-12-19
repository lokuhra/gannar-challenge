import { classifyDemoEvent, parseOdds, type Selection } from 'contracts';
import { generateMatch } from './match-generator';

/** How many selections of a bet the server refuses, by reason. */
export interface PriceVerdict {
  /** The market is not on offer for the match (closed by the live play, or unknown). */
  readonly suspended: number;
  /** The price or the live flag differs from what the server offers now. */
  readonly changed: number;
  /**
   * The moment the demo events of the bet were priced at, when there was any: the reserve rejects
   * the bet when the database clock has moved to another instance of one of them (T47c).
   */
  readonly pricedAt?: Date;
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

  verdict(selections: readonly Selection[], playerId?: string): PriceVerdict {
    let suspended = 0;
    let changed = 0;
    let priced = false;
    const now = this.clock();
    const matches = new Map<string, ReturnType<typeof generateMatch>>();
    for (const selection of selections) {
      const kind = classifyDemoEvent(selection.eventId);
      if (kind === 'foreign') continue;
      // An id that only looks like a demo id (other case, invented number or suffix) is not a
      // match this API knows: never priced, never simulated (T47a H2, M4).
      if (kind === 'invalid') {
        suspended += 1;
        continue;
      }
      priced = true;
      const match =
        matches.get(selection.eventId) ??
        generateMatch(selection.eventId, now, this.secret, playerId);
      matches.set(selection.eventId, match);
      const market = match.markets.find((item) => item.market === selection.market);
      // Not on offer: closed by the live play, locked after a goal or a red card, or a finished match.
      if (market === undefined || market.isSuspended) {
        suspended += 1;
        continue;
      }
      // The odds must be those of the chosen selection, not of any selection of the market (H1).
      const chosen = market.selections.find((item) => item.selectionId === selection.selectionId);
      const isOffered =
        chosen !== undefined && parseOdds(chosen.odds) === parseOdds(selection.odds);
      if (!isOffered || selection.isLive !== match.isLive) changed += 1;
    }
    return { suspended, changed, ...(priced ? { pricedAt: now } : {}) };
  }
}
