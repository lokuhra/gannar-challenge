// Command line and environment of scripts/review-traffic.ts (T93). Secrets come from the environment only.
import { SCENARIO_NAMES, type Credentials, type ReviewOptions } from './types.ts';

export const USAGE = `Usage: PROVIDER_KEY=... node scripts/review-traffic.ts --url https://host
  [--players 20] [--rps 20] [--seconds 60] [--only ${SCENARIO_NAMES.join(',')}]
  [--backoffice-url https://host]   (with OPERATOR_USER and OPERATOR_PASSWORD, for the reconciliation)`;

/** Defaults are a low load; the caps keep the tool from being a load generator against a shared demo. */
const LIMITS = {
  '--players': { fallback: 20, max: 200 },
  '--rps': { fallback: 20, max: 100 },
  '--seconds': { fallback: 60, max: 600 },
} as const;

const TEXT_FLAGS = ['--url', '--backoffice-url', '--only'];

type Environment = Readonly<Record<string, string | undefined>>;

function readFlags(args: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index] ?? '';
    const value = args[index + 1];
    if (!TEXT_FLAGS.includes(flag) && !(flag in LIMITS)) {
      throw new Error(`Unknown option ${flag} (the provider key is read from PROVIDER_KEY only)`);
    }
    if (value === undefined) throw new Error(`${flag} needs a value`);
    flags.set(flag, value);
  }
  return flags;
}

function amount(flags: Map<string, string>, flag: keyof typeof LIMITS): number {
  const { fallback, max } = LIMITS[flag];
  const text = flags.get(flag);
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${flag} must be a positive integer`);
  return Math.min(value, max);
}

function scenarios(text: string): string[] {
  const names = text.split(',').map((name) => name.trim());
  const unknown = names.filter((name) => !(SCENARIO_NAMES as readonly string[]).includes(name));
  if (unknown.length > 0) throw new Error(`Unknown scenario: ${unknown.join(', ')}`);
  return names;
}

function operatorFrom(env: Environment): Credentials | undefined {
  const username = env['OPERATOR_USER'];
  const password = env['OPERATOR_PASSWORD'];
  return username && password ? { username, password } : undefined;
}

const trimSlash = (url: string): string => url.replace(/\/+$/, '');

/** A prefix that keeps the ids of this run apart from every other visitor's. */
function newRunId(): string {
  return `rt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Throws with a message for the user when the command line or the environment is not usable. */
export function parseOptions(args: readonly string[], env: Environment): ReviewOptions {
  const flags = readFlags(args);
  const url = flags.get('--url');
  if (url === undefined) throw new Error('--url is required');
  const providerKey = env['PROVIDER_KEY'];
  if (!providerKey) throw new Error('Set the PROVIDER_KEY environment variable');
  const only = flags.get('--only');
  const backofficeUrl = flags.get('--backoffice-url');
  const operator = operatorFrom(env);
  return {
    url: trimSlash(url),
    providerKey,
    players: amount(flags, '--players'),
    rps: amount(flags, '--rps'),
    seconds: amount(flags, '--seconds'),
    runId: newRunId(),
    log: (line) => {
      console.log(line);
    },
    ...(only === undefined ? {} : { only: scenarios(only) }),
    ...(operator === undefined ? {} : { operator }),
    ...(backofficeUrl === undefined ? {} : { backofficeUrl: trimSlash(backofficeUrl) }),
  };
}
