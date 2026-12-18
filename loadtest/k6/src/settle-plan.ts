// Pure arithmetic of the settle-storm scenario (no k6 imports, so Vitest can test it).
export interface SettlePlan {
  /** Settles the rate and duration promise (the count threshold is derived from this). */
  expectedSettles: number;
  /** k6 constant-arrival-rate fires an iteration at t=0 and may fire one more at the window's end. */
  maxSettleIterations: number;
  prepareSeconds: number;
  /** Iterations of the prepare scenario: whole seconds at `prepareRate`, so at least the settles. */
  preparedBets: number;
}

export function settlePlan(
  ratePerMinute: number,
  durationSeconds: number,
  prepareRate: number,
): SettlePlan {
  const expectedSettles = Math.round((ratePerMinute * durationSeconds) / 60);
  const maxSettleIterations = Math.floor((ratePerMinute * durationSeconds) / 60) + 1;
  const prepareSeconds = Math.ceil(maxSettleIterations / prepareRate);
  return {
    expectedSettles,
    maxSettleIterations,
    prepareSeconds,
    preparedBets: prepareSeconds * prepareRate,
  };
}
