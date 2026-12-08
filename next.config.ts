import type { NextConfig } from 'next';

/**
 * Console build config.
 *
 * Image optimisation is deliberately left off. This console renders tables and
 * status, never photographs, so there is nothing to optimise -- and leaving it
 * configured would imply the `sharp` image pipeline is in use when no code path
 * here can reach it.
 */
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // A check build can go to its own folder (NEXT_DIST_DIR) so it never
  // overwrites the .next a running dev server is serving from. Vercel leaves
  // it unset and builds to .next as usual.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),

  // Old console URLs keep working: each one goes to the page that replaced it.
  async redirects() {
    return [
      { source: '/refunds', destination: '/issues', permanent: false },
      { source: '/money', destination: '/issues', permanent: false },
      { source: '/revenue', destination: '/finance', permanent: false },
      { source: '/withdrawals', destination: '/withdraw', permanent: false },
      { source: '/accounts', destination: '/people', permanent: false },
      { source: '/reports', destination: '/listings-review?tab=reported', permanent: false },
      { source: '/data-health', destination: '/health', permanent: false },
      { source: '/listing-funnel', destination: '/growth', permanent: false },
    ];
  },

  async headers() {
    return [
      {
        // Operations data must never be cached by a proxy or a browser, and a
        // console that releases escrow should not be embeddable anywhere.
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
        ],
      },
    ];
  },
};

export default nextConfig;
