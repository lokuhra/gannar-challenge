import { z } from 'zod';

const DEFAULT_PORT = 3000;
const DEFAULT_POOL_MAX = 20;
/** The back office is a handful of operators: a small pool of its own (T66, D144). */
const DEFAULT_BACKOFFICE_POOL_MAX = 5;
/** Shortest accepted provider key: enough entropy that guessing is not an option. */
const MIN_PROVIDER_KEY_LENGTH = 24;
/** Pool queue length above which requests are shed with 503 (T13). */
const DEFAULT_LOAD_SHED_QUEUE = 300;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 25_000;
const MIN_DEMO_RESET_SECONDS = 60;

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(DEFAULT_PORT),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().min(1),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(500).default(DEFAULT_POOL_MAX),
    // Login of the back-office role (T66, D144): operator routes, rules and overrides run on this
    // pool, which cannot write money. Unset in development and tests: they share DATABASE_URL.
    BACKOFFICE_DATABASE_URL: z.string().min(1).optional(),
    BACKOFFICE_DB_POOL_MAX: z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(DEFAULT_BACKOFFICE_POOL_MAX),
    // Shared secret of the betting provider (spec 003). Without it the provider API denies every
    // request; production refuses to start without one.
    PROVIDER_API_KEY: z.string().min(MIN_PROVIDER_KEY_LENGTH).optional(),
    // Comma-separated IPs/CIDRs of the internal proxies (Caddy, the web BFF) whose
    // X-Forwarded-For is believed (D112). Empty: nobody is trusted, the peer address is the client.
    TRUSTED_PROXIES: z.string().default(''),
    // Secret the demo match outcomes are drawn under (T40a, D127): without it a final score could be
    // computed from the public match id. Production requires one, shared by every replica.
    DEMO_RESULT_SECRET: z.string().min(MIN_PROVIDER_KEY_LENGTH).optional(),
    // Seconds between demo resets (baseline rules restored, overrides cleared; D126). Unset: never.
    DEMO_RESET_INTERVAL: z.coerce.number().int().min(MIN_DEMO_RESET_SECONDS).optional(),
    LOAD_SHED_QUEUE: z.coerce.number().int().min(0).default(DEFAULT_LOAD_SHED_QUEUE),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1).default(DEFAULT_SHUTDOWN_TIMEOUT_MS),
  })
  .refine(
    (values) => values.NODE_ENV !== 'production' || values.BACKOFFICE_DATABASE_URL !== undefined,
    { path: ['BACKOFFICE_DATABASE_URL'], error: 'required in production' },
  )
  .refine((values) => values.NODE_ENV !== 'production' || values.PROVIDER_API_KEY !== undefined, {
    path: ['PROVIDER_API_KEY'],
    error: 'required in production',
  })
  .refine((values) => values.NODE_ENV !== 'production' || values.DEMO_RESULT_SECRET !== undefined, {
    path: ['DEMO_RESULT_SECRET'],
    error: 'required in production',
  });

/** Validated runtime configuration; built once at startup so a bad env fails fast. */
export type AppConfig = Readonly<{
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  databaseUrl: string;
  databasePoolMax: number;
  /** Connection string of the back-office role; the player URL when none is configured. */
  backofficeDatabaseUrl: string;
  backofficeDatabasePoolMax: number;
  /** null when not configured: the provider guard then rejects every request. */
  providerApiKey: string | null;
  trustedProxies: readonly string[];
  /** null: outcomes are drawn from the match id alone (development and tests only). */
  demoResultSecret: string | null;
  /** null: the demo is never reset. */
  demoResetIntervalSeconds: number | null;
  /** Requests waiting for a pool connection above this are answered 503 OVERLOADED. */
  loadShedQueue: number;
  shutdownTimeoutMs: number;
}>;

/** Injection token for {@link AppConfig}. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/** Parses environment variables into {@link AppConfig}; throws a readable error listing every problem. */
export function loadAppConfig(environment: NodeJS.ProcessEnv): AppConfig {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment: ${problems}`);
  }
  const values = parsed.data;
  return {
    nodeEnv: values.NODE_ENV,
    host: values.HOST,
    port: values.PORT,
    logLevel: values.LOG_LEVEL,
    databaseUrl: values.DATABASE_URL,
    databasePoolMax: values.DB_POOL_MAX,
    backofficeDatabaseUrl: values.BACKOFFICE_DATABASE_URL ?? values.DATABASE_URL,
    backofficeDatabasePoolMax: values.BACKOFFICE_DB_POOL_MAX,
    providerApiKey: values.PROVIDER_API_KEY ?? null,
    trustedProxies: values.TRUSTED_PROXIES.split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== ''),
    demoResultSecret: values.DEMO_RESULT_SECRET ?? null,
    demoResetIntervalSeconds: values.DEMO_RESET_INTERVAL ?? null,
    loadShedQueue: values.LOAD_SHED_QUEUE,
    shutdownTimeoutMs: values.SHUTDOWN_TIMEOUT_MS,
  };
}
