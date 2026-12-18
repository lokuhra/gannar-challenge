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

/** How a failed risk update is retried: `delayMs(n)` is the wait after the n-th failed attempt. */
export interface RiskUpdateRetry {
  readonly attempts: number;
  readonly delayMs: (failedAttempt: number) => number;
}

/** Three attempts, 25 ms then 100 ms apart: enough for a deadlock or a dropped connection. */
export const RISK_UPDATE_RETRY: RiskUpdateRetry = {
  attempts: 3,
  delayMs: (failedAttempt) => (failedAttempt === 1 ? 25 : 100),
};

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Runs a risk update after the money transaction committed. Each attempt is one transaction that
 * rolls back as a whole on failure, so a transient error (deadlock, dropped connection) is retried
 * a bounded number of times instead of losing the event from the counters (T40a, D121). A final
 * failure is logged, never turned into an error answer: the decision or settle is already durable,
 * and a 5xx would make the provider retry an operation that is done (D111). If an attempt fails
 * after its commit reached the database (ambiguous commit), the retry counts the event twice,
 * which only makes the score stricter. The hard limits never depend on this update: they are
 * enforced inside `wallet_reserve` at the level stored at that instant (spec 002).
 */
export async function reportRiskEvent(
  event: string,
  update: () => Promise<void>,
  retry: RiskUpdateRetry = RISK_UPDATE_RETRY,
): Promise<void> {
  for (let attempt = 1; attempt <= retry.attempts; attempt += 1) {
    try {
      await update();
      return;
    } catch (error) {
      const isLast = attempt === retry.attempts;
      logger[isLast ? 'error' : 'warn']({
        message: isLast ? 'risk update failed' : 'risk update failed, retrying',
        event,
        attempt,
        error: String(error),
      });
      if (!isLast) await wait(retry.delayMs(attempt));
    }
  }
}
