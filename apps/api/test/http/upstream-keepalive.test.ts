import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createFastifyAdapter } from '../../src/create-app';

// T173: the proxy must drop an idle upstream connection before the API closes it, or it can send a
// request into a closing socket.
const CADDYFILES = ['dev/Caddyfile.stack', 'prod/caddy/Caddyfile'];

const read = (file: string): string =>
  readFileSync(fileURLToPath(new URL(`../../../../infra/${file}`, import.meta.url)), 'utf8');

describe.each(CADDYFILES)('%s', (file) => {
  it('keeps idle API connections for less time than the API does', () => {
    const apiKeepAliveMs = createFastifyAdapter().getInstance().server.keepAliveTimeout;
    const seconds = [...read(file).matchAll(/^\s*keepalive (\d+)s$/gm)].map((m) => Number(m[1]));

    expect(seconds).not.toHaveLength(0);
    for (const value of seconds) expect(value * 1000).toBeLessThan(apiKeepAliveMs);
  });

  it('keeps enough idle connections for a burst', () => {
    expect(read(file)).toMatch(/^\s*keepalive_idle_conns_per_host 256$/m);
  });
});
