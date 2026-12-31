import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';

import './ops.css';

/**
 * Inter, shipped with the console (SIL Open Font License, src/app/fonts/OFL.txt).
 * It used to be fetched from Google Fonts at build time; Google now serves font
 * links without a file extension and next/font/google crashed the Vercel build
 * ("Cannot read properties of null (reading '1')", 31 Dec 2026). Local files
 * cannot break that way.
 */
const inter = localFont({
  src: [
    { path: './fonts/Inter_400Regular.ttf', weight: '400', style: 'normal' },
    { path: './fonts/Inter_500Medium.ttf', weight: '500', style: 'normal' },
    { path: './fonts/Inter_600SemiBold.ttf', weight: '600', style: 'normal' },
    { path: './fonts/Inter_700Bold.ttf', weight: '700', style: 'normal' },
  ],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'E-Space Operations',
  description: 'Verifications, refunds, payouts, finance and listings for E-Space.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'E-Space Ops', statusBarStyle: 'black' },
};

export const viewport: Viewport = { themeColor: '#000000', width: 'device-width', initialScale: 1 };

/** Pure black, dark only. data-theme keeps the few legacy pages dark too. */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" className={inter.variable}>
      <body className="ops" style={{ fontFamily: 'var(--font-inter), Inter, system-ui, sans-serif' }}>
        {children}
        <script
          dangerouslySetInnerHTML={{
            __html: "if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}",
          }}
        />
      </body>
    </html>
  );
}
