import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';

import './globals.css';
import './ops.css';

const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700'], display: 'swap', variable: '--font-inter' });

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
