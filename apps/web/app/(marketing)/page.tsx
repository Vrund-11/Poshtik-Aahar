'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { MarketingShell } from './_components/MarketingShell';
import { Badge, Button } from '@/components/ui';

interface LiveOutlet {
  id: string;
  name: string;
  cuisineType?: string;
  status: string;
  logoUrl?: string;
  photos?: Array<{ url: string }>;
  branches?: Array<{ id: string; name: string; address?: string }>;
  rating?: string | null;
  orderCount?: number;
}

const WORKFLOW_MODES = [
  {
    id: 'guest',
    label: 'Guest QR Ordering',
    headline: 'Scan Menu -> 2-Field Order -> Direct 0% UPI',
    summary:
      'Diners open your menu in the mobile browser with zero app install, toggle English/हिंदी, place multi-round orders, and pay your counter UPI directly.',
    points: [
      'Mode B 2-digit verify code prevents fake outside QR scans.',
      'Veg / Spicy / Jain modifiers + live round tracking.',
      'Instant CGST + SGST receipt and WhatsApp invoice share.',
    ],
  },
  {
    id: 'pos',
    label: 'Offline Counter POS',
    headline: 'Keep Billing Even When Cafe Wi-Fi Drops',
    summary:
      'Menu and floor map stay cached in browser IndexedDB so walk-in parcels and running table KOTs queue safely offline and sync automatically.',
    points: [
      'Walk-in takeaway + table-side additions with zero double submits.',
      'Quick split payments across Cash, UPI, and Card.',
      '58mm / 80mm thermal printing over USB, Bluetooth, or LAN.',
    ],
  },
  {
    id: 'kds',
    label: 'Kitchen KDS + Voice',
    headline: 'Bilingual KOT Alerts Chefs Never Miss',
    summary:
      'Three-column live board escalates waiting tickets at 10 and 15 minutes with optional Hindi/English spoken table announcements.',
    points: [
      'Automatic chime + Web Speech alert on new incoming KOT.',
      'Clear Round 2 badges and voided KOT strike-through tracking.',
      'One-tap status updates sync immediately to guest tracking.',
    ],
  },
  {
    id: 'growth',
    label: 'CRM, ERP & Payroll',
    headline: 'Repeat Diners, Recipe Stock & Staff Payroll',
    summary:
      'Run happy hours, auto-deduct raw ingredients from sold dishes, forecast tomorrow’s prep, and settle staff attendance slips cleanly.',
    points: [
      '60-day co-occurrence combo builder & loyalty tier rewards.',
      'BOM recipe deduction + low-stock procurement alerts.',
      'Daily attendance (P / 1/2 / A) with monthly salary summary.',
    ],
  },
] as const;

export default function LandingPage() {
  const [activeTab, setActiveTab] = useState<string>(WORKFLOW_MODES[0].id);
  const [outlets, setOutlets] = useState<LiveOutlet[]>([]);
  const current = WORKFLOW_MODES.find((t) => t.id === activeTab) || WORKFLOW_MODES[0];

  useEffect(() => {
    api
      .get<any>('/api/v1/restaurants')
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) {
          setOutlets(res.data.slice(0, 3));
        }
      })
      .catch(() => {});
  }, []);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'PostiKK Aaharr Restaurant OS',
    operatingSystem: 'Web, Android PWA, Windows, macOS',
    applicationCategory: 'BusinessApplication',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'INR',
    },
  };

  return (
    <MarketingShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* Hero Section */}
      <section className="max-w-6xl mx-auto px-5 pt-10 pb-12 md:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 space-y-5">
          <Badge tone="primary">0% Commission · Direct UPI · Offline POS</Badge>
          <h1 className="text-3xl md:text-5xl font-bold tracking-tight leading-[1.1] text-[#1F1B10]">
            Run your restaurant on one calm screen. Go live in 60 seconds.
          </h1>
          <p className="text-base text-[#5B4B41] leading-relaxed max-w-xl">
            Zero-login QR ordering, offline Counter POS, bilingual Kitchen Display, split GST
            billing, recipe stock deduction, and guest CRM in one fast web OS.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Button href="/register" size="lg">
              Register Free (Up to 5 Tables Forever)
            </Button>
            <Button href="/pricing" variant="outline" size="lg">
              Compare Plans (₹499/mo Growth)
            </Button>
          </div>
          <p className="text-xs text-[#7C665B]">
            Starts with a 30-day Growth trial · Free forever plan up to 5 tables · No card required.
          </p>
        </div>

        {/* Live Product App-Frame Preview (taste-skill cards.md) */}
        <div className="lg:col-span-6">
          <div className="bg-[#F6F0E4] border border-[#E7DDD0] rounded-2xl p-3 sm:p-4">
            <div className="bg-white border border-[#E7DDD0] rounded-xl overflow-hidden shadow-sm">
              <div className="px-4 py-2.5 bg-[#FBF7EF] border-b border-[#E7DDD0] flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#B02F00]" />
                  <span className="font-semibold text-[#1F1B10]">PostiKK Aaharr Floor & KOT Desk</span>
                </div>
                <span className="font-mono text-[11px] text-[#7C665B]">0% Gateway Fee</span>
              </div>

              <div className="p-4 grid grid-cols-1 sm:grid-cols-12 gap-3.5 text-xs">
                {/* Floor Tiles Preview */}
                <div className="sm:col-span-7 space-y-2">
                  <p className="text-[11px] font-semibold text-[#7C665B] uppercase tracking-wider">
                    Floor Status Flow
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { code: 'T-01', state: 'Free', rail: 'border-l-[#15803D]', pill: 'bg-emerald-50 text-emerald-700' },
                      { code: 'T-02', state: 'Seated', rail: 'border-l-[#1D4ED8]', pill: 'bg-blue-50 text-blue-700' },
                      { code: 'T-03', state: 'Preparing', rail: 'border-l-[#B02F00]', pill: 'bg-[#FFF1EB] text-[#B02F00]' },
                      { code: 'T-04', state: 'Ready', rail: 'border-l-[#15803D]', pill: 'bg-emerald-50 text-emerald-700' },
                      { code: 'T-05', state: 'Bill Req', rail: 'border-l-[#B91C1C]', pill: 'bg-red-50 text-red-700' },
                      { code: 'T-06', state: 'Free', rail: 'border-l-[#15803D]', pill: 'bg-emerald-50 text-emerald-700' },
                    ].map((tile) => (
                      <div
                        key={tile.code}
                        className={`p-2 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] border-l-4 ${tile.rail}`}
                      >
                        <p className="font-mono font-bold text-[#1F1B10] text-xs">{tile.code}</p>
                        <span className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${tile.pill}`}>
                          {tile.state}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Settlement Summary Card */}
                <div className="sm:col-span-5 bg-[#FCF9F3] border border-[#E7DDD0] rounded-lg p-3 flex flex-col justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-[#7C665B]">GST & Split Checkout</p>
                    <p className="font-semibold text-[#1F1B10] mt-1">CGST 2.5% + SGST 2.5%</p>
                    <p className="text-[11px] text-[#5B4B41] mt-1">
                      Cash + UPI direct settlement with WhatsApp bill link.
                    </p>
                  </div>
                  <div className="pt-2 border-t border-[#E7DDD0] flex items-center justify-between text-[11px]">
                    <span className="text-[#5B4B41]">Thermal Print</span>
                    <span className="font-mono font-semibold text-[#B02F00]">58/80mm LAN</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Product Capabilities */}
      <section className="max-w-6xl mx-auto px-5 pb-12">
        <div className="fm-card p-5 md:p-7 space-y-6">
          <div className="flex flex-wrap gap-2 border-b border-[#EFE7DA] pb-4">
            {WORKFLOW_MODES.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`fm-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                  activeTab === tab.id
                    ? 'bg-[#B02F00] text-white'
                    : 'bg-[#FBF7EF] text-[#5B4B41] border border-[#E7DDD0] hover:text-[#1F1B10]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-7 space-y-3">
              <h2 className="text-xl font-bold text-[#1F1B10] tracking-tight">{current.headline}</h2>
              <p className="text-sm text-[#5B4B41] leading-relaxed">{current.summary}</p>
              <ul className="space-y-2 pt-1 text-sm text-[#1F1B10]">
                {current.points.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="material-symbols-outlined text-[#B02F00] text-[18px] mt-0.5">
                      check_circle
                    </span>
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="md:col-span-5 bg-[#FBF7EF] border border-[#E7DDD0] rounded-xl p-4 space-y-3 text-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7C665B]">
                Live Portal Shortcuts
              </p>
              <div className="grid grid-cols-1 gap-2">
                <Link
                  href="/discover"
                  className="bg-white border border-[#E7DDD0] hover:border-[#B02F00] rounded-lg px-3.5 py-2.5 flex items-center justify-between transition-colors"
                >
                  <span className="font-semibold text-[#1F1B10]">Guest Discover & Ordering</span>
                  <span className="material-symbols-outlined text-[16px] text-[#B02F00]">arrow_forward</span>
                </Link>
                <Link
                  href="/login"
                  className="bg-white border border-[#E7DDD0] hover:border-[#B02F00] rounded-lg px-3.5 py-2.5 flex items-center justify-between transition-colors"
                >
                  <span className="font-semibold text-[#1F1B10]">Owner, Manager, POS & KDS Login</span>
                  <span className="material-symbols-outlined text-[16px] text-[#B02F00]">arrow_forward</span>
                </Link>
                <Link
                  href="/admin/login"
                  className="bg-white border border-[#E7DDD0] hover:border-[#B02F00] rounded-lg px-3.5 py-2.5 flex items-center justify-between transition-colors"
                >
                  <span className="font-semibold text-[#1F1B10]">Platform Super Admin</span>
                  <span className="material-symbols-outlined text-[16px] text-[#B02F00]">arrow_forward</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live DB Partner Venues Showcase */}
      {outlets.length > 0 && (
        <section className="max-w-6xl mx-auto px-5 pb-16 space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-[#1F1B10] tracking-tight">
                Live Restaurants on PostiKK Aaharr
              </h2>
              <p className="text-xs text-[#5B4B41]">
                Real partner outlets currently accepting QR dine-in and takeaway orders.
              </p>
            </div>
            <Link href="/discover" className="text-xs font-semibold text-[#B02F00] hover:underline">
              Explore All →
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {outlets.map((res) => {
              const photo = res.photos?.[0]?.url || res.logoUrl;
              return (
                <Link
                  key={res.id}
                  href={`/restaurant/${res.id}`}
                  className="fm-card-interactive overflow-hidden flex flex-col group"
                >
                  {photo && (
                    <div className="aspect-[16/9] w-full bg-[#F6F0E4] overflow-hidden">
                      <img
                        src={photo}
                        alt={res.name}
                        className="w-full h-full object-cover fm-img-zoom"
                      />
                    </div>
                  )}
                  <div className="p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#1F1B10] group-hover:text-[#B02F00] truncate">
                        {res.name}
                      </h3>
                      {res.rating && (
                        <span className="text-xs font-semibold text-[#5B4B41] tabular-nums shrink-0">
                          ★ {res.rating}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#7C665B] truncate">
                      {res.cuisineType || 'Dining'} · {res.branches?.[0]?.name || 'Active Outlet'}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </MarketingShell>
  );
}
