'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@foodmart/shared';

type Review = {
  receipt: string;
  orderId: string;
  providerOrderId: string | null;
  reviewPaymentId: string | null;
  reason: string | null;
  updatedAt: string;
  order: {
    id: string;
    type: string;
    status: string;
    paymentStatus: string;
    totalAmount: number;
    createdAt: string;
    tokenNumber: string | null;
  };
};

export default function PaymentReviewPage() {
  const [items, setItems] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response: any = await api.get('/payments/review');
      if (!response?.success || !Array.isArray(response.data)) {
        throw new Error(response?.message || 'Could not load payment reviews');
      }
      setItems(response.data);
    } catch (err: any) {
      setError(err?.message || 'Could not load payment reviews');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <main className="max-w-5xl space-y-6" aria-live="polite">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-headline-lg text-headline-lg text-primary">Payment review</h1>
          <p className="mt-1 max-w-2xl text-sm text-on-surface-variant">
            These checkouts need a person to compare the order with the Razorpay test dashboard.
            Check the capture and refund status before changing an order or asking a guest to pay again.
          </p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading}
          className="rounded-lg border border-outline px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {error && (
        <div role="alert" className="rounded-lg border border-error bg-error-container p-4 text-sm text-on-error-container">
          {error} <button type="button" onClick={() => void refresh()} className="ml-2 underline">Retry</button>
        </div>
      )}
      {loading && <p className="rounded-lg border border-outline p-5 text-sm text-on-surface-variant">Checking payment records…</p>}
      {!loading && !error && items.length === 0 && (
        <div className="rounded-xl border border-outline p-6">
          <h2 className="font-semibold text-primary">No payments need manual review</h2>
          <p className="mt-1 text-sm text-on-surface-variant">Pending checkouts continue to reconcile automatically.</p>
        </div>
      )}
      {!loading && items.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-primary">{items.length} checkout{items.length === 1 ? '' : 's'} need review</p>
          {items.map(item => (
            <article key={item.receipt} className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-bold text-amber-950">Order {item.order.tokenNumber || item.orderId}</h2>
                  <p className="text-amber-900">{item.order.type} · ₹{item.order.totalAmount.toFixed(2)}</p>
                </div>
                <span className="rounded-full border border-amber-400 px-2.5 py-1 text-xs font-semibold text-amber-950">
                  {item.reason || 'Needs review'}
                </span>
              </div>
              <dl className="mt-3 grid gap-x-6 gap-y-2 break-all text-xs text-amber-950 sm:grid-cols-2">
                <div><dt className="font-semibold">Foodmart order</dt><dd>{item.orderId}</dd></div>
                <div><dt className="font-semibold">Gateway receipt</dt><dd>{item.receipt}</dd></div>
                {item.providerOrderId && <div><dt className="font-semibold">Razorpay order</dt><dd>{item.providerOrderId}</dd></div>}
                {item.reviewPaymentId && <div><dt className="font-semibold">Razorpay payment</dt><dd>{item.reviewPaymentId}</dd></div>}
                <div><dt className="font-semibold">Order state</dt><dd>{item.order.status} · {item.order.paymentStatus}</dd></div>
                <div><dt className="font-semibold">Last updated</dt><dd>{new Date(item.updatedAt).toLocaleString()}</dd></div>
              </dl>
              <p className="mt-3 border-t border-amber-300 pt-3 text-xs text-amber-950">
                Keep the record open until capture, refund or no-capture is confirmed in the provider dashboard.
              </p>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
