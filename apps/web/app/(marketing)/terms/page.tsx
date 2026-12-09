import React from 'react';
import { MarketingShell } from '../_components/MarketingShell';

export const metadata = {
  title: 'Terms of Service — PostiKK Aaharr',
  description: 'SaaS terms of service for partner restaurants and diners on PostiKK Aaharr.',
};

export default function TermsPage() {
  return (
    <MarketingShell>
      <article className="max-w-3xl mx-auto px-5 py-12 space-y-6 text-sm text-[#3F342D] leading-relaxed">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#B02F00]">Legal</p>
          <h1 className="text-3xl font-bold text-[#1F1B10] tracking-tight">Terms of Service</h1>
          <p className="text-xs text-[#7C665B]">Last updated: December 9, 2026</p>
        </div>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">1. Software Platform Role</h2>
          <p>
            PostiKK Aaharr provides cloud and offline-capable QR ordering, Counter POS, Kitchen Display, GST invoicing,
            and restaurant CRM software. PostiKK Aaharr is a technology provider and is not a food delivery
            marketplace or payment aggregator.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">2. Merchant of Record &amp; Direct Payments</h2>
          <p>
            Each partner restaurant is the sole merchant of record for all food and beverage orders. Guest UPI and
            online Razorpay payments settle directly into the restaurant&apos;s own bank or Razorpay merchant account.
            PostiKK Aaharr never holds, pools, or deducts commissions from guest food payments.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">3. SaaS Plans &amp; Fair Usage</h2>
          <p>
            Starter Free supports up to 5 active tables indefinitely. Growth plans unlock unlimited tables, branches,
            inventory/BOM, payroll, and analytics. Restaurants are responsible for accuracy of their GSTIN, FSSAI
            registration, tax slabs, and menu pricing.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">4. Governing Law</h2>
          <p>
            These terms are governed by the laws of India, with exclusive jurisdiction in the courts of Ahmedabad,
            Gujarat.
          </p>
        </section>
      </article>
    </MarketingShell>
  );
}
