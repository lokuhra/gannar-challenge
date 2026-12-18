import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['contracts', 'i18n', 'simulator', 'ui'],
  serverExternalPackages: ['undici'],
  // The production build type-checks the app only; tests and e2e are checked by `pnpm typecheck` (tsconfig.json).
  typescript: { tsconfigPath: 'tsconfig.build.json' },
};

export default withNextIntl(nextConfig);
