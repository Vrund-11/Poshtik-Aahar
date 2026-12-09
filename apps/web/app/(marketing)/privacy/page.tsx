import React from 'react';
import { MarketingShell } from '../_components/MarketingShell';

export const metadata = {
  title: 'Privacy Policy — PostiKK Aaharr',
  description: 'DPDP Act aligned privacy policy for diners and partner restaurants using PostiKK Aaharr.',
};

export default function PrivacyPolicyPage() {
  return (
    <MarketingShell>
      <article className="max-w-3xl mx-auto px-5 py-12 space-y-6 text-sm text-[#3F342D] leading-relaxed">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#B02F00]">Legal &amp; DPDP Act Compliance</p>
          <h1 className="text-3xl font-bold text-[#1F1B10] tracking-tight">Privacy Policy</h1>
          <p className="text-xs text-[#7C665B]">Last updated: December 9, 2026</p>
        </div>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">1. Data We Collect</h2>
          <p>
            When diners scan a QR table menu or place a takeaway order on PostiKK Aaharr, we collect only the name and
            10-digit mobile number voluntarily provided at checkout for order updates, digital GST bills, and
            restaurant loyalty rewards. For restaurant partners, we store business profile details, FSSAI/GSTIN numbers,
            staff accounts, and encrypted merchant Razorpay credentials.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">2. Purpose &amp; Zero-Spam Commitment</h2>
          <p>
            Diner contact details are processed strictly on behalf of the outlet where the order is placed—to send
            order status updates, GST invoices, and earned reward codes. We never sell personal data to third-party
            brokers or cross-brand ad networks.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">3. Security &amp; Encryption</h2>
          <p>
            Authentication sessions use HttpOnly Secure cookies, passwords use bcrypt with server-side pepper, and
            partner payment secrets are encrypted at rest with AES-256-GCM.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">4. Your Rights Under India&apos;s DPDP Act</h2>
          <p>
            Registered diners may export their personal data (<code>GET /api/v1/loyalty/me/export</code>) or request
            account erasure and anonymization (<code>DELETE /api/v1/loyalty/me</code>) at any time. Statutory GST
            invoice totals remain retained in anonymized form solely as required by Indian tax law.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">5. Grievance Officer</h2>
          <p>
            For privacy or data deletion inquiries, contact{' '}
            <a href="mailto:support@postikkaaharr.in" className="text-[#B02F00] font-semibold underline">
              support@postikkaaharr.in
            </a>
            .
          </p>
        </section>
      </article>
    </MarketingShell>
  );
}
