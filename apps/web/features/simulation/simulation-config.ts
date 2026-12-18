import { DEMO_PROFILES } from 'contracts';
import { FULL_CHAOS, NO_CHAOS, withDefaults, type SimulationConfig } from 'simulator';
import type { StartSimulationRequest } from './limits';

const MS_PER_SECOND = 1000;

/** Steady-mode simulator config for a validated request; everything not asked for stays default. */
export function toSimulationConfig(
  request: StartSimulationRequest,
  seed: number,
): SimulationConfig {
  const mix: SimulationConfig['mix'] = {};
  for (const profile of DEMO_PROFILES) {
    const weight = request.mix[profile];
    if (weight !== undefined) mix[profile] = weight;
  }
  return withDefaults({
    seed,
    mode: 'steady',
    ratePerSecond: request.ratePerSecond,
    durationMs: request.durationSeconds * MS_PER_SECOND,
    players: request.players,
    mix,
    chaos: request.chaos ? FULL_CHAOS : NO_CHAOS,
  });
}
