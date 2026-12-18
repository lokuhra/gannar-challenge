import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Tests load the contracts package from source (the "source" export condition, D104), no build needed.
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    name: 'web',
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['test/setup.ts'],
  },
});
