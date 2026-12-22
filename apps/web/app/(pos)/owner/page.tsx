'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import Link from 'next/link';
import { useAuth } from '../context/AuthContext';
import { Badge, Button, EmptyState, PageHeader, StatCard, formatInr } from '@/components/ui';

interface AnalyticsData {
  todayOrderCount: number;
  todayRevenue: number;
  todayRefundAmount?: number;
  todayExceptionRefundAmount?: number;
  todayNetRevenue?: number;
  yesterdayRevenue?: number;
  revenueDeltaPct?: number | null;
  totalUniqueCustomers: number;
  totalTables?: number;
  activeTables?: number;
  openComplaintsCount?: number;
  topDishes: Array<{
    menuItemId: string;
    name: string;
    totalOrdered: number;
  }>;
  ordersByHour: number[];
}

interface Complaint {
  id: string;
  rawText: string;
  rating?: number;
  category?: string;
  urgency?: string;
  sentiment?: string;
  summary?: string;
  isResolved: boolean;
  createdAt: string;
}

export default function OwnerDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [restFlags, setRestFlags] = useState({
    allowDineIn: true,
    allowTakeaway: true,
    allowReservations: true,
    qrOrderingPaused: false,
  });

  const [flagsLoaded, setFlagsLoaded] = useState(false);
  const [flagsSaving, setFlagsSaving] = useState(false);
  const [flagsError, setFlagsError] = useState('');

  const loadOutletFlags = async () => {
    const response: any = await api.get('/api/v1/owner/profile');
    if (!response?.success || !response.data?.restaurant) throw new Error('Service settings unavailable');
    const r = response.data.restaurant;
    setRestFlags({
      allowDineIn: Boolean(r.allowDineIn), allowTakeaway: Boolean(r.allowTakeaway),
      allowReservations: Boolean(r.allowReservations), qrOrderingPaused: Boolean(r.qrOrderingPaused),
    });
    setFlagsLoaded(true);
  };

  const toggleOutletFlag = async (key: keyof typeof restFlags) => {
    if (!flagsLoaded || flagsSaving) return;
    setFlagsSaving(true);
    setFlagsError('');
    try {
      const response: any = await api.patch('/owner/profile', { [key]: !restFlags[key] });
      if (!response?.success) throw new Error('Update failed');
      await loadOutletFlags();
    } catch {
      setFlagsLoaded(false);
      try {
        await loadOutletFlags();
        setFlagsError('Could not confirm the update. Current settings were reloaded.');
      } catch {
        setFlagsError('Could not load current settings. Retry before changing service switches.');
      }
    } finally {
      setFlagsSaving(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    const fetchOwnerDashboard = async () => {
      try {
        const [res]: any = await Promise.all([
          api.get('/api/v1/owner/analytics'),
          loadOutletFlags().catch(() => setFlagsError('Could not load current service settings. Retry before changing switches.')),
        ]);
        if (res.success && res.data) {
          setData(res.data);
        }
        if (user.restaurantId) {
          const complaintsRes: any = await api.get(
            `/api/v1/complaints/restaurant/${user.restaurantId}?limit=5`
          );
          if (complaintsRes.success && complaintsRes.data) {
            setComplaints(complaintsRes.data.slice(0, 5));
          }
        }
      } catch (e) {
        console.error('Failed to load owner dashboard data:', e);
      } finally {
        setLoading(false);
      }
    };
    fetchOwnerDashboard();
  }, [user]);

  const avgOrderValue =
    data && data.todayOrderCount > 0
      ? Math.round((data.todayRevenue / data.todayOrderCount) * 100) / 100
      : 0;

  const hourlyBars = data?.ordersByHour || Array(24).fill(0);
  const maxHourlyOrders = Math.max(...hourlyBars, 1);
  const peakHour = hourlyBars.reduce(
    (best, val, h) => (val > best.count ? { hour: h, count: val } : best),
    { hour: 0, count: 0 }
  );

  const maxDishOrders = Math.max(...(data?.topDishes?.map((d) => d.totalOrdered) || [1]), 1);

  const todayLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const shortcuts = [
    { title: 'Floor Plan', desc: 'Tables & GST split checkout', href: '/manager', icon: 'table_restaurant' },
    { title: 'Counter POS', desc: 'Walk-in & takeaway KOT', href: '/pos', icon: 'point_of_sale' },
    { title: 'Menu & Pricing', desc: 'Items, modifiers & sync', href: '/owner/menu', icon: 'restaurant_menu' },
    { title: 'Daily Z-Report', desc: 'Cash, UPI & GST audit', href: '/owner/z-report', icon: 'receipt_long' },
    { title: 'Refunds', desc: 'Review test refunds', href: '/owner/refunds', icon: 'currency_rupee' },
    { title: 'Historical prepaid', desc: 'Restore charges from original records', href: '/owner/prepaid-reconciliation', icon: 'history' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Overview · ${todayLabel}`}
        title={`Welcome back${user?.name ? `, ${user.name.split(' ')[0]}` : ''}`}
        subtitle="Real-time outlet revenue, live floor occupancy, dish performance, and guest feedback."
        actions={
          <>
            <Button href="/owner/readiness">Setup checklist</Button>
            <Button href="/kitchen" variant="outline">
              Open Kitchen KDS
            </Button>
            <Button href="/owner/z-report" variant="outline">
              Z-Report
            </Button>
          </>
        }
      />

      {/* Daily Service Controls & Panic QR Pause */}
      <div className="fm-card p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-[#5B4B41] mr-1">Service Switches:</span>
          {[
            { key: 'allowDineIn' as const, label: 'Dine-In' },
            { key: 'allowTakeaway' as const, label: 'Takeaway' },
            { key: 'allowReservations' as const, label: 'Reservations' },
          ].map((sw) => (
            <button
              key={sw.key}
              type="button"
              onClick={() => toggleOutletFlag(sw.key)}
              disabled={!flagsLoaded || flagsSaving}
              aria-pressed={flagsLoaded ? restFlags[sw.key] : undefined}
              className={`px-3 py-1.5 rounded-lg font-semibold border ${
                restFlags[sw.key]
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-stone-100 border-stone-200 text-stone-600'
              }`}
            >
              {sw.label}: {!flagsLoaded ? 'Unknown' : restFlags[sw.key] ? 'ON' : 'OFF'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => toggleOutletFlag('qrOrderingPaused')}
          disabled={!flagsLoaded || flagsSaving}
          aria-pressed={flagsLoaded ? restFlags.qrOrderingPaused : undefined}
          className={`px-3.5 py-1.5 rounded-lg font-bold border ${
            restFlags.qrOrderingPaused
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-white border-red-200 text-red-700 hover:bg-red-50'
          }`}
        >
          {!flagsLoaded ? 'QR ordering status unknown' : restFlags.qrOrderingPaused ? 'QR Orders PAUSED (Click to Resume)' : 'Pause New QR Orders (Rush)'}
        </button>
      </div>

      {flagsError && <div role="alert" className="text-sm text-red-700">{flagsError}{' '}
        {!flagsLoaded && <button type="button" className="underline" disabled={flagsSaving} onClick={async () => {
          setFlagsSaving(true);
          try { await loadOutletFlags(); setFlagsError(''); }
          catch { setFlagsError('Could not load current settings. Try again.'); }
          finally { setFlagsSaving(false); }
        }}>Retry</button>}
      </div>}

      {/* Real DB KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Today's Net Sales"
          value={formatInr(data?.todayNetRevenue ?? data?.todayRevenue ?? 0)}
          icon="payments"
          delta={null}
          hint={
            typeof data?.yesterdayRevenue === 'number'
              ? `Gross ${formatInr(data?.todayRevenue ?? 0)} · Refunds ${formatInr(data?.todayRefundAmount ?? 0)} · Yesterday gross ${formatInr(data.yesterdayRevenue)}`
              : `Gross ${formatInr(data?.todayRevenue ?? 0)} · Refunds ${formatInr(data?.todayRefundAmount ?? 0)}`
          }
        />

        <StatCard
          label="Orders Today"
          value={data?.todayOrderCount ?? 0}
          icon="receipt_long"
          hint={`Avg ticket: ${formatInr(avgOrderValue)}`}
        />

        <StatCard
          label="Active Tables"
          value={
            data?.totalTables
              ? `${data.activeTables ?? 0}/${data.totalTables}`
              : '0/0'
          }
          icon="table_restaurant"
          valueClassName="text-[#B02F00]"
          hint="Currently occupied floor seats"
        />

        <StatCard
          label="CRM Guests"
          value={data?.totalUniqueCustomers ?? 0}
          icon="group"
          hint="Unique diners across all orders"
        />
      </div>

      {/* Quick Operational Navigation */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {shortcuts.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="fm-card-interactive p-4 flex items-start gap-3 group"
          >
            <span className="w-8 h-8 rounded-lg bg-[#FFF1EB] border border-[#FAD4C5] flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[18px] text-[#B02F00]">{s.icon}</span>
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#1F1B10] group-hover:text-[#B02F00] transition-colors">
                {s.title}
              </p>
              <p className="text-xs text-[#7C665B] truncate mt-0.5">{s.desc}</p>
            </div>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Intraday Hourly Pace Chart */}
        <div className="lg:col-span-7 fm-card p-5 space-y-4 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#1F1B10]">Hourly Order Volume</h2>
              <p className="text-xs text-[#7C665B]">
                {peakHour.count > 0
                  ? `Peak activity at ${String(peakHour.hour).padStart(2, '0')}:00 (${peakHour.count} orders)`
                  : 'Live order distribution across today (00:00 – 23:00)'}
              </p>
            </div>
            <Link href="/owner/analytics" className="text-xs font-semibold text-[#B02F00] hover:underline shrink-0">
              7-Day Insights →
            </Link>
          </div>

          {loading ? (
            <div className="h-44 bg-[#FBF7EF] rounded-lg animate-pulse" />
          ) : (
            <div className="relative pt-4">
              <div className="h-40 flex items-end gap-1 border-b border-[#E7DDD0] relative">
                {hourlyBars.map((count, hour) => {
                  const heightPct = count > 0 ? Math.max(12, Math.round((count / maxHourlyOrders) * 100)) : 4;
                  return (
                    <div
                      key={hour}
                      className="flex-1 h-full flex flex-col justify-end items-center group relative"
                    >
                      <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-7 left-1/2 -translate-x-1/2 bg-[#1F1B10] text-white text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap tabular-nums z-10">
                        {String(hour).padStart(2, '0')}:00 · {count}
                      </span>
                      <div
                        className={`w-full rounded-t transition-colors ${
                          count > 0 ? 'bg-[#B02F00] group-hover:bg-[#962800]' : 'bg-[#EFE7D8]'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] text-[#8C766D] tabular-nums pt-2">
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>23:00</span>
              </div>
            </div>
          )}
        </div>

        {/* Ranked Top Ordered Dishes */}
        <div className="lg:col-span-5 fm-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#1F1B10]">Top Selling Dishes</h2>
              <p className="text-xs text-[#7C665B]">Cumulative dish volume from order history</p>
            </div>
            <Link href="/owner/menu" className="text-xs font-semibold text-[#B02F00] hover:underline">
              Edit Menu →
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-9 bg-[#FBF7EF] rounded animate-pulse" />
              ))}
            </div>
          ) : data?.topDishes && data.topDishes.length > 0 ? (
            <div className="space-y-3">
              {data.topDishes.slice(0, 5).map((dish, i) => {
                const widthPct = Math.max(8, Math.round((dish.totalOrdered / maxDishOrders) * 100));
                return (
                  <div key={dish.menuItemId || i} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#1F1B10] truncate">
                        <span className="font-mono text-[11px] text-[#8C766D] mr-1.5">#{i + 1}</span>
                        {dish.name}
                      </span>
                      <span className="font-semibold text-[#5B4B41] tabular-nums shrink-0">
                        {dish.totalOrdered} sold
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#F6F0E4] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#B02F00]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon="restaurant"
              title="No dish volume yet"
              description="Placed dine-in and takeaway orders populate top dishes automatically."
            />
          )}
        </div>
      </div>

      {/* Live Guest Feedback */}
      <div className="fm-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#1F1B10]">Recent Guest Feedback</h2>
            <p className="text-xs text-[#7C665B]">Categorized reviews and operational escalations</p>
          </div>
          <Link href="/owner/complaints" className="text-xs font-semibold text-[#B02F00] hover:underline">
            View All →
          </Link>
        </div>

        {complaints.length === 0 ? (
          <p className="text-xs text-[#7C665B] py-4">No guest complaints or feedback recorded yet.</p>
        ) : (
          <div className="divide-y divide-[#F0E7DA] text-xs">
            {complaints.map((c) => {
              const cat = (c.category || 'General')
                .toLowerCase()
                .replace(/_/g, ' ')
                .replace(/\b\w/g, (ch) => ch.toUpperCase());
              return (
                <div key={c.id} className="py-3 flex items-start justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-medium text-[#1F1B10]">{c.summary || c.rawText}</p>
                    <p className="text-[#7C665B]">
                      {cat} · {c.sentiment || 'Evaluated'} ·{' '}
                      {new Date(c.createdAt).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                  <Badge
                    tone={
                      c.isResolved
                        ? 'success'
                        : c.urgency === 'CRITICAL' || c.urgency === 'HIGH'
                          ? 'danger'
                          : 'warning'
                    }
                    className="shrink-0"
                  >
                    {c.isResolved ? 'Resolved' : c.urgency || 'Open'}
                  </Badge>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
