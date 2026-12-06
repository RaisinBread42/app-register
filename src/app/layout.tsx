import type {Metadata} from 'next';
import {Inter} from 'next/font/google';
import {PRODUCT_NAME, PRODUCT_TAGLINE} from '@/lib/constants';
import {Providers} from './providers';
import './globals.css';

/** [115] Inter throughout (Figma); the Obsidian theme reads it through this CSS variable. */
const inter = Inter({subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-inter', display: 'swap'});

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: PRODUCT_TAGLINE,
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
