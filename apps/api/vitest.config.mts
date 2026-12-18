import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// swc compiles the NestJS decorators and their emitted metadata, which esbuild does not.
export default defineConfig({
  // Tests load the contracts package from source (the "source" export condition), no build needed.
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: { name: 'api', include: ['test/**/*.test.ts'], environment: 'node' },
});
