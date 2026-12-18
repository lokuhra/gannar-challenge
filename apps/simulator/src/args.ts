import { parseArgs } from 'node:util';
import { DEMO_PROFILES, type DemoProfile } from 'contracts';
import { DEFAULT_CONFIG, FULL_CHAOS, withDefaults, type SimulationConfig } from './config';

export interface CliOptions {
  baseUrl: string;
  providerKey: string;
  json: boolean;
  operator?: { username: string; password: string };
  config: SimulationConfig;
}

/** Safety caps: the CLI and the back office control never exceed them. */
export const CAPS = { rate: 5000, durationSeconds: 3600, players: 5000, results: 100_000 } as const;

const OPTIONS = {
  'base-url': { type: 'string' },
  'provider-key': { type: 'string' },
  'operator-user': { type: 'string' },
  'operator-password': { type: 'string' },
  seed: { type: 'string' },
  rate: { type: 'string' },
  duration: { type: 'string' },
  players: { type: 'string' },
  mix: { type: 'string' },
  currency: { type: 'string' },
  'opening-balance': { type: 'string' },
  'stake-cap': { type: 'string' },
  results: { type: 'string' },
  window: { type: 'string' },
  chaos: { type: 'boolean' },
  'match-end': { type: 'boolean' },
  json: { type: 'boolean' },
} as const;

function integer(flag: string, raw: string, min: number, max: number): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`--${flag} must be an integer between ${String(min)} and ${String(max)}`);
  }
  return value;
}

export function parseMix(raw: string): Partial<Record<DemoProfile, number>> {
  const mix: Partial<Record<DemoProfile, number>> = {};
  for (const part of raw.split(',')) {
    const [name = '', weight = ''] = part.split('=');
    const profile = DEMO_PROFILES.find((candidate) => candidate === name.trim());
    const value = Number(weight);
    if (!profile || !Number.isFinite(value) || value < 0) {
      throw new RangeError(
        `--mix: expected profile=weight pairs with profiles ${DEMO_PROFILES.join(', ')}`,
      );
    }
    mix[profile] = value;
  }
  return mix;
}

function configFrom(values: Record<string, string | boolean | undefined>): SimulationConfig {
  const text = (name: string): string | undefined =>
    typeof values[name] === 'string' ? values[name] : undefined;
  const partial: Partial<SimulationConfig> = {};
  const seed = text('seed');
  if (seed !== undefined) partial.seed = integer('seed', seed, 0, 4_294_967_295);
  const rate = text('rate');
  if (rate !== undefined) partial.ratePerSecond = integer('rate', rate, 1, CAPS.rate);
  const duration = text('duration');
  if (duration !== undefined)
    partial.durationMs = integer('duration', duration, 1, CAPS.durationSeconds) * 1000;
  const players = text('players');
  if (players !== undefined) partial.players = integer('players', players, 1, CAPS.players);
  const mix = text('mix');
  if (mix !== undefined) partial.mix = parseMix(mix);
  partial.currency = text('currency') ?? DEFAULT_CONFIG.currency;
  partial.openingBalance = text('opening-balance') ?? DEFAULT_CONFIG.openingBalance;
  partial.stakeCap = text('stake-cap') ?? DEFAULT_CONFIG.stakeCap;
  if (values['chaos'] === true) partial.chaos = FULL_CHAOS;
  if (values['match-end'] === true) partial.mode = 'match-end';
  const results = text('results');
  const window = text('window');
  partial.matchEnd = {
    results:
      results === undefined
        ? DEFAULT_CONFIG.matchEnd.results
        : integer('results', results, 1, CAPS.results),
    windowMs:
      window === undefined
        ? DEFAULT_CONFIG.matchEnd.windowMs
        : integer('window', window, 1, CAPS.durationSeconds) * 1000,
  };
  return withDefaults(partial);
}

export function parseCliArgs(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): CliOptions {
  const { values } = parseArgs({ args: [...argv], options: OPTIONS, strict: true });
  const username = values['operator-user'] ?? env['OPERATOR_USERNAME'];
  const password = values['operator-password'] ?? env['OPERATOR_PASSWORD'];
  const options: CliOptions = {
    baseUrl: values['base-url'] ?? env['SIM_BASE_URL'] ?? 'http://localhost:8080',
    providerKey: values['provider-key'] ?? env['PROVIDER_API_KEY'] ?? '',
    json: values.json === true,
    config: configFrom(values),
  };
  if (username && password) options.operator = { username, password };
  return options;
}
