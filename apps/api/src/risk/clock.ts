/** Source of the current time for the risk engine: windows and the de-escalation cool-down. */
export interface Clock {
  now(): Date;
}

/** Wall-clock time; tests inject a manual clock instead (no real sleeps). */
export const systemClock: Clock = { now: () => new Date() };

/** Injection token for {@link Clock}. */
export const RISK_CLOCK = Symbol('RISK_CLOCK');
