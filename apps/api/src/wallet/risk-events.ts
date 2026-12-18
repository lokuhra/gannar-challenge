import { Logger } from '@nestjs/common';
import type { ReserveRequest, ReserveResponse, SettleRequest } from 'contracts';

/**
 * Port through which the wallet reports the events that move a player's risk counters (spec 002:
 * the level is recomputed right after reserve and settle). Implemented by `risk/RiskService`.
 * Called only for fresh outcomes (never for replays), after the wallet transaction committed.
 */
export interface RiskEvents {
  reserveDecided(request: ReserveRequest, response: ReserveResponse): Promise<void>;
  settled(request: SettleRequest): Promise<void>;
}

/** Injection token for {@link RiskEvents}. */
export const RISK_EVENTS = Symbol('RISK_EVENTS');

const logger = new Logger('RiskEvents');

/**
 * Runs a risk update after the money transaction committed. Its failure is logged, never turned
 * into an error answer: the decision or settle is already durable, and a 5xx would make the
 * provider retry an operation that is done (D111). The cost is one event missing from the
 * counters, which only delays a level change; the hard limits are unaffected.
 */
export async function reportRiskEvent(event: string, update: () => Promise<void>): Promise<void> {
  try {
    await update();
  } catch (error) {
    logger.error({ message: 'risk update failed', event, error: String(error) });
  }
}
