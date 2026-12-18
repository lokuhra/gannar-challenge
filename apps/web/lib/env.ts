import { z } from 'zod';

const MIN_PROVIDER_KEY_LENGTH = 16;

const EnvSchema = z.object({
  API_BASE_URL: z.url(),
  PROVIDER_API_KEY: z.string().min(MIN_PROVIDER_KEY_LENGTH),
});

export interface ServerSettings {
  apiBaseUrl: string;
  providerApiKey: string;
}

/** Server-side settings. Neither value is ever exposed to the browser (no NEXT_PUBLIC_ prefix). */
export function parseServerEnv(env: Record<string, string | undefined>): ServerSettings {
  const parsed = EnvSchema.parse(env);
  return {
    apiBaseUrl: parsed.API_BASE_URL.replace(/\/+$/, ''),
    providerApiKey: parsed.PROVIDER_API_KEY,
  };
}

let cached: ServerSettings | undefined;

/** Reads `process.env` once; call only from server code (route handlers, server components). */
export function getServerSettings(): ServerSettings {
  cached ??= parseServerEnv(process.env);
  return cached;
}
