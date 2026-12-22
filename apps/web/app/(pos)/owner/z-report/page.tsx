'use client';

import React, { useEffect, useState } from 'react';
import { api, getCookie } from '@foodmart/shared';
import { useAuthStore } from '../../stores/authStore';

export default function ZReportPage() {
  const user = useAuthStore((s) => s.user);
  const [date, setDate] = useState(() => new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10));
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchReport = async (targetDate: string) => {
    if (!user?.restaurantId) return;
    setLoading(true);
    setError('');
    try {
      const res: any = await api.get(`/sessions/restaurant/${user.restaurantId}/z-report?date=${targetDate}`);
      if (res.success && res.data) setReport(res.data);
    } catch (err: any) {
      setError(err.message || 'Failed to load Z-Report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport(date);
  }, [user?.restaurantId, date]);

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap justify-between items-center gap-3 print:hidden">
        <div>
          <p className="text-xs font-medium text-[#7C665B]">Daily Settlement Audit</p>
          <h1 className="text-2xl font-bold text-[#1F1B10] tracking-tight">Day-End Z-Report</h1>
          <p className="text-xs text-[#5B4B41] mt-0.5">
            Cash, UPI, Card & CGST/SGST reconciliation from closed settlements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="bg-white border border-[#DDD2C3] rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums outline-none"
          />
          {report && (
            <>
              <button
                onClick={async () => {
                  const base =
                    typeof window !== 'undefined' && process.env.NEXT_PUBLIC_USE_SAME_ORIGIN_PROXY !== 'false'
                      ? ''
                      : process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
                  const token = getCookie('staff_token');
                  const resp = await fetch(`${base}/api/v1/owner/export?from=${date}&to=${date}`, {
                    headers: token ? { Authorization: `Bearer ${token}` } : {},
                    credentials: 'include',
                  });
                  if (!resp.ok) return alert('Excel export failed');
                  const blob = await resp.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `postikk-aaharr-data-${date}.xlsx`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="fm-btn px-3 py-2 bg-[#15803D] text-white rounded-lg text-xs font-semibold"
              >
                Export Excel (.xlsx)
              </button>
              <a
                target="_blank"
                rel="noreferrer"
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Daily Z-Report (${report.date})\nGross: ₹${Number(report.totalRevenue || 0).toFixed(2)}\nRefunds: ₹${Number(report.refundAmount || 0).toFixed(2)}\nNet: ₹${Number(report.netRevenue ?? report.totalRevenue ?? 0).toFixed(2)}\nCash: ₹${Number(report.paymentBreakdown?.CASH || 0).toFixed(2)} | UPI: ₹${Number(report.paymentBreakdown?.UPI || 0).toFixed(2)} | Card: ₹${Number(report.paymentBreakdown?.CARD || 0).toFixed(2)}\nOrders: ${report.counts?.totalOrders ?? 0} | Closed Tables: ${report.counts?.closedTables ?? 0}`
                )}`}
                className="fm-btn px-3 py-2 bg-[#15803D] text-white rounded-lg text-xs font-semibold"
              >
                Share Z-Report (WhatsApp)
              </a>
              <button
                onClick={() => {
                const rows = [
                  ['Metric', 'Value'],
                  ['Date', report.date],
                  ['Gross Sales (INR)', report.totalRevenue],
                   ['Processed Refunds (INR)', report.refundAmount || 0],
                   ['Late Capture Refunds (INR)', report.lateCaptureRefundAmount || 0],
                   ['Net Sales (INR)', report.netRevenue ?? report.totalRevenue],
                  ['Dine-In Revenue (INR)', report.dineInRevenue],
                  ['Takeaway Revenue (INR)', report.takeawayRevenue],
                  ['Cash (INR)', report.paymentBreakdown?.CASH || 0],
                  ['UPI (INR)', report.paymentBreakdown?.UPI || 0],
                  ['Card (INR)', report.paymentBreakdown?.CARD || 0],
                  ['CGST (INR)', report.taxSummary?.cgst || 0],
                  ['SGST (INR)', report.taxSummary?.sgst || 0],
                  ['Service Charge (INR)', report.taxSummary?.serviceCharge || 0],
                  ['Discounts (INR)', report.taxSummary?.discounts || 0],
                  ['Closed Tables', report.counts?.closedTables || 0],
                  ['Total Orders', report.counts?.totalOrders || 0],
                  ['Voided Orders', report.counts?.voidedOrders || 0],
                ];
                const csv = rows.map((r) => r.join(',')).join('\n');
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `postikk-aaharr-z-report-${report.date}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="fm-btn px-3 py-2 bg-white border border-[#DDD2C3] hover:border-[#B02F00] rounded-lg text-xs font-semibold"
            >
              Export CSV
            </button>
            </>
          )}
          <button
            onClick={() => window.print()}
            className="fm-btn px-3.5 py-2 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg text-xs font-semibold"
          >
            Print Report
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-error/10 border border-error text-error text-xs font-bold">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-surface-container rounded-xl animate-pulse" />
      ) : report ? (
        <div className="bg-surface-container-low p-lg rounded-2xl border border-outline-variant/30 space-y-lg print:bg-white print:text-black print:border-none">
          <div className="flex justify-between items-center border-b border-outline-variant/30 pb-md">
            <div>
              <p className="text-xs text-on-surface-variant uppercase font-bold">Settlement Date</p>
              <h3 className="font-display-md text-2xl text-primary">{report.date}</h3>
            </div>
            <div className="text-right">
              <p className="text-xs text-on-surface-variant uppercase font-bold">Net Sales</p>
              <h3 className="font-display-md text-3xl text-secondary">₹{Number(report.netRevenue ?? report.totalRevenue).toLocaleString('en-IN')}</h3>
               <p className="text-xs text-on-surface-variant">Gross ₹{Number(report.totalRevenue || 0).toFixed(2)} · Refunds ₹{Number(report.refundAmount || 0).toFixed(2)}</p>
            </div>
          </div>

          {Number(report.exceptionRefundAmount || 0) > 0 && (
            <p className="text-xs text-error">Refunds without a recognized sale: ₹{Number(report.exceptionRefundAmount).toFixed(2)}. This includes ₹{Number(report.lateCaptureRefundAmount || 0).toFixed(2)} in late-capture refunds.</p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-md">
            <div className="bg-surface p-md rounded-xl border border-outline-variant/20">
              <p className="text-[10px] uppercase font-bold text-on-surface-variant">Cash Collected</p>
              <p className="font-headline-sm text-xl mt-1">₹{Number(report.paymentBreakdown?.CASH || 0).toFixed(2)}</p>
            </div>
            <div className="bg-surface p-md rounded-xl border border-outline-variant/20">
              <p className="text-[10px] uppercase font-bold text-on-surface-variant">UPI Collected</p>
              <p className="font-headline-sm text-xl mt-1">₹{Number(report.paymentBreakdown?.UPI || 0).toFixed(2)}</p>
            </div>
            <div className="bg-surface p-md rounded-xl border border-outline-variant/20">
              <p className="text-[10px] uppercase font-bold text-on-surface-variant">Card Collected</p>
              <p className="font-headline-sm text-xl mt-1">₹{Number(report.paymentBreakdown?.CARD || 0).toFixed(2)}</p>
            </div>
            <div className="bg-surface p-md rounded-xl border border-outline-variant/20">
              <p className="text-[10px] uppercase font-bold text-on-surface-variant">Closed Tables</p>
              <p className="font-headline-sm text-xl mt-1">{report.counts?.closedTables ?? 0}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-md text-xs">
            <div className="bg-surface p-md rounded-xl border border-outline-variant/20 space-y-2">
              <h4 className="font-headline-sm text-xs uppercase text-primary">Channel Split</h4>
              <div className="flex justify-between">
                <span>Dine-In Revenue</span>
                <span className="font-bold">₹{Number(report.dineInRevenue || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Takeaway Revenue</span>
                <span className="font-bold">₹{Number(report.takeawayRevenue || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Active Orders</span>
                <span className="font-bold">{report.counts?.totalOrders ?? 0}</span>
              </div>
              <div className="flex justify-between text-error">
                <span>Voided Orders</span>
                <span className="font-bold">{report.counts?.voidedOrders ?? 0}</span>
              </div>
            </div>

            <div className="bg-surface p-md rounded-xl border border-outline-variant/20 space-y-2">
              <h4 className="font-headline-sm text-xs uppercase text-primary">GST & Adjustments</h4>
              <div className="flex justify-between">
                <span>CGST</span>
                <span className="font-bold">₹{Number(report.taxSummary?.cgst || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>SGST</span>
                <span className="font-bold">₹{Number(report.taxSummary?.sgst || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Service Charge</span>
                <span className="font-bold">₹{Number(report.taxSummary?.serviceCharge || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Discounts Given</span>
                <span className="font-bold">₹{Number(report.taxSummary?.discounts || 0).toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
