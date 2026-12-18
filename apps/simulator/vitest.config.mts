import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Tests load the contracts package from source (the "source" export condition, D104), no build needed.
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  test: { name: 'simulator', include: ['test/**/*.test.ts'], environment: 'node' },
});
