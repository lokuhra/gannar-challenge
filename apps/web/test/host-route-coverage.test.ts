// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOST_ROUTES, decideHost, parseHostConfig } from '../lib/host-routing';

const APP = join(import.meta.dirname, '..', 'app');
const CADDYFILE = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'infra',
  'prod',
  'caddy',
  'Caddyfile',
);
const config = parseHostConfig({ PLAY_HOST: 'play.test.org', BACKOFFICE_HOST: 'bo.test.org' });
if (config === null) throw new Error('config expected');

const play = (pathname: string): string =>
  decideHost({ host: 'play.test.org', pathname }, config).action;
const backoffice = (pathname: string): string =>
  decideHost({ host: 'bo.test.org', pathname }, config).action;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

const files = walk(APP).map((file) => relative(APP, file).replaceAll('\\', '/'));

/** `(play)/bets/page.tsx` -> `/bets`; route groups vanish, `[id]` becomes a sample value. */
function routeOf(file: string, leaf: string): string {
  const segments = file
    .slice(0, -leaf.length)
    .split('/')
    .filter((part) => part !== '' && !part.startsWith('('))
    .map((part) => (part.startsWith('[') ? 'sample' : part));
  return `/${segments.join('/')}`;
}

const pages = files
  .filter((file) => /(^|\/)page\.tsx$/.test(file))
  .map((file) => routeOf(file, 'page.tsx'));
const apiRoutes = files
  .filter((file) => /(^|\/)route\.ts$/.test(file))
  .map((file) => routeOf(file, 'route.ts'));
const METADATA =
  /^(favicon\.ico|(apple-)?icon\d*\.(svg|png|jpe?g|ico)|(opengraph|twitter)-image\.(png|jpe?g|gif)|manifest\.(json|webmanifest)|robots\.txt|sitemap\.xml)$/;
const metadata = files.filter((file) => METADATA.test(file)).map((file) => `/${file}`);

describe('every page and metadata file is reachable on the host it belongs to (T41f, D916)', () => {
  it('finds the pages and icons it is meant to check', () => {
    expect(pages).toEqual(
      expect.arrayContaining([
        '/',
        '/live',
        '/upcoming',
        '/match/sample',
        '/bets',
        '/responsible-gaming',
        '/backoffice',
      ]),
    );
    expect(metadata).toEqual(
      expect.arrayContaining(['/icon.svg', '/apple-icon.png', '/favicon.ico']),
    );
  });

  it('serves every player page on the play host and refuses it on the back office host', () => {
    const playerPages = pages.filter((route) => !route.startsWith('/backoffice'));
    expect(playerPages.length).toBeGreaterThan(2);
    for (const route of playerPages) {
      expect(play(route), `play host ${route}`).toBe('next');
      expect(backoffice(route), `back office host ${route}`).not.toBe('next');
    }
  });

  it('serves every back office page and the simulator only on the back office host', () => {
    const operatorRoutes = [
      ...pages.filter((route) => route.startsWith('/backoffice')),
      ...apiRoutes.filter((route) => /^\/api\/(backoffice|simulation)/.test(route)),
    ];
    expect(operatorRoutes.length).toBeGreaterThan(5);
    for (const route of operatorRoutes) {
      expect(backoffice(route), `back office host ${route}`).toBe('next');
      expect(play(route), `play host ${route}`).toBe('notFound');
    }
  });

  it('serves every player BFF route on the play host only', () => {
    const player = apiRoutes.filter((route) => /^\/api\/(demo|wallet)\//.test(route));
    expect(player.length).toBeGreaterThan(1);
    for (const route of player) {
      expect(play(route), `play host ${route}`).toBe('next');
      expect(backoffice(route), `back office host ${route}`).toBe('notFound');
    }
  });

  it('serves every Next metadata file on both hosts', () => {
    for (const route of metadata) {
      expect(play(route), `play host ${route}`).toBe('next');
      expect(backoffice(route), `back office host ${route}`).toBe('next');
    }
  });
});

/** The tokens of `@<name> path ...` (or `host ...`) inside the Caddyfile, in order. */
function matcherTokens(caddy: string, name: string, block: 'play' | 'backoffice'): string[] {
  const start = caddy.indexOf(block === 'play' ? 'handle @play {' : 'handle @backoffice {');
  const section = caddy.slice(start);
  const own = section.indexOf(block === 'play' ? 'handle @backoffice {' : 'handle @local {');
  const body = section.slice(0, own);
  const line = body.split('\n').find((text) => text.trim().startsWith(`@${name} path `));
  if (line === undefined) throw new Error(`matcher @${name} not found in the ${block} block`);
  return line.trim().split(/\s+/).slice(2);
}

function sharedTokens(): string[] {
  const line = readFileSync(CADDYFILE, 'utf8')
    .split('\n')
    .find((text) => text.trim().startsWith('@shared path '));
  if (line === undefined) throw new Error('matcher @shared not found');
  return line.trim().split(/\s+/).slice(2);
}

const both = (prefix: string): string[] => [prefix, `${prefix}/*`];

describe('the Caddyfile and host-routing.ts agree on the same path sets (T41f, D916)', () => {
  const caddy = readFileSync(CADDYFILE, 'utf8').replaceAll('\r\n', '\n');
  const shared = [...HOST_ROUTES.sharedExact, '/_next/*'];

  it('blocks on the play host exactly the operator prefixes', () => {
    const tokens = matcherTokens(caddy, 'operator', 'play');
    expect([...tokens].sort()).toEqual(HOST_ROUTES.operatorPrefixes.flatMap(both).sort());
  });

  it('allows on the back office host exactly its own routes and the shared set', () => {
    const web = matcherTokens(caddy, 'web', 'backoffice');
    const simulation = matcherTokens(caddy, 'simulation', 'backoffice');
    const allowedPrefixes = HOST_ROUTES.operatorPrefixes.flatMap(both).sort();
    expect([...web.filter((token) => token !== '/'), ...simulation].sort()).toEqual(
      allowedPrefixes,
    );
    expect(web).toContain('/');
    expect(sharedTokens().sort()).toEqual([...shared].sort());
  });

  it('serves the shared set on both hosts and keeps no allowlist on the play host', () => {
    const playBlock = caddy.slice(
      caddy.indexOf('handle @play {'),
      caddy.indexOf('handle @backoffice {'),
    );
    expect(playBlock).toContain('handle @shared');
    expect(playBlock).not.toMatch(/@web path/);
    expect(playBlock).toMatch(/\n\t\thandle \{\n[^}]*import web_pool/);
  });
});
