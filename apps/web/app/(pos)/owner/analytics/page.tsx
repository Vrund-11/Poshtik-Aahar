'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { Button, EmptyState, PageHeader, StatCard, formatInr } from '@/components/ui';

interface AnalyticsData {
  todayOrderCount: number;
  todayRevenue: number;
  todayRefundAmount?: number;
  todayExceptionRefundAmount?: number;
  todayNetRevenue?: number;
  yesterdayRevenue?: number;
  revenueDeltaPct?: number | null;
  totalUniqueCustomers: number;
  repeatCustomerPct?: number;
  openComplaintsCount?: number;
  totalTables?: number;
  activeTables?: number;
  topDishes: Array<{
    menuItemId: string;
    name: string;
    totalOrdered: number;
  }>;
  ordersByHour: number[];
  peakHours?: Array<{ hour: number; label: string; count: number }>;
  channelShare?: {
    totalOrders: number;
    qrGuest: { count: number; pct: number };
    counterPos: { count: number; pct: number };
    takeaway: { count: number; pct: number };
  };
  quadrants?: {
    stars: any[];
    fixNow: any[];
    hiddenGems: any[];
    deadWeight: any[];
  };
  topComplainedDishes?: Array<{
    id: string;
    name: string;
    complaintCount: number;
    avgRating: number;
    ratingCount: number;
  }>;
  topVoidReasons?: Array<{ reason: string; count: number; lostValue: number }>;
  weeklyRevenueByDay?: Array<{
    date: string;
    label: string;
    revenue: number;
    refundAmount?: number;
    netRevenue?: number;
    orders: number;
  }>;
}

export default function OwnerAnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [chartView, setChartView] = useState<'Daily' | 'Weekly'>('Weekly');

  useEffect(() => {
    const fetchAnalytics = async () => {
      try {
        const res: any = await api.get('/api/v1/owner/analytics');
        if (res.success && res.data) setData(res.data);
      } catch (e) {
        console.error('Failed to load analytics:', e);
      } finally {
        setLoading(false);
      }
    };
    fetchAnalytics();
  }, []);

  const todayRevenue = data?.todayRevenue ?? 0;
  const todayOrderCount = data?.todayOrderCount ?? 0;
  const totalUniqueCustomers = data?.totalUniqueCustomers ?? 0;
  const avgTicket = todayOrderCount > 0 ? Math.round(todayRevenue / todayOrderCount) : 0;

  const hourly = data?.ordersByHour || Array(24).fill(0);
  const maxHourlyOrders = Math.max(...hourly, 1);

  const weekly = data?.weeklyRevenueByDay || [];
  const maxWeeklyRevenue = Math.max(...weekly.map((d) => d.revenue), 1);
  const weeklyTotalRevenue = weekly.reduce((s, d) => s + d.revenue, 0);
  const weeklyTotalOrders = weekly.reduce((s, d) => s + d.orders, 0);

  const topDishes = data?.topDishes || [];
  const maxDishCount = Math.max(...topDishes.map((d) => d.totalOrdered), 1);
  const delta = data?.revenueDeltaPct;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Performance & Trends"
        title="Owner Insights"
        subtitle="Computed directly from live PostgreSQL order and ticket settlements."
        actions={
          <Button href="/owner/z-report" variant="outline">
            Day-End Z-Report
          </Button>
        }
      />

      {/* Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Today's Net Sales"
          value={formatInr(data?.todayNetRevenue ?? todayRevenue)}
          icon="payments"
          delta={typeof delta === 'number' ? `${delta >= 0 ? '+' : ''}${delta}%` : null}
          deltaPositive={(delta ?? 0) >= 0}
          hint={`Gross ${formatInr(todayRevenue)} · Refunds ${formatInr(data?.todayRefundAmount ?? 0)}`}
        />
        <StatCard
          label="7-Day Revenue"
          value={formatInr(Math.round(weeklyTotalRevenue))}
          icon="calendar_view_week"
          hint={`${weeklyTotalOrders} orders across 7 days`}
        />
        <StatCard
          label="Avg Ticket Size"
          value={formatInr(avgTicket)}
          icon="receipt"
          hint={`${todayOrderCount} orders today`}
        />
        <StatCard
          label="Unique Guests"
          value={totalUniqueCustomers}
          icon="group"
          hint={`${data?.repeatCustomerPct ?? 0}% repeat · ${data?.openComplaintsCount ?? 0} open issues`}
        />
      </div>

      {/* 30-Day Channel Split + Peak Hours */}
      {(data?.channelShare || (data?.peakHours && data.peakHours.length > 0)) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 fm-card p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1F1B10]">Order Channel Split (30 Days)</h2>
              <span className="text-[#7C665B]">{data?.channelShare?.totalOrders || 0} orders</span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: 'QR Guest Table', val: data?.channelShare?.qrGuest },
                { label: 'Counter POS', val: data?.channelShare?.counterPos },
                { label: 'Takeaway Online', val: data?.channelShare?.takeaway },
              ].map((ch) => (
                <div key={ch.label} className="p-3 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0]">
                  <p className="text-[11px] text-[#7C665B] font-semibold">{ch.label}</p>
                  <p className="text-lg font-bold text-[#1F1B10] tabular-nums">{ch.val?.pct ?? 0}%</p>
                  <p className="text-[10px] text-[#7C665B] tabular-nums">{ch.val?.count ?? 0} orders</p>
                </div>
              ))}
            </div>
          </div>
          <div className="lg:col-span-5 fm-card p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-[#1F1B10]">Peak Rush Windows (Today IST)</h2>
            {data?.peakHours && data.peakHours.length > 0 ? (
              <div className="space-y-2">
                {data.peakHours.map((pk) => (
                  <div key={pk.hour} className="flex items-center justify-between p-2.5 rounded-lg bg-[#FFF8F3] border border-[#F2C6B0]">
                    <span className="font-semibold text-[#1F1B10]">{pk.label}</span>
                    <span className="font-bold text-[#B02F00] tabular-nums">{pk.count} orders</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[#7C665B]">No rush windows recorded yet today.</p>
            )}
          </div>
        </div>
      )}

      {/* Main Chart + Top Sellers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 fm-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#1F1B10]">
                {chartView === 'Weekly' ? '7-Day Revenue Trend' : 'Today Order Pace (00:00 – 23:00)'}
              </h2>
              <p className="text-xs text-[#7C665B]">
                {chartView === 'Weekly'
                  ? 'Daily gross sales; hover for refunds and net sales'
                  : 'Hourly ticket frequency from today’s orders'}
              </p>
            </div>

            <div className="inline-flex bg-[#EFE7D8] p-1 rounded-lg text-xs font-semibold">
              {(['Weekly', 'Daily'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setChartView(v)}
                  className={`px-3 py-1 rounded-md transition-colors ${
                    chartView === v
                      ? 'bg-white text-[#1F1B10] shadow-sm'
                      : 'text-[#5B4B41] hover:text-[#1F1B10]'
                  }`}
                >
                  {v === 'Weekly' ? '7-Day Revenue' : 'Today Hourly'}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="h-56 bg-[#FBF7EF] rounded-lg animate-pulse" />
          ) : chartView === 'Weekly' ? (
            <div className="pt-2">
              <div className="h-52 flex items-end gap-3 border-b border-[#E7DDD0] pt-6">
                {weekly.map((day) => {
                  const pct = day.revenue > 0 ? Math.max(10, Math.round((day.revenue / maxWeeklyRevenue) * 100)) : 4;
                  return (
                    <div key={day.date} className="flex-1 h-full flex flex-col justify-end items-center group relative">
                      <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-7 bg-[#1F1B10] text-white text-[10px] font-semibold px-2 py-0.5 rounded whitespace-nowrap tabular-nums z-10">
                        Gross ₹{Math.round(day.revenue)} · Refunds ₹{Math.round(day.refundAmount ?? 0)} · Net ₹{Math.round(day.netRevenue ?? day.revenue)} · {day.orders} orders
                      </span>
                      <div
                        style={{ height: `${pct}%` }}
                        className={`w-full max-w-[42px] rounded-t-md transition-colors ${
                          day.revenue > 0 ? 'bg-[#B02F00] group-hover:bg-[#962800]' : 'bg-[#EFE7D8]'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between gap-3 pt-2">
                {weekly.map((day) => (
                  <div key={day.date} className="flex-1 text-center">
                    <p className="text-[11px] font-semibold text-[#1F1B10]">{day.label}</p>
                    <p className="text-[10px] text-[#7C665B] tabular-nums">₹{Math.round(day.revenue)}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="pt-2">
              <div className="h-52 flex items-end gap-1 border-b border-[#E7DDD0] pt-6">
                {hourly.map((count, hour) => {
                  const pct = count > 0 ? Math.max(10, Math.round((count / maxHourlyOrders) * 100)) : 4;
                  return (
                    <div key={hour} className="flex-1 h-full flex flex-col justify-end items-center group relative">
                      <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-7 bg-[#1F1B10] text-white text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap tabular-nums z-10">
                        {String(hour).padStart(2, '0')}:00 · {count}
                      </span>
                      <div
                        style={{ height: `${pct}%` }}
                        className={`w-full rounded-t transition-colors ${
                          count > 0 ? 'bg-[#B02F00] group-hover:bg-[#962800]' : 'bg-[#EFE7D8]'
                        }`}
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

        {/* Top Selling Dishes */}
        <div className="lg:col-span-5 fm-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#1F1B10]">Top Performing Dishes</h2>
              <p className="text-xs text-[#7C665B]">All-time ranked quantities sold</p>
            </div>
            <Link href="/owner/menu" className="text-xs font-semibold text-[#B02F00] hover:underline">
              Menu →
            </Link>
          </div>

          {topDishes.length === 0 ? (
            <EmptyState
              icon="restaurant_menu"
              title="No dishes ordered yet"
              description="Complete an order on POS or QR Menu to track dish rankings."
            />
          ) : (
            <div className="space-y-3.5">
              {topDishes.slice(0, 5).map((dish, i) => {
                const widthPct = Math.max(8, Math.round((dish.totalOrdered / maxDishCount) * 100));
                return (
                  <div key={dish.menuItemId} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#1F1B10] truncate">
                        <span className="font-mono text-[#7C665B] mr-1.5">#{i + 1}</span>
                        {dish.name}
                      </span>
                      <span className="font-semibold text-[#B02F00] tabular-nums shrink-0">
                        {dish.totalOrdered} sold
                      </span>
                    </div>
                    <div className="h-2 bg-[#F6F0E4] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#B02F00]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 4-Quadrant Dish Performance Matrix */}
      {data?.quadrants && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[
            {
              title: '⭐ Stars (High Sales · High Rating)',
              hint: 'Keep prominent & upsell combos',
              items: data.quadrants.stars,
              tone: 'border-emerald-200 bg-emerald-50/40',
            },
            {
              title: '🚨 Fix Now (High Sales · Quality Issue)',
              hint: 'Low rating or repeat complaints — inspect kitchen prep',
              items: data.quadrants.fixNow,
              tone: 'border-red-200 bg-red-50/40',
            },
            {
              title: '💎 Hidden Gems (Low Sales · Loved 4.2★+)',
              hint: 'Highlight on Top Banner or Chef Special',
              items: data.quadrants.hiddenGems,
              tone: 'border-amber-200 bg-amber-50/40',
            },
            {
              title: '📉 Slow Movers / Dead Weight (30d)',
              hint: 'Consider repricing or pausing in Menu',
              items: data.quadrants.deadWeight,
              tone: 'border-[#E7DDD0] bg-[#FCF9F3]',
            },
          ].map((quad) => (
            <div key={quad.title} className={`fm-card p-5 space-y-3 border ${quad.tone}`}>
              <div>
                <h2 className="text-sm font-bold text-[#1F1B10]">{quad.title}</h2>
                <p className="text-[11px] text-[#7C665B]">{quad.hint}</p>
              </div>
              {quad.items.length === 0 ? (
                <p className="text-xs text-[#7C665B]">No dishes in this quadrant yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {quad.items.slice(0, 5).map((d: any) => (
                    <div key={d.id} className="p-2.5 rounded-lg bg-white border border-[#E7DDD0] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1F1B10] truncate">{d.name}</p>
                        <p className="text-[10px] text-[#7C665B]">
                          {d.qty} sold · ₹{d.revenue}
                          {d.ratingCount > 0 ? ` · ★ ${d.avgRating.toFixed(1)} (${d.ratingCount})` : ''}
                          {d.complaintCount > 0 ? ` · ${d.complaintCount} complaints` : ''}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-[#B02F00] shrink-0">₹{d.price}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Quality & Loss Prevention */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="fm-card p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1F1B10]">Dishes With Complaints / Low Ratings</h2>
            <Link href="/owner/complaints" className="text-[#B02F00] font-semibold hover:underline">
              Complaints →
            </Link>
          </div>
          {!data?.topComplainedDishes?.length ? (
            <p className="text-[#7C665B]">Zero dish complaints logged in the last 30 days.</p>
          ) : (
            <div className="space-y-2">
              {data.topComplainedDishes.map((d) => (
                <div key={d.id} className="flex justify-between items-center p-2.5 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0]">
                  <span className="font-semibold text-[#1F1B10]">{d.name}</span>
                  <span className="text-[#B91C1C] font-semibold tabular-nums">
                    {d.complaintCount} complaints {d.ratingCount > 0 ? `· ★ ${d.avgRating.toFixed(1)}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="fm-card p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-[#1F1B10]">Voided KOT Loss Reasons (30d)</h2>
          {!data?.topVoidReasons?.length ? (
            <p className="text-[#7C665B]">No voided orders in the last 30 days.</p>
          ) : (
            <div className="space-y-2">
              {data.topVoidReasons.map((v) => (
                <div key={v.reason} className="flex justify-between items-center p-2.5 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0]">
                  <span className="font-semibold text-[#1F1B10]">{v.reason}</span>
                  <span className="text-[#7C665B] font-semibold tabular-nums">
                    {v.count}× · ₹{v.lostValue}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
