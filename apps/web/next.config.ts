import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['contracts', 'i18n', 'simulator', 'ui'],
  serverExternalPackages: ['undici'],
  // The web build reads contracts from source (ESM). Its compiled dist is CommonJS, which pulled a second,
  // unshaken copy of zod with every locale into the browser (T179).
  // Next's polyfills for old browsers give way to the one the supported browsers can lack (T182, D955).
  turbopack: {
    resolveAlias: {
      contracts: '../../packages/contracts/src/index.ts',
      '../build/polyfills/polyfill-module': './lib/polyfills.ts',
    },
  },
  // The one stylesheet travels in the HTML, so the first paint waits for no second request (T179). The CSP
  // already allows inline styles.
  experimental: { inlineCss: true },
  // The production build type-checks the app only; tests and e2e are checked by `pnpm typecheck` (tsconfig.json).
  typescript: { tsconfigPath: 'tsconfig.build.json' },
};

export default withNextIntl(nextConfig);
