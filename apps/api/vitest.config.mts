import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// swc compiles the NestJS decorators and their emitted metadata, which esbuild does not.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: { name: 'api', include: ['test/**/*.test.ts'], environment: 'node' },
});
