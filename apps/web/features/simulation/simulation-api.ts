import { ErrorSchema } from 'contracts';
import { z } from 'zod';
import { BackofficeApiError } from '../backoffice/backoffice-api';
import type { StartSimulationRequest } from './limits';
import type { SimulationStatus } from './manager';

export const SIMULATION_PATH = '/api/simulation';
export const SIMULATION_STREAM_PATH = '/api/simulation/stream';

/** Browser-side check of what the server sends; mirrors `SimulationStatus`. */
export const SimulationStatusSchema = z.object({
  state: z.enum(['idle', 'running', 'stopping', 'finished', 'stopped', 'failed']),
  sent: z.number(),
  startedAt: z.string().nullable(),
  durationMs: z.number(),
  elapsedMs: z.number(),
  result: z
    .object({
      requests: z.number(),
      accepted: z.number(),
      rejected: z.number(),
      replays: z.number(),
      errors: z.number(),
      p99Ms: z.number(),
      reconciliationOk: z.boolean(),
    })
    .nullable(),
  errorCode: z.literal('SIMULATION_FAILED').nullable(),
}) satisfies z.ZodType<SimulationStatus>;

async function call(method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<SimulationStatus> {
  const init: RequestInit = { method, cache: 'no-store' };
  if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(SIMULATION_PATH, init);
  if (!response.ok) {
    const errorPayload: unknown = await response.json().catch(() => null);
    const parsed = ErrorSchema.safeParse(errorPayload);
    throw new BackofficeApiError(
      response.status,
      parsed.success ? parsed.data.code : 'INTERNAL',
      parsed.success ? (parsed.data.details ?? []) : [],
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  return SimulationStatusSchema.parse(payload);
}

export const simulationApi = {
  status: (): Promise<SimulationStatus> => call('GET'),
  start: (request: StartSimulationRequest): Promise<SimulationStatus> => call('POST', request),
  stop: (): Promise<SimulationStatus> => call('DELETE'),
};
