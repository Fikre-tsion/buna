import type { Metadata, Viewport } from 'next';
import {
  Cormorant_Garamond,
  IBM_Plex_Mono,
  Plus_Jakarta_Sans,
} from 'next/font/google';
import { DataSaverProvider } from '@/components/layout/DataSaverProvider';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';
import './globals.css';

const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal'],
  variable: '--font-cormorant',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const ibmMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-ibm-mono',
  display: 'swap',
});

// Noto Sans Ethiopic (~198 KB WOFF2) is intentionally excluded from the English root layout
// so Addis 3G visitors never download unused Ethiopic glyphs. Mount it in a dedicated
// `app/am/layout.tsx` segment when Amharic v1.1 routes launch (`:lang(am)` CSS headroom stays ready).

export const metadata: Metadata = {
  title: {
    default: 'KaffaFlow — Direct Ethiopian Highland Coffee & EUDR Passports',
    template: '%s · KaffaFlow',
  },
  description:
    'Producer-set FOB Ethiopian specialty coffee lots, Directive 1106/2025 lab cupping sheets, WGS84 EUDR polygon passports, and transparent ETB/USD non-custodial settlement.',
};

export const viewport: Viewport = {
  themeColor: '#F7F3EB',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${cormorant.variable} ${jakarta.variable} ${ibmMono.variable}`}
    >
      <body className="bg-canvas text-ink font-sans antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <DataSaverProvider>
          <SiteHeader />
          <main id="main-content" className="flex-1">
            {children}
          </main>
          <SiteFooter />
        </DataSaverProvider>
      </body>
    </html>
  );
}
