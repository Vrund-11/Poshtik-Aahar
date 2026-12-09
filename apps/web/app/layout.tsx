import type { Metadata } from 'next';
import './globals.css';
import RootProviders from './providers';

export const metadata: Metadata = {
  title: 'PostiKK Aaharr — Smart Restaurant QR Ordering, KOT & GST POS',
  description:
    'Zero-app QR ordering, offline billing POS, Hindi/English kitchen display, split GST bills, and CRM retention built for Indian restaurants.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="light">
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#b02f00" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@300..500,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased min-h-screen bg-background text-on-background font-sans selection:bg-primary/15 selection:text-primary">
        <RootProviders>{children}</RootProviders>
      </body>
    </html>
  );
}
