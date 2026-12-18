import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// swc compiles the NestJS decorators and their emitted metadata, which esbuild does not.
export default defineConfig({
  // Tests load the contracts package from source (the "source" export condition), no build needed.
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    name: 'api',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/db/global-setup.ts'],
    // The pricing budget protects a server; tests that scan the catalogue must not run into it.
    setupFiles: ['test/setup-live-budget.ts'],
    // Every file gets its own database and pools (up to 60 connections for the HTTP storms); on a
    // 16-core host, unbounded parallel files exceeded the dev Postgres max_connections (200) and
    // failed with "too many clients" (D109).
    maxWorkers: 6,
  },
});
