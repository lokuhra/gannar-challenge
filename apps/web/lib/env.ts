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

const MIN_SESSION_SECRET_LENGTH = 32;
/** Only outside production: lets `next dev` and the tests run without configuration (D913). */
const DEV_SESSION_SECRET = 'dev-only-demo-session-secret-never-in-production';

/**
 * Key that signs the demo player cookie and the bet tickets (D913). Production fails closed: without
 * `DEMO_SESSION_SECRET` (32+ characters) every player route answers 500 instead of signing with a known key.
 */
export function parseSessionSecret(env: Record<string, string | undefined>): string {
  const value = env['DEMO_SESSION_SECRET'];
  if (value !== undefined && value !== '') {
    if (value.length < MIN_SESSION_SECRET_LENGTH) {
      throw new Error(`DEMO_SESSION_SECRET needs ${String(MIN_SESSION_SECRET_LENGTH)}+ characters`);
    }
    return value;
  }
  if (env['NODE_ENV'] === 'production') {
    throw new Error('DEMO_SESSION_SECRET is required in production');
  }
  return DEV_SESSION_SECRET;
}

let cachedSecret: string | undefined;

/** Reads the session secret once; throws in production when it is missing (fail closed). */
export function getSessionSecret(): string {
  cachedSecret ??= parseSessionSecret(process.env);
  return cachedSecret;
}
