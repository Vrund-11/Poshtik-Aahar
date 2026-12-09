'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { Badge, PageHeader, StatCard, formatInr } from '@/components/ui';

interface AnalyticsData {
  totalRestaurants: number;
  activeRestaurants: number;
  totalCustomers: number;
  totalActiveSessions: number;
  totalOrdersToday?: number;
  todayGmv?: number;
  totalOrdersAllTime?: number;
  openComplaints?: number;
  planBreakdown?: Record<string, number>;
  estimatedMrr?: number;
  saasRevenueTotal?: number;
  paidInvoicesCount?: number;
}

export default function AdminAnalytics() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const [analyticsRes, restaurantsRes]: any = await Promise.all([
          api.get('/api/v1/admin/analytics'),
          api.get('/api/v1/admin/restaurants'),
        ]);
        if (analyticsRes.success && analyticsRes.data) setData(analyticsRes.data);
        if (restaurantsRes.success && restaurantsRes.data) setRestaurants(restaurantsRes.data);
      } catch (e) {
        console.error('Failed to load analytics details:', e);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 bg-[#EFE7D8] rounded-lg w-56" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-[#EFE7D8] rounded-xl" />
          ))}
        </div>
        <div className="h-64 bg-[#EFE7D8] rounded-xl" />
      </div>
    );
  }

  const totalOutlets = data?.totalRestaurants ?? restaurants.length;
  const planEntries = [
    { key: 'GROWTH', label: 'Growth (₹499/mo)', color: 'bg-[#B02F00]', count: data?.planBreakdown?.GROWTH ?? 0 },
    { key: 'BASIC', label: 'Basic / Free', color: 'bg-[#15803D]', count: data?.planBreakdown?.BASIC ?? 0 },
    { key: 'TRIAL', label: '30-Day Trial', color: 'bg-[#1D4ED8]', count: data?.planBreakdown?.TRIAL ?? 0 },
    { key: 'SUSPENDED', label: 'Suspended', color: 'bg-[#7C665B]', count: data?.planBreakdown?.SUSPENDED ?? 0 },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform Telemetry"
        title="Platform Analytics"
        subtitle="Live network GMV, table sessions, open guest tickets, and plan distribution."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Platform GMV Today"
          value={formatInr(data?.todayGmv ?? 0)}
          icon="payments"
          valueClassName="text-[#15803D]"
          hint={`${data?.totalOrdersToday ?? 0} orders settled/running today`}
        />
        <StatCard
          label="Active Venues"
          value={`${data?.activeRestaurants ?? 0}/${totalOutlets}`}
          icon="storefront"
          hint="Live & trial partner outlets"
        />
        <StatCard
          label="Registered Diners"
          value={data?.totalCustomers ?? 0}
          icon="group"
          hint={`${data?.totalOrdersAllTime ?? 0} total orders recorded`}
        />
        <StatCard
          label="Live Table Sessions"
          value={data?.totalActiveSessions ?? 0}
          icon="table_restaurant"
          valueClassName="text-[#B02F00]"
          hint={`MRR: ${formatInr(data?.estimatedMrr ?? 0)} · ${data?.paidInvoicesCount ?? 0} SaaS invoices`}
        />
      </div>

      {/* Plan Distribution Visual */}
      <div className="fm-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#1F1B10]">Subscription Mix</h2>
            <p className="text-xs text-[#7C665B]">Real outlet count per billing tier</p>
          </div>
          <Link href="/admin/settings/plans" className="text-xs font-semibold text-[#B02F00] hover:underline">
            View Plan Rules →
          </Link>
        </div>

        <div className="h-3 w-full rounded-full bg-[#F6F0E4] overflow-hidden flex">
          {planEntries.map((p) => {
            const pct = totalOutlets > 0 ? (p.count / totalOutlets) * 100 : 0;
            if (pct === 0) return null;
            return (
              <div
                key={p.key}
                className={`${p.color} h-full`}
                style={{ width: `${pct}%` }}
                title={`${p.label}: ${p.count}`}
              />
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          {planEntries.map((p) => (
            <div key={p.key} className="bg-[#FCF9F3] border border-[#E7DDD0] rounded-lg p-3">
              <div className="flex items-center gap-2">
                <span className={`w-2.5 h-2.5 rounded-full ${p.color}`} />
                <span className="font-medium text-[#5B4B41]">{p.label}</span>
              </div>
              <p className="text-lg font-bold text-[#1F1B10] tabular-nums mt-1">{p.count}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Partner Directory Summary */}
      <div className="fm-card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#EFE7DA] flex justify-between items-center">
          <h2 className="text-sm font-semibold text-[#1F1B10]">Registered Partners</h2>
          <Link href="/admin/restaurants" className="text-xs font-semibold text-[#B02F00] hover:underline">
            Manage All →
          </Link>
        </div>
        <div className="divide-y divide-[#F0E7DA] text-xs">
          {restaurants.slice(0, 10).map((r) => (
            <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <Link href={`/admin/restaurants/${r.id}`} className="font-semibold text-[#1F1B10] hover:text-[#B02F00]">
                  {r.name}
                </Link>
                <p className="text-[#7C665B] truncate">{r.cuisineType || 'Dining'}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Badge tone="neutral">{r.plan}</Badge>
                <Badge tone={r.status === 'ACTIVE' ? 'success' : r.status === 'TRIAL' ? 'info' : 'warning'}>
                  {r.status}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
