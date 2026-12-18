import { DEMO_PROFILES } from 'contracts';
import { FULL_CHAOS, NO_CHAOS, withDefaults, type SimulationConfig } from 'simulator';
import { z } from 'zod';

/**
 * Hard caps of the back office control (D907). The CLI may go higher; a run started from the
 * browser never does, whatever the request says.
 */
export const SIMULATION_CAPS = {
  ratePerSecond: 200,
  durationSeconds: 120,
  players: 200,
  weight: 100,
} as const;

const MS_PER_SECOND = 1000;

const WeightSchema = z.number().int().min(0).max(SIMULATION_CAPS.weight);

const MixSchema = z
  .strictObject(
    Object.fromEntries(DEMO_PROFILES.map((profile) => [profile, WeightSchema.optional()])),
  )
  .refine((mix) => Object.values(mix).some((weight) => (weight ?? 0) > 0), {
    error: 'At least one profile needs a weight above zero',
  });

export const StartSimulationSchema = z.strictObject({
  ratePerSecond: z.number().int().min(1).max(SIMULATION_CAPS.ratePerSecond),
  durationSeconds: z.number().int().min(1).max(SIMULATION_CAPS.durationSeconds),
  players: z.number().int().min(1).max(SIMULATION_CAPS.players),
  mix: MixSchema,
  chaos: z.boolean(),
});
export type StartSimulationRequest = z.infer<typeof StartSimulationSchema>;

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
