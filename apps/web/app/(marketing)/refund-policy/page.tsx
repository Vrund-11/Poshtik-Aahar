import React from 'react';
import { MarketingShell } from '../_components/MarketingShell';

export const metadata = {
  title: 'Refund & Cancellation Policy — PostiKK Aaharr',
  description: 'SaaS subscription refund and food order cancellation terms for PostiKK Aaharr.',
};

export default function RefundPolicyPage() {
  return (
    <MarketingShell>
      <article className="max-w-3xl mx-auto px-5 py-12 space-y-6 text-sm text-[#3F342D] leading-relaxed">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#B02F00]">Legal</p>
          <h1 className="text-3xl font-bold text-[#1F1B10] tracking-tight">Refund &amp; Cancellation Policy</h1>
          <p className="text-xs text-[#7C665B]">Last updated: December 9, 2026</p>
        </div>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">1. SaaS Subscription Cancellations</h2>
          <p>
            Partner restaurants may cancel renewal of their Growth Monthly or Growth Yearly subscription at any time.
            Access continues until the end of the current paid billing cycle, after which the outlet gracefully moves
            to the Starter Free tier without losing historical GST bills or customer records.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">2. SaaS Subscription Refunds</h2>
          <p>
            Because every new outlet starts with a 30-day Growth trial at zero cost, subscription charges are generally
            non-refundable once activated. Duplicate charges or verified billing errors are refunded within 5–7
            business days to the original payment method upon contacting{' '}
            <a href="mailto:support@postikkaaharr.in" className="text-[#B02F00] font-semibold underline">
              support@postikkaaharr.in
            </a>
            .
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#1F1B10]">3. Diner Food Order Refunds</h2>
          <p>
            All dine-in and takeaway food payments go directly to the partner restaurant&apos;s own UPI or Razorpay
            account. Foodmart does not initiate or process diner food-order refunds. Contact the respective restaurant
            directly about cancellations, voided items, or refund requests; the restaurant handles and decides those
            requests under its own policy and payment-provider process.
          </p>
        </section>
      </article>
    </MarketingShell>
  );
}
