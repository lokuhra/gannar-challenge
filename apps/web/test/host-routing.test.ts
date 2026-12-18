import { describe, expect, it } from 'vitest';
import { crossSiteResponse, isCrossSiteRequest } from '../lib/same-origin';
import { crossLinks, decideHost, parseHostConfig } from '../lib/host-routing';

const PLAY = 'gannar.sealwise.org';
const BACKOFFICE = 'gannar-backoffice.sealwise.org';
const config = parseHostConfig({ PLAY_HOST: PLAY, BACKOFFICE_HOST: BACKOFFICE });

function decide(host: string | null, pathname: string): ReturnType<typeof decideHost> {
  if (config === null) throw new Error('config expected');
  return decideHost({ host, pathname }, config);
}

describe('parseHostConfig', () => {
  it('is null (one host, as before) when neither host is set', () => {
    expect(parseHostConfig({})).toBeNull();
    expect(parseHostConfig({ PLAY_HOST: '', BACKOFFICE_HOST: ' ' })).toBeNull();
  });

  it('lowercases and drops the port of each host', () => {
    expect(
      parseHostConfig({ PLAY_HOST: 'Play.Example.org:8443', BACKOFFICE_HOST: 'bo.example.org' }),
    ).toEqual({
      playHost: 'play.example.org',
      backofficeHost: 'bo.example.org',
    });
  });

  it('refuses a half configuration or two equal hosts (fail closed)', () => {
    expect(() => parseHostConfig({ PLAY_HOST: PLAY })).toThrow(/BACKOFFICE_HOST/);
    expect(() => parseHostConfig({ BACKOFFICE_HOST: BACKOFFICE })).toThrow(/PLAY_HOST/);
    expect(() => parseHostConfig({ PLAY_HOST: PLAY, BACKOFFICE_HOST: PLAY })).toThrow(/different/);
  });
});

describe('decideHost on the play host', () => {
  it.each([
    '/',
    '/api/demo/match',
    '/api/player/login',
    '/api/wallet/bet',
    '/api/locale',
    '/_next/static/chunks/a.js',
    '/favicon.ico',
    '/icon.svg',
    '/apple-icon.png',
    '/bets',
    '/responsible-gaming',
    '/health',
    '/ready',
  ])('serves %s', (path) => {
    expect(decide(PLAY, path)).toEqual({ action: 'next' });
  });

  it.each([
    '/backoffice',
    '/backoffice/login',
    '/backoffice/players/p-1',
    '/api/backoffice/rules',
    '/api/simulation',
    '/api/simulation/stream',
    '/backoffice/',
  ])('answers 404 for %s (no redirect, no leak)', (path) => {
    expect(decide(PLAY, path)).toEqual({ action: 'notFound' });
  });
});

describe('decideHost on the play host, unknown paths (D916)', () => {
  it.each(['/api/demo', '/api/wallets', '/other', '/backofficex'])(
    'lets %s through: the deny-list leaves the 404 to the app',
    (path) => {
      expect(decide(PLAY, path)).toEqual({ action: 'next' });
    },
  );
});

describe('decideHost on the back office host', () => {
  it.each([
    '/backoffice',
    '/backoffice/login',
    '/backoffice/players/p-1',
    '/api/backoffice/rules',
    '/api/backoffice/stream',
    '/api/simulation',
    '/api/simulation/stream',
    '/api/locale',
    '/_next/static/chunks/a.js',
    '/favicon.ico',
    '/health',
    '/ready',
  ])('serves %s', (path) => {
    expect(decide(BACKOFFICE, path)).toEqual({ action: 'next' });
  });

  it('redirects / to /backoffice', () => {
    expect(decide(BACKOFFICE, '/')).toEqual({ action: 'redirect', to: '/backoffice' });
  });

  it.each([
    '/api/demo/match',
    '/api/player/login',
    '/api/wallet/bet',
    '/backofficex',
    '/api/simulations',
    '/bets',
    '/responsible-gaming',
  ])('answers 404 for %s', (path) => {
    expect(decide(BACKOFFICE, path)).toEqual({ action: 'notFound' });
  });
});

describe('decideHost on other hosts', () => {
  it('ignores the port and the letter case of the Host header', () => {
    expect(decide('GANNAR.sealwise.org:443', '/')).toEqual({ action: 'next' });
    expect(decide(`${BACKOFFICE}:8080`, '/backoffice')).toEqual({ action: 'next' });
  });

  it('answers 404 for an unknown public host or a missing Host header', () => {
    expect(decide('evil.example.com', '/')).toEqual({ action: 'notFound' });
    expect(decide('evil.example.com', '/backoffice')).toEqual({ action: 'notFound' });
    expect(decide('gannar.sealwise.org.evil.com', '/')).toEqual({ action: 'notFound' });
    expect(decide(null, '/')).toEqual({ action: 'notFound' });
  });

  it('lets loopback and internal service names through (container health checks)', () => {
    expect(decide('127.0.0.1:3000', '/')).toEqual({ action: 'next' });
    expect(decide('localhost:3000', '/')).toEqual({ action: 'next' });
    expect(decide('[::1]:3000', '/')).toEqual({ action: 'next' });
    expect(decide('web-1:3000', '/')).toEqual({ action: 'next' });
  });
});

describe('crossLinks', () => {
  it('has no links on a single host', () => {
    expect(crossLinks({})).toEqual({});
  });

  it('derives https URLs from the hosts', () => {
    expect(crossLinks({ PLAY_HOST: PLAY, BACKOFFICE_HOST: BACKOFFICE })).toEqual({
      playUrl: `https://${PLAY}/`,
      backofficeUrl: `https://${BACKOFFICE}/backoffice`,
    });
  });

  it('takes explicit public URLs over the derived ones', () => {
    expect(
      crossLinks({
        PLAY_HOST: PLAY,
        BACKOFFICE_HOST: BACKOFFICE,
        PLAY_PUBLIC_URL: 'http://localhost:3000/',
        BACKOFFICE_PUBLIC_URL: 'http://localhost:3001',
      }),
    ).toEqual({
      playUrl: 'http://localhost:3000/',
      backofficeUrl: 'http://localhost:3001/backoffice',
    });
  });
});

describe('same-origin check on each host', () => {
  const post = (host: string, origin: string): Request =>
    new Request(`https://${host}/api/wallet/bet`, { method: 'POST', headers: { host, origin } });

  it('accepts a call whose Origin is the host it was addressed to', () => {
    expect(isCrossSiteRequest(post(PLAY, `https://${PLAY}`))).toBe(false);
    expect(isCrossSiteRequest(post(BACKOFFICE, `https://${BACKOFFICE}`))).toBe(false);
  });

  it('refuses the other host as an Origin', () => {
    expect(isCrossSiteRequest(post(PLAY, `https://${BACKOFFICE}`))).toBe(true);
    expect(isCrossSiteRequest(post(BACKOFFICE, `https://${PLAY}`))).toBe(true);
    expect(crossSiteResponse().status).toBe(403);
  });
});
