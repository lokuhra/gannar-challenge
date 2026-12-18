import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'loadtest-k6', include: ['test/**/*.test.ts'], environment: 'node' },
});
