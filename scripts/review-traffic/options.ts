// Command line and environment of scripts/review-traffic.ts (T93). Not implemented yet.
import type { ReviewOptions } from './types.ts';

export function parseOptions(
  _args: readonly string[],
  _env: Readonly<Record<string, string | undefined>>,
): ReviewOptions {
  return { url: '', providerKey: '', players: 0, rps: 0, seconds: 0, runId: '', log: () => {} };
}
