import React from 'react';
import Link from 'next/link';
import { MarketingShell } from '../_components/MarketingShell';

export default function PricingPage() {
  return (
    <MarketingShell>
      <section className="max-w-6xl mx-auto px-5 py-12 md:py-16 space-y-10">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#B02F00]">
            Transparent Pricing
          </p>
          <h1 className="text-3xl md:text-4xl font-bold text-[#1F1B10] tracking-tight">
            Start free forever. Upgrade when your dining room scales.
          </h1>
          <p className="text-sm text-[#5B4B41]">
            Every restaurant starts with a 30-day Growth trial. No setup fees. 0% order commission.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#5B4B41]">Starter Free</p>
              <p className="text-3xl font-bold text-[#1F1B10] tabular-nums">
                ₹0 <span className="text-sm font-normal text-[#7C665B]">/ forever</span>
              </p>
              <p className="text-xs text-[#5B4B41]">For small cafes, stalls & single-room eateries.</p>
              <ul className="space-y-2 text-xs text-[#5B4B41] pt-2 border-t border-[#F0E7DA]">
                <li>✓ Up to 5 dining tables</li>
                <li>✓ Zero-login QR ordering + Hindi menu</li>
                <li>✓ 0% fee Direct UPI QR codes</li>
                <li>✓ Counter POS + browser bill printing</li>
              </ul>
            </div>
            <Link
              href="/register"
              className="block text-center py-2.5 rounded-lg bg-[#F6F0E4] text-[#1F1B10] hover:bg-[#EDE5D6] font-semibold text-sm transition-colors"
            >
              Start Free Now
            </Link>
          </div>

          <div className="bg-white border-2 border-[#B02F00] rounded-xl p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <span className="inline-block px-2.5 py-0.5 rounded bg-[#FFF1EB] text-[#B02F00] text-[11px] font-semibold">
                Most Popular · Half Legacy Cost
              </span>
              <p className="text-3xl font-bold text-[#B02F00] tabular-nums">
                ₹499 <span className="text-sm font-normal text-[#7C665B]">/ month</span>
              </p>
              <p className="text-xs text-[#5B4B41]">Full Restaurant Operating System with zero hidden add-ons.</p>
              <ul className="space-y-2 text-xs text-[#5B4B41] pt-2 border-t border-[#F0E7DA]">
                <li>✓ Unlimited tables & branches + menu sync</li>
                <li>✓ Split Cash/UPI/Card + WhatsApp GST bills</li>
                <li>✓ Offline Dexie PWA + silent USB/LAN printing</li>
                <li>✓ Happy Hours, Auto Combos, Tiers & Stamp Cards</li>
                <li>✓ Raw Material Inventory + Recipe deduction</li>
                <li>✓ Staff Attendance + Salary slips + Excel export</li>
              </ul>
            </div>
            <Link
              href="/register"
              className="block text-center py-2.5 rounded-lg bg-[#B02F00] text-white hover:bg-[#962800] font-semibold text-sm transition-colors"
            >
              Start 30-Day Free Trial
            </Link>
          </div>

          <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#15803D]">Growth Yearly (Save 17%)</p>
              <p className="text-3xl font-bold text-[#1F1B10] tabular-nums">
                ₹4,999 <span className="text-sm font-normal text-[#7C665B]">/ year</span>
              </p>
              <p className="text-xs text-[#5B4B41]">Effective ₹416/month. Save ₹989 vs monthly.</p>
              <ul className="space-y-2 text-xs text-[#5B4B41] pt-2 border-t border-[#F0E7DA]">
                <li>✓ All Growth Monthly features included</li>
                <li>✓ Multi-branch price sync & 1-click undo</li>
                <li>✓ Background Web Push new-order alerts</li>
                <li>✓ Priority WhatsApp onboarding & printer setup</li>
              </ul>
            </div>
            <Link
              href="/register"
              className="block text-center py-2.5 rounded-lg bg-[#1F1B10] text-white hover:bg-[#343024] font-semibold text-sm transition-colors"
            >
              Claim Annual Offer
            </Link>
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
