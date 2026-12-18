import { BACKOFFICE_PATH } from './constants';

/**
 * Two hostnames, one deployment (T41a, D914). The player front lives on PLAY_HOST, the back office and the
 * simulator on BACKOFFICE_HOST; a route of the other host answers 404. With neither variable set there is one
 * host and nothing is restricted (dev, the T14 stack, the e2e). Caddy enforces the same split in production.
 */
export interface HostConfig {
  playHost: string;
  backofficeHost: string;
}

export type HostDecision =
  { action: 'next' } | { action: 'notFound' } | { action: 'redirect'; to: string };

type Env = Record<string, string | undefined>;

/** Lowercased host name without the port (`[::1]:3000` keeps its brackets). */
function hostName(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith('[')) return trimmed.slice(0, trimmed.indexOf(']') + 1);
  const colon = trimmed.indexOf(':');
  return colon < 0 ? trimmed : trimmed.slice(0, colon);
}

function read(env: Env, name: string): string {
  return hostName(env[name] ?? '');
}

/** `null` = single host. A half configuration, or the same host twice, throws: the split fails closed. */
export function parseHostConfig(env: Env): HostConfig | null {
  const playHost = read(env, 'PLAY_HOST');
  const backofficeHost = read(env, 'BACKOFFICE_HOST');
  if (playHost === '' && backofficeHost === '') return null;
  if (playHost === '') throw new Error('PLAY_HOST is required when BACKOFFICE_HOST is set');
  if (backofficeHost === '') throw new Error('BACKOFFICE_HOST is required when PLAY_HOST is set');
  if (playHost === backofficeHost) {
    throw new Error('PLAY_HOST and BACKOFFICE_HOST must be different');
  }
  return { playHost, backofficeHost };
}

let cachedConfig: { key: string; value: HostConfig | null } | undefined;

/** Reads `process.env` (cached per value pair, so a proxy call costs a string compare). */
export function getHostConfig(env: Env = process.env): HostConfig | null {
  const key = `${env['PLAY_HOST'] ?? ''}|${env['BACKOFFICE_HOST'] ?? ''}`;
  if (cachedConfig?.key !== key) cachedConfig = { key, value: parseHostConfig(env) };
  return cachedConfig.value;
}

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * The one list both layers are built from (T41f, D916); a test parses the Caddyfile and checks it says the same.
 * Play host: a deny-list. It serves everything except the operator surface, so a new player page or Next
 * metadata file is reachable without touching a list (the 404s of T41f came from an allowlist nobody updated).
 * Back office host: an allowlist (operator prefixes, `/`, the shared set), because it fails closed.
 */
export const HOST_ROUTES = {
  /** The operator surface: back office pages, its BFF, the simulator. Only on the back office host. */
  operatorPrefixes: [BACKOFFICE_PATH, '/api/backoffice', '/api/simulation'],
  /** Served on both hosts by the web app (`/_next/*` too): icons and the locale cookie. */
  sharedExact: ['/api/locale', '/favicon.ico', '/icon.svg', '/apple-icon.png'],
  /** Probes: Caddy answers them from the API; the app lets them through on both hosts. */
  probes: ['/health', '/ready'],
} as const;

const SHARED_EXACT = new Set<string>([...HOST_ROUTES.sharedExact, ...HOST_ROUTES.probes]);

function isShared(pathname: string): boolean {
  return SHARED_EXACT.has(pathname) || pathname.startsWith('/_next/');
}

function isOperatorRoute(pathname: string): boolean {
  return HOST_ROUTES.operatorPrefixes.some((prefix) => under(pathname, prefix));
}

function isPlayRoute(pathname: string): boolean {
  return !isOperatorRoute(pathname);
}

function isBackofficeRoute(pathname: string): boolean {
  return isOperatorRoute(pathname) || isShared(pathname);
}

/** Loopback and internal service names (`web-1`): container health checks, never a public name. */
function isInternalHost(host: string): boolean {
  return host === 'localhost' || host === '[::1]' || host.startsWith('127.') || !host.includes('.');
}

export function decideHost(
  input: { host: string | null; pathname: string },
  config: HostConfig,
): HostDecision {
  const host = hostName(input.host ?? '');
  const { pathname } = input;
  if (host === config.playHost) {
    return isPlayRoute(pathname) ? { action: 'next' } : { action: 'notFound' };
  }
  if (host === config.backofficeHost) {
    if (pathname === '/') return { action: 'redirect', to: BACKOFFICE_PATH };
    return isBackofficeRoute(pathname) ? { action: 'next' } : { action: 'notFound' };
  }
  return host !== '' && isInternalHost(host) ? { action: 'next' } : { action: 'notFound' };
}

export interface CrossLinks {
  playUrl?: string;
  backofficeUrl?: string;
}

function origin(env: Env, urlName: string, host: string): string {
  const explicit = (env[urlName] ?? '').trim();
  return new URL(explicit === '' ? `https://${host}` : explicit).origin;
}

/**
 * Where the "Play" and "Back office" navigation entries point when the two live on different hosts;
 * empty on a single host (relative links). `*_PUBLIC_URL` overrides the `https://<host>` default.
 */
export function crossLinks(env: Env = process.env): CrossLinks {
  const config = parseHostConfig(env);
  if (config === null) return {};
  return {
    playUrl: `${origin(env, 'PLAY_PUBLIC_URL', config.playHost)}/`,
    backofficeUrl: `${origin(env, 'BACKOFFICE_PUBLIC_URL', config.backofficeHost)}${BACKOFFICE_PATH}`,
  };
}
