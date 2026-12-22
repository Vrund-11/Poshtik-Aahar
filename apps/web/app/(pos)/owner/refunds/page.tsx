'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@foodmart/shared';
import { useAuthStore } from '../../stores/authStore';

type Request = { requestId: string; orderId: string; paymentId: string; amountPaise: number; reason: string };
type Refund = { id: string; orderId: string; paymentId: string; amountPaise: number; state: string; reason: string; providerRefundId: string | null; createdAt: string; events?: Array<{ id: string; eventType: string; providerStatus: string | null; createdAt: string }> };
const money = (paise: number) => '₹' + (paise / 100).toFixed(2);

export default function RefundsPage() {
  const user = useAuthStore(s => s.user);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [orderId, setOrderId] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<Request | null>(null);
  const [preview, setPreview] = useState<{ orderId: string; paymentId: string; capturedPaise: number; providerRefundedPaise: number; reservedPaise: number; availablePaise: number; checkedAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const key = user?.id && user.restaurantId ? `foodmart_refund_request_${user.restaurantId}` : '';

  const refresh = useCallback(async () => {
    try {
      const result: any = await api.get('/payments/refunds');
      if (!result?.success || !Array.isArray(result.data)) throw new Error(result?.message || 'Could not load refunds');
      setRefunds(result.data);
    } catch (err: any) { setError(err?.message || 'Could not load refunds'); }
  }, []);

  useEffect(() => {
    if (!key) return;
    try {
      const saved = localStorage.getItem(key);
      setPending(saved ? JSON.parse(saved) : null);
    } catch { setError('Cannot access saved requests. Refund submission is unavailable on this device.'); }
    void refresh();
  }, [key, refresh]);

  async function send(request: Request) {
    if (lock.current || !key) return;
    lock.current = true;
    setBusy(true); setError(''); setNotice('');
    try {
      if (!navigator.locks) throw new Error('This browser cannot safely coordinate refund requests. Use a supported browser.');
      await navigator.locks.request(key, { ifAvailable: true }, async browserLock => {
        if (!browserLock) throw new Error('A refund request is already being sent in another tab');
        const saved = localStorage.getItem(key);
        if (saved && JSON.parse(saved).requestId !== request.requestId) {
          setPending(JSON.parse(saved));
          throw new Error('Another request needs reconciliation first');
        }
        // Save before sending; retries after a lost response reuse the exact request.
        localStorage.setItem(key, JSON.stringify(request));
        setPending(request);
        const response: any = await api.post('/payments/refunds', request);
        if (!response?.success || !response.data) throw new Error(response?.message || 'Request outcome is unknown');
        localStorage.removeItem(key);
        setPending(null);
        setNotice('Request recorded as ' + response.data.state + '. Only PROCESSED confirms a refund.');
        setOrderId(''); setPaymentId(''); setAmount(''); setReason(''); setPreview(null);
        await refresh();
      });
    } catch (err: any) {
      setError((err?.message || 'Request outcome is unknown') + '. Check the ledger and provider before starting another request. Retry uses the same request ID.');
    } finally { lock.current = false; setBusy(false); }
  }

  async function checkBalance() {
    if (busy || !orderId.trim() || !/^pay_[A-Za-z0-9]+$/.test(paymentId.trim())) {
      setError('Enter a valid order ID and Razorpay payment ID first.'); return;
    }
    const requestedOrder = orderId.trim(), requestedPayment = paymentId.trim();
    setBusy(true); setError(''); setPreview(null);
    try {
      const response: any = await api.post('/payments/refunds/preview', { orderId: requestedOrder, paymentId: requestedPayment });
      if (!response?.success || !response.data) throw new Error(response?.message || 'Could not check balance');
      setPreview(response.data);
    } catch (err: any) { setError(err?.message || 'Could not check balance'); }
    finally { setBusy(false); }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !key || busy) return;
    if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) { setError('Enter a valid amount with at most two decimal places.'); return; }
    const paise = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(paise) || paise <= 0 || !/^pay_[A-Za-z0-9]+$/.test(paymentId.trim()) || reason.trim().length < 10 || !orderId.trim()) {
      setError('Enter a valid order ID, payment ID, amount and a reason of at least 10 characters.'); return;
    }
    if (!preview || preview.orderId !== orderId.trim() || preview.paymentId !== paymentId.trim() || paise > preview.availablePaise) {
      setError('Check the balance for this payment and enter an amount within the available estimate.'); return;
    }
    if (!window.confirm(`Request a test refund of ${money(paise)} for ${paymentId.trim()}? Confirm the payment and amount in Razorpay first.`)) return;
    await send({ requestId: crypto.randomUUID(), orderId: orderId.trim(), paymentId: paymentId.trim(), amountPaise: paise, reason: reason.trim() });
  }

  async function clearLocalRequest() {
    if (!pending || !key || busy || !navigator.locks) return;
    const confirmed = window.prompt('Only clear this after checking BOTH the Foodmart ledger and Razorpay. Clearing does not cancel a refund. To confirm, type the request ID shown below:\n' + pending.requestId);
    if (confirmed !== pending.requestId) return;
    setBusy(true);
    try {
      await navigator.locks.request(key, { ifAvailable: true }, async browserLock => {
        if (!browserLock) throw new Error('A request is being sent in another tab');
        const saved = localStorage.getItem(key);
        if (!saved || JSON.parse(saved).requestId !== pending.requestId) throw new Error('Saved request changed. Reload the page.');
        localStorage.removeItem(key);
        setPending(null);
        setNotice('Local request cleared. This did not cancel any provider refund.');
      });
    } catch (err: any) { setError(err?.message || 'Could not clear local request'); }
    finally { setBusy(false); }
  }

  async function retry(id: string) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const response: any = await api.post('/payments/refunds/' + encodeURIComponent(id) + '/retry', {});
      if (!response?.success) throw new Error(response?.message || 'Could not check refund');
      setNotice('Refund status: ' + response.data.state);
      await refresh();
    } catch (err: any) { setError(err?.message || 'Could not check refund'); }
    finally { lock.current = false; setBusy(false); }
  }

  if (!user || !['OWNER', 'MANAGER'].includes(user.role)) return <p className="p-4">Refund records are available to owners and managers.</p>;
  return (
    <main className="max-w-5xl space-y-6">
      <header><h1 className="text-2xl font-bold">Refunds</h1>
        <p className="mt-2 text-sm">Test account only. Check the original payment and existing refunds in Razorpay before requesting a refund. Pending or unknown does not mean money was returned.</p>
      </header>
      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-green-300 bg-green-50 p-3 text-sm">{notice}</p>}
      {user.role === 'OWNER' && (
        <section className="rounded-xl border p-4 space-y-4">
          <h2 className="font-bold">Request a test refund</h2>
          {pending ? (
            <div className="space-y-2 text-sm">
              <p>A request response was not confirmed on this device. Order: {pending.orderId}; payment: {pending.paymentId}; amount: {money(pending.amountPaise)}.</p>
              <p>Check the ledger and Razorpay before proceeding. Retry sends the same request ID and details.</p>
              <p className="break-all">Request ID: {pending.requestId}</p>
              <button disabled={busy} onClick={() => void send(pending)} className="rounded bg-amber-800 px-4 py-2 text-white disabled:opacity-50">Retry same request</button>
              <button disabled={busy} onClick={() => void clearLocalRequest()} className="ml-2 rounded border px-4 py-2 disabled:opacity-50">Clear after manual verification</button>
            </div>
          ) : (
            <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Foodmart order ID<input required value={orderId} onChange={e => { setOrderId(e.target.value); setPreview(null); }} className="mt-1 w-full rounded border p-2" /></label>
              <label className="text-sm">Razorpay payment ID<input required value={paymentId} onChange={e => { setPaymentId(e.target.value); setPreview(null); }} placeholder="pay_…" className="mt-1 w-full rounded border p-2" /></label>
              <div className="sm:col-span-2">
                <button type="button" disabled={busy} onClick={() => void checkBalance()} className="rounded border px-3 py-2 text-sm disabled:opacity-50">Check refundable balance</button>
                {preview && preview.orderId === orderId.trim() && preview.paymentId === paymentId.trim() && (
                  <p role="status" className="mt-2 text-sm">Captured {money(preview.capturedPaise)} · Provider refunded {money(preview.providerRefundedPaise)} · Pending or uncertain {money(preview.reservedPaise)} · Available estimate {money(preview.availablePaise)}. Checked {new Date(preview.checkedAt).toLocaleString()}. Balance may change; it is checked again on submission.</p>
                )}
              </div>
              <label className="text-sm">Amount in rupees<input required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 w-full rounded border p-2" /></label>
              <label className="text-sm">Reason<input required minLength={10} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className="mt-1 w-full rounded border p-2" /></label>
              <button disabled={busy || !key} className="w-fit rounded bg-amber-800 px-4 py-2 text-white disabled:opacity-50">Review and request refund</button>
            </form>
          )}
        </section>
      )}
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-bold">Recent refund ledger</h2><button onClick={() => void refresh()} disabled={busy} className="rounded border px-3 py-2 text-sm">Refresh</button></div>
        {refunds.length === 0 && <p className="text-sm">No refunds shown. Refresh if you expected a request.</p>}
        {refunds.map(refund => <article key={refund.id} className="rounded-xl border p-4 text-sm space-y-1">
          <div className="flex flex-wrap justify-between gap-2"><strong>{money(refund.amountPaise)} · {refund.state}</strong><time>{new Date(refund.createdAt).toLocaleString()}</time></div>
          <p className="break-all">Order: {refund.orderId} · Payment: {refund.paymentId}</p>
          {refund.providerRefundId && <p className="break-all">Provider refund: {refund.providerRefundId}</p>}
          <p>Reason: {refund.reason}</p>
          {refund.events?.some(e => e.eventType === 'PROVIDER_STATUS_CONFLICT') && <p className="font-semibold text-red-700">Provider status conflict: review this refund in Razorpay.</p>}
          {user.role === 'OWNER' && ['REQUESTED', 'UNKNOWN', 'PENDING'].includes(refund.state) && <button disabled={busy} onClick={() => void retry(refund.id)} className="mt-2 rounded border px-3 py-2 disabled:opacity-50">Check or retry</button>}
        </article>)}
      </section>
    </main>
  );
}
