import React from 'react';
import { SeoFeaturePage } from '../_components/SeoFeaturePage';

export default function FeaturesPage() {
  return (
    <SeoFeaturePage
      config={{
        badge: 'Complete Platform Overview',
        h1: 'Every Tool Your Restaurant Needs — Zero Bloated Add-Ons',
        subtitle:
          'QR Code Dine-In Ordering, Offline Counter POS, Bilingual Kitchen Display, GST Billing, Inventory Recipes, and WhatsApp Customer Retention in one fast web OS.',
        highlights: [
          {
            title: 'Guest QR Ordering (0% App Friction)',
            detail:
              'Guests scan and order in English or हिंदी without downloading an app or creating an account. Supports multi-round ordering, spice preferences, Jain tags, and table transfers.',
          },
          {
            title: 'Local-First Counter POS',
            detail:
              'Cached menu and table map keep running in IndexedDB when restaurant internet drops. Queued orders sync idempotently on reconnect with zero duplicates.',
          },
          {
            title: 'Kitchen Display + Silent ESC/POS',
            detail:
              'Audio chime + browser voice alerts announce incoming KOTs with live 10m/15m SLA timers. Print to 58mm/80mm USB, Bluetooth, or Kitchen LAN :9100.',
          },
          {
            title: 'CRM, Inventory & Staff Payroll',
            detail:
              'Automatic Happy Hours, Silver/Gold/Platinum member discounts, Digital Stamp Cards, BOM ingredient auto-deduction, tomorrow prep forecast, and salary slips.',
          },
        ],
        faqs: [
          {
            q: 'Does PostiKK Aaharr work on existing Windows/Android devices?',
            a: 'Yes. Any browser on Android tablets, Counter PCs, or phones works immediately as an installable PWA.',
          },
          {
            q: 'Are there any commissions on QR orders?',
            a: 'No. Direct counter and Direct UPI QR flows carry 0% order commission.',
          },
        ],
      }}
    />
  );
}
