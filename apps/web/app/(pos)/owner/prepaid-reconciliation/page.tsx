'use client';

import { useEffect, useState } from 'react';
import { api } from '@foodmart/shared';
import { useAuthStore } from '../../stores/authStore';

// Parse decimal money without floating-point rounding.
function paise(value: string, signed: boolean): number | null {
  const match = (signed ? /^(-?)(\d+)(?:\.(\d{1,2}))?$/ : /^(\+?)(\d+)(?:\.(\d{1,2}))?$/).exec(value.trim());
  if (!match) return null;
  const amount = Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0'));
  const result = match[1] === '-' ? -amount : amount;
  return Number.isSafeInteger(result) ? result : null;
}

export default function PrepaidReconciliationPage() {
  const user = useAuthStore(s => s.user);
  const [sessionId, setSessionId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [service, setService] = useState('');
  const [roundOff, setRoundOff] = useState('');
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setSessionId((query.get('sessionId') || '').slice(0, 200));
    setOrderId((query.get('orderId') || '').slice(0, 200));
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || user?.role !== 'OWNER') return;
    const servicePaise = paise(service, false);
    const roundOffPaise = paise(roundOff, true);
    if (!sessionId.trim() || !orderId.trim() || servicePaise === null || servicePaise < 0 ||
        servicePaise > 999999999 || roundOffPaise === null || Math.abs(roundOffPaise) > 50 ||
        evidence.trim().length < 10 || evidence.trim().length > 500) {
      setError('Enter valid IDs, amounts and an original record reference of 10 to 500 characters. Round-off must be between -₹0.50 and ₹0.50.');
      return;
    }
    if (!window.confirm('Have you checked these exact charges against the original receipt or records? This action records your reference and cannot be edited here.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response: any = await api.post('/sessions/' + encodeURIComponent(sessionId.trim()) + '/prepaid-reconciliation', {
        orderId: orderId.trim(), servicePaise, roundOffPaise, evidenceReference: evidence.trim(),
      });
      if (!response?.success) throw new Error(response?.message || 'Could not reconcile this order');
      setNotice('Original charges recorded. Return to the table and refresh the bill before settlement.');
      setSessionId(''); setOrderId(''); setService(''); setRoundOff(''); setEvidence('');
    } catch (err: any) {
      setError((err?.message || 'The result could not be confirmed') + '. Refresh the table bill and check the record before retrying.');
    } finally { setBusy(false); }
  }

  if (!user || user.role !== 'OWNER') return <p className="p-4">This action is available to the restaurant owner.</p>;
  return (
    <main className="max-w-2xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-primary">Restore historical prepaid charges</h1>
        <p className="mt-2 text-sm text-on-surface-variant">Use this only when an older prepaid table order is blocked because its original charges are missing. Copy the exact service charge and round-off from the original receipt or accounting record. Current tax settings cannot establish the original charges.</p>
        <p className="mt-2 text-sm text-on-surface-variant">The order must belong to an open table session with a confirmed payment. Your reference and amounts are recorded for review.</p>
      </header>
      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-green-300 bg-green-50 p-3 text-sm">{notice}</p>}
      <form onSubmit={submit} className="space-y-4 rounded-xl border border-outline p-4">
        <label className="block text-sm font-semibold">Table session ID
          <input required maxLength={200} value={sessionId} onChange={e => setSessionId(e.target.value)} className="mt-1 block w-full rounded border p-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Prepaid order ID
          <input required maxLength={200} value={orderId} onChange={e => setOrderId(e.target.value)} className="mt-1 block w-full rounded border p-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Original service charge (₹)
          <input required inputMode="decimal" placeholder="0.00" value={service} onChange={e => setService(e.target.value)} className="mt-1 block w-full rounded border p-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Original round-off (₹)
          <input required inputMode="decimal" placeholder="0.00 or -0.50" value={roundOff} onChange={e => setRoundOff(e.target.value)} className="mt-1 block w-full rounded border p-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">Original receipt or record reference
          <textarea required minLength={10} maxLength={500} value={evidence} onChange={e => setEvidence(e.target.value)} className="mt-1 block w-full rounded border p-2 font-normal" />
        </label>
        <button disabled={busy} className="rounded bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Recording…' : 'Review and record charges'}</button>
      </form>
    </main>
  );
}
