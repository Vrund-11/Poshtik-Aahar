import React from 'react';
import { SeoFeaturePage } from '../_components/SeoFeaturePage';

export default function KotSoftwarePage() {
  return (
    <SeoFeaturePage
      config={{
        badge: 'Restaurant KOT Software & KDS',
        h1: 'Voice-Alert Kitchen Display & Thermal KOT Software',
        subtitle:
          'Stop losing paper slips during dinner rush. Route dine-in rounds and takeaway parcels instantly to your kitchen screen or LAN 9100 thermal printer.',
        highlights: [
          {
            title: 'Spoken Alerts + 10m/15m SLA Escalation',
            detail:
              'KDS announces table numbers out loud and shifts ticket tiles yellow/red when preparation exceeds your SLA.',
          },
          {
            title: 'Clean KOT Void Audit Trail',
            detail:
              'Audited KOT cancellations display clear strike notices on both kitchen display and thermal reprint while automatically restoring BOM recipe stock.',
          },
        ],
        faqs: [
          {
            q: 'Can we run KDS on an Android tablet and still print to a thermal printer?',
            a: 'Yes. Run KDS on any tablet via browser/PWA while printing KOTs automatically via USB kiosk, Bluetooth, or our local LAN print bridge.',
          },
        ],
      }}
    />
  );
}
