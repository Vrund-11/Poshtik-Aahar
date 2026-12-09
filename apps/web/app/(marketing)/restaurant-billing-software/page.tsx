import React from 'react';
import { SeoFeaturePage } from '../_components/SeoFeaturePage';

export default function RestaurantBillingSoftwarePage() {
  return (
    <SeoFeaturePage
      config={{
        badge: 'GST Restaurant Billing Software India',
        h1: 'GST Compliant Billing, Split Payments & Tally-Ready Excel Export',
        subtitle:
          'Generate sequential fiscal-year GST invoices with CGST/SGST breakup, split Cash + UPI + Card payments, and share WhatsApp digital bills.',
        highlights: [
          {
            title: 'Split Tender Settlement + Day-End Z-Report',
            detail:
              'Accept ₹200 Cash + remaining UPI in seconds and reconcile exact shift totals with 1-click Z-Report CSV and 6-sheet Excel export.',
          },
          {
            title: 'Direct 0%-Fee UPI & Prepaid Razorpay Support',
            detail:
              'Print or display scannable dynamic UPI QR codes with exact payable total — zero per-transaction commission.',
          },
        ],
        faqs: [
          {
            q: 'Does PostiKK Aaharr support GSTIN and FSSAI numbers on 58mm/80mm receipts?',
            a: 'Yes. Configure your GSTIN, FSSAI number, and CGST/SGST slabs once inside Owner -> Business Settings.',
          },
        ],
      }}
    />
  );
}
