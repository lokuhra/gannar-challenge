import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../src/config/app-config';
import { backofficePoolOptions, playerPoolOptions } from '../../src/database/database.service';

// T173b: the player pool never closes an idle connection, so a half-open one (a network drop with no
// FIN) must be found by TCP keepalive and not by the first request that uses it.
const config = loadAppConfig({
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  DB_POOL_MAX: '8',
});

describe('pool options the app builds (D187)', () => {
  it('keeps the player pool open when idle and probes it with TCP keepalive', () => {
    const options = playerPoolOptions(config);
    expect(options).toMatchObject({
      max: 8,
      idleTimeoutMillis: 0,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });
  });

  it('probes the back-office pool too', () => {
    expect(backofficePoolOptions(config)).toMatchObject({
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });
  });
});
