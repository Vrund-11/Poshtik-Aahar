'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@foodmart/shared';
import { useAuthStore } from '../../stores/authStore';

type ReviewEvent = {
  id: string;
  eventType: string;
  paymentId: string | null;
  reason: string | null;
  amountPaise: number | null;
  evidence: unknown;
  createdAt: string;
};

type Review = {
  receipt: string;
  orderId: string;
  providerOrderId: string | null;
  reviewPaymentId: string | null;
  capturePaymentIds: string[];
  reason: string | null;
  updatedAt: string;
  events: ReviewEvent[];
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

type ProviderCheck = {
  paymentId: string;
  providerOrderId: string;
  amountPaise: number;
  status: string;
  captured: boolean;
  refundedPaise: number;
};

function rupees(paise: number) {
  return '₹' + (paise / 100).toFixed(2);
}

function eventEvidence(evidence: unknown) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return null;
  const value = evidence as Record<string, unknown>;
  const details = [
    typeof value.status === 'string' ? 'Provider: ' + value.status : null,
    typeof value.captured === 'boolean' ? 'Captured: ' + (value.captured ? 'yes' : 'no') : null,
    typeof value.refundedPaise === 'number' ? 'Refunded at check: ' + rupees(value.refundedPaise) : null,
  ].filter(Boolean);
  return details.length ? details.join(' · ') : null;
}

export default function PaymentReviewPage() {
  const user = useAuthStore(s => s.user);
  const [items, setItems] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPayments, setSelectedPayments] = useState<Record<string, string>>({});
  const [checkingReceipt, setCheckingReceipt] = useState<string | null>(null);
  const [checkErrors, setCheckErrors] = useState<Record<string, string>>({});
  const [checkResults, setCheckResults] = useState<Record<string, ProviderCheck>>({});
  const [recorded, setRecorded] = useState<Record<string, string>>({});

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

  async function checkProvider(item: Review, paymentId: string) {
    setCheckingReceipt(item.receipt);
    setCheckErrors(previous => ({ ...previous, [item.receipt]: '' }));
    setCheckResults(previous => {
      const next = { ...previous };
      delete next[item.receipt];
      return next;
    });
    try {
      const response: any = await api.post(
        '/payments/review/' + encodeURIComponent(item.receipt) + '/check',
        { paymentId }
      );
      if (!response?.success || !response.data) {
        throw new Error(response?.message || 'Provider check failed');
      }
      setCheckResults(previous => ({ ...previous, [item.receipt]: response.data }));
    } catch (err: any) {
      setCheckErrors(previous => ({
        ...previous,
        [item.receipt]: err?.message || 'Provider check failed. Leave this review open.',
      }));
    } finally {
      setCheckingReceipt(null);
      void refresh();
    }
  }

  async function recordRefund(item: Review, paymentId: string) {
    if (!window.confirm(`Verify and record the full refund for ${paymentId}? This will check Razorpay again. The payment review will stay open.`)) return;
    setCheckingReceipt(item.receipt);
    setCheckErrors(previous => ({ ...previous, [item.receipt]: '' }));
    setRecorded(previous => ({ ...previous, [item.receipt]: '' }));
    try {
      const response: any = await api.post('/payments/review/' + encodeURIComponent(item.receipt) + '/refunded-capture', { paymentId });
      if (!response?.success) throw new Error(response?.message || 'Could not verify full refund');
      setRecorded(previous => ({ ...previous, [item.receipt]: paymentId }));
      void refresh();
    } catch (err: any) {
      setCheckErrors(previous => ({ ...previous, [item.receipt]: err?.message || 'Could not verify full refund. Keep the review open.' }));
    } finally {
      setCheckingReceipt(null);
    }
  }

  return (
    <main className="max-w-5xl space-y-6" aria-live="polite">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-headline-lg text-headline-lg text-primary">Payment review</h1>
          <p className="mt-1 max-w-2xl text-sm text-on-surface-variant">
            Compare each payment with the Razorpay test dashboard before asking a guest to pay again.
            A provider check records evidence; it does not refund or settle an order.
          </p>
        </div>
        <button type="button" onClick={() => { setCheckResults({}); void refresh(); }} disabled={loading}
          className="rounded-lg border border-outline px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      <section aria-labelledby="review-steps" className="rounded-xl border border-outline bg-surface p-4 text-sm">
        <h2 id="review-steps" className="font-semibold text-primary">How to review a payment</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-on-surface-variant">
          <li>Compare the Foodmart order and every listed payment ID with the restaurant’s Razorpay dashboard.</li>
          <li>Use Check provider for each listed payment. Compare the captured and refunded amounts before deciding what to do.</li>
          <li>If a capture needs a refund, follow the restaurant’s refund procedure and confirm the provider has processed it.</li>
          <li>Keep the review open and record the outcome with the restaurant. A payment check alone does not close this review.</li>
        </ol>
        <p className="mt-2 text-xs text-on-surface-variant">Payment IDs shown here are observations Foodmart received. Check the provider order for any additional payments.</p>
      </section>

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
          {items.map(item => {
            const events = item.events || [];
            const syntheticLegacyReceipt = item.receipt === `legacy_reward_review:${item.orderId}`;
            const paymentIds = Array.from(new Set(
              [item.reviewPaymentId, ...(item.capturePaymentIds || []), ...events.map(event => event.paymentId)]
                .filter((id): id is string => Boolean(id) && /^pay_[A-Za-z0-9]+$/.test(id!))
            ));
            const selectedPayment = selectedPayments[item.receipt] && paymentIds.includes(selectedPayments[item.receipt])
              ? selectedPayments[item.receipt] : paymentIds[0];
            const result = checkResults[item.receipt];
            return (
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
                  <div><dt className="font-semibold">{syntheticLegacyReceipt ? 'Foodmart review reference' : 'Gateway receipt'}</dt><dd>{item.receipt}</dd></div>
                  {item.providerOrderId && <div><dt className="font-semibold">Razorpay order</dt><dd>{item.providerOrderId}</dd></div>}
                  {item.reviewPaymentId && <div><dt className="font-semibold">Latest payment to review</dt><dd>{item.reviewPaymentId}</dd></div>}
                  <div><dt className="font-semibold">Order state</dt><dd>{item.order.status} · {item.order.paymentStatus}</dd></div>
                  <div><dt className="font-semibold">Last updated</dt><dd>{new Date(item.updatedAt).toLocaleString()}</dd></div>
                </dl>
                {syntheticLegacyReceipt && (
                  <p className="mt-3 rounded-lg border border-amber-400 bg-white p-3 text-xs text-amber-950">
                    This reference was created by Foodmart; it is not the original Razorpay receipt. Independently verify the original receipt and merchant account before deciding how to resolve this payment. The current account configuration does not establish the historical merchant.
                  </p>
                )}

                <section className="mt-4 border-t border-amber-300 pt-3" aria-label="Payment review events">
                  <h3 className="font-semibold text-amber-950">Review history</h3>
                  {events.length === 0 ? (
                    <p className="mt-1 text-xs text-amber-900">No review events recorded yet.</p>
                  ) : (
                    <ol className="mt-2 space-y-2">
                      {events.map(event => (
                        <li key={event.id} className="rounded-lg border border-amber-200 bg-white/70 p-2.5 text-xs text-amber-950">
                          <div className="flex flex-wrap justify-between gap-1">
                            <strong>{event.eventType.replaceAll('_', ' ')}</strong>
                            <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString()}</time>
                          </div>
                          {event.paymentId && <p className="mt-1 break-all">Payment: {event.paymentId}</p>}
                          {event.amountPaise !== null && <p>Provider amount: {rupees(event.amountPaise)}</p>}
                          {event.reason && <p>Reason: {event.reason}</p>}
                          {eventEvidence(event.evidence) && <p>{eventEvidence(event.evidence)}</p>}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                {user?.role === 'OWNER' && (
                  <section className="mt-4 border-t border-amber-300 pt-3" aria-label="Check provider payment">
                    <h3 className="font-semibold text-amber-950">Check payment with Razorpay</h3>
                    {paymentIds.length === 0 ? (
                      <p className="mt-1 text-xs text-amber-900">No valid payment ID is recorded for an automatic check. Compare the gateway receipt in the Razorpay dashboard.</p>
                    ) : (
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <label className="min-w-0 flex-1 text-xs font-semibold text-amber-950">
                          Payment ID
                          <select value={selectedPayment} onChange={event => {
                            setSelectedPayments(previous => ({ ...previous, [item.receipt]: event.target.value }));
                            setCheckResults(previous => {
                              const next = { ...previous };
                              delete next[item.receipt];
                              return next;
                            });
                          }} className="mt-1 block w-full rounded-lg border border-amber-400 bg-white p-2 text-sm font-normal">
                            {paymentIds.map(id => <option key={id} value={id}>{id}</option>)}
                          </select>
                        </label>
                        <button type="button" onClick={() => void checkProvider(item, selectedPayment)}
                          disabled={checkingReceipt !== null || loading}
                          className="rounded-lg bg-amber-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                          {checkingReceipt === item.receipt ? 'Checking…' : 'Check provider'}
                        </button>
                      </div>
                    )}
                    {checkErrors[item.receipt] && (
                      <p role="alert" className="mt-2 text-xs font-semibold text-error">{checkErrors[item.receipt]}</p>
                    )}
                    {recorded[item.receipt] && (
                      <p role="status" className="mt-2 text-xs font-semibold text-amber-950">Full refund verified and recorded for {recorded[item.receipt]}. The overall review remains open.</p>
                    )}
                    {result && (
                      <div role="status" className="mt-2 rounded-lg border border-amber-400 bg-white p-3 text-xs text-amber-950">
                        <p className="font-semibold">Provider check for {result.paymentId}</p>
                        <p>Status: {result.status} · Captured: {result.captured ? 'yes' : 'no'}</p>
                        <p>Amount: {rupees(result.amountPaise)} · Refunded at check: {rupees(result.refundedPaise)}</p>
                        <p className="mt-1">This check did not refund or settle the order.</p>
                        {result.status === 'refunded' && result.captured && result.refundedPaise === result.amountPaise && item.capturePaymentIds.includes(result.paymentId) && (
                          <button type="button" onClick={() => void recordRefund(item, result.paymentId)}
                            disabled={checkingReceipt !== null || loading}
                            className="mt-2 rounded-lg bg-amber-900 px-3 py-2 font-semibold text-white disabled:opacity-50">
                            Verify and record full refund
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                )}
                <p className="mt-4 border-t border-amber-300 pt-3 text-xs text-amber-950">
                  Keep the review open until capture, refund or no-capture is confirmed in the provider dashboard.
                </p>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
