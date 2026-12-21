// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Findings of the T40 security review on the production files (infra/prod). Static checks: the running edge
// is checked by scripts/smoke-prod.ts.

const PROD = join(import.meta.dirname, '..', '..', '..', 'infra', 'prod');
const read = (...file: string[]): string =>
  readFileSync(join(PROD, ...file), 'utf8').replaceAll('\r\n', '\n');

const caddy = read('caddy', 'Caddyfile');
const playBlock = caddy.slice(
  caddy.indexOf('handle @play {'),
  caddy.indexOf('handle @backoffice {'),
);

describe('the edge (infra/prod/caddy/Caddyfile)', () => {
  it('answers 404 to the back office API on the player host, the stream included (S5)', () => {
    expect(playBlock).toContain('handle /v1/backoffice* {\n\t\t\trespond 404\n\t\t}');
    expect(playBlock).not.toContain('handle /v1/backoffice/stream');
    // Provider and demo routes stay.
    expect(playBlock).toContain('handle /v1/* {');
  });

  it('serves the frozen contract pages from the API on the player host (T177)', () => {
    expect(playBlock).toContain('@docs path /docs /docs/*');
    expect(playBlock).toContain('handle @docs {');
    expect(playBlock).toContain('handle /openapi.yaml {');
  });

  it('keeps the whole API, back office included, on the internal listener of the BFF (S5)', () => {
    const internal = caddy.slice(caddy.indexOf('http://:8081 {'), caddy.indexOf('(web_pool)'));
    expect(internal).not.toContain('/v1/backoffice');
  });

  it('limits the body of every request to the web replicas to 64KiB (S2)', () => {
    const limit = 'request_body {\n\t\tmax_size 64KiB\n\t}';
    const pool = caddy.slice(
      caddy.indexOf('(web_pool) {'),
      caddy.indexOf(':80 {\n\t# Operational'),
    );
    expect(pool).toContain(limit);
    const simulation = caddy.slice(caddy.indexOf('handle @simulation {'));
    expect(simulation.slice(0, simulation.indexOf('reverse_proxy'))).toContain('max_size 64KiB');
  });
});

describe('the backups (infra/prod/backup/backup.sh)', () => {
  it('writes dumps readable by the backup user only (S9)', () => {
    const script = read('backup', 'backup.sh');
    expect(script).toMatch(/^umask 077$/m);
    expect(script.indexOf('umask 077')).toBeLessThan(script.indexOf('pg_dump'));
  });
});
