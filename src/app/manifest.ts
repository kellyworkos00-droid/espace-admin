import type { MetadataRoute } from 'next';

/** Installable on a phone (PWA). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'E-Space Operations',
    short_name: 'E-Space Ops',
    description: 'Verifications, refunds, payouts and finance for E-Space.',
    start_url: '/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [{ src: '/icon.png', sizes: 'any', type: 'image/png', purpose: 'any' }],
  };
}
