import React from 'react';
import { SeoFeaturePage } from '../_components/SeoFeaturePage';

export default function QrMenuOrderingPage() {
  return (
    <SeoFeaturePage
      config={{
        badge: 'QR Code Menu Ordering India',
        h1: 'Zero-Login QR Ordering Built For High-Speed Table Turnover',
        subtitle:
          'Guests scan at the table, switch English or Hindi, customize spice/Jain instructions, call a waiter, and split or pay bills directly via UPI.',
        highlights: [
          {
            title: 'Dynamic Verify-Code Anti-Prank Security',
            detail:
              'Choose OPEN scan mode, 2-digit dining table verification code, or PREPAID_FIRST online checkout so fake outside scans never hit your kitchen.',
          },
          {
            title: 'Multi-Round Ordering & Co-Diner Sharing',
            detail:
              'Families and groups on the same table view shared KOT status and add Round 2 desserts or drinks seamlessly.',
          },
        ],
        faqs: [
          {
            q: 'Do guests need to install an app or enter an OTP?',
            a: 'Never. They only enter their name and mobile number when submitting their first round for live order updates and WhatsApp bills.',
          },
        ],
      }}
    />
  );
}
