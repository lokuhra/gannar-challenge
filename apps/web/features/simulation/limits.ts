import { DEMO_PROFILES } from 'contracts';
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
