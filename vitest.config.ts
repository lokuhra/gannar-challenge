import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'repo', include: ['test/**/*.test.ts', 'loadtest/chaos/**/*.test.ts'] } },
      'apps/*',
      'packages/*',
    ],
  },
});
