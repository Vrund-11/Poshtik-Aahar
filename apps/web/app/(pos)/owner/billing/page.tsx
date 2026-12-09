'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@foodmart/shared';

export default function OwnerBillingPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<'MONTHLY' | 'YEARLY' | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res: any = await api.get('/billing/status');
      if (res.success) setData(res.data);
    } catch (e: any) {
      setErr(e.message || 'Failed to load billing status');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleUpgrade = async (billingCycle: 'MONTHLY' | 'YEARLY') => {
    setProcessing(billingCycle);
    setErr('');
    setMsg('');
    try {
      const res: any = await api.post('/billing/checkout', { billingCycle });
      const { razorpayOrderId, amountPaise, keyId, mockMode } = res.data;

      if (mockMode) {
        await api.post('/billing/verify', {
          razorpayOrderId,
          razorpayPaymentId: `pay_saas_mock_${Date.now()}`,
        });
        setMsg(`Growth Plan (${billingCycle}) activated!`);
        await loadStatus();
        return;
      }

      if (typeof window !== 'undefined' && !(window as any).Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://checkout.razorpay.com/v1/checkout.js';
          s.onload = () => resolve();
          s.onerror = () => reject(new Error('Unable to load Razorpay SDK'));
          document.body.appendChild(s);
        });
      }

      const RazorpayCtor = (window as any).Razorpay;
      await new Promise<void>((resolve, reject) => {
        const rzp = new RazorpayCtor({
          key: keyId,
          amount: amountPaise,
          currency: 'INR',
          name: 'PostiKK Aaharr SaaS',
          description: billingCycle === 'YEARLY' ? 'Growth Yearly (₹4,999)' : 'Growth Monthly (₹499)',
          order_id: razorpayOrderId,
          handler: async (resp: any) => {
            try {
              await api.post('/billing/verify', {
                razorpayOrderId: resp.razorpay_order_id,
                razorpayPaymentId: resp.razorpay_payment_id,
                razorpaySignature: resp.razorpay_signature,
              });
              resolve();
            } catch (e) {
              reject(e);
            }
          },
          modal: { ondismiss: () => reject(new Error('Checkout dismissed')) },
        });
        rzp.open();
      });
      setMsg(`Growth Plan (${billingCycle}) activated!`);
      await loadStatus();
    } catch (e: any) {
      setErr(e.message || 'Upgrade failed');
    } finally {
      setProcessing(null);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm text-on-surface-variant">Loading plan details...</div>;
  }

  return (
    <div className="space-y-lg max-w-4xl">
      <div>
        <h2 className="font-headline-lg text-headline-lg text-primary">Plan & Billing</h2>
        <p className="text-sm text-on-surface-variant">
          Start free forever up to 5 tables, or unlock unlimited tables, branches, CRM & ERP for ₹499/month.
        </p>
      </div>

      {msg && (
        <div className="p-4 rounded-xl bg-emerald-100 border border-emerald-400 text-emerald-900 text-sm font-bold">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-4 rounded-xl bg-error-container border border-error text-on-error-container text-sm font-bold">
          {err}
        </div>
      )}

      {data && (
        <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/40 grid grid-cols-1 sm:grid-cols-3 gap-md">
          <div>
            <p className="text-xs uppercase font-bold text-on-surface-variant">Active Plan</p>
            <p className="font-headline-sm text-2xl text-primary mt-1">{data.effectivePlan}</p>
            <p className="text-xs text-on-surface-variant mt-0.5">Status: {data.restaurant?.status}</p>
          </div>
          <div>
            <p className="text-xs uppercase font-bold text-on-surface-variant">Tables Used</p>
            <p className="font-headline-sm text-2xl mt-1">
              {data.activeTables} {data.tableCap ? `/ ${data.tableCap}` : '(Unlimited)'}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase font-bold text-on-surface-variant">Valid Until</p>
            <p className="font-headline-sm text-lg mt-1">
              {data.restaurant?.planExpiresAt
                ? new Date(data.restaurant.planExpiresAt).toLocaleDateString('en-IN')
                : data.restaurant?.trialEndsAt
                  ? `Trial ends ${new Date(data.restaurant.trialEndsAt).toLocaleDateString('en-IN')}`
                  : 'Free Forever'}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
        <div className="bg-surface-container-lowest p-lg rounded-xl border border-outline-variant flex flex-col justify-between space-y-md">
          <div>
            <span className="text-xs uppercase font-bold px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container">
              Monthly
            </span>
            <h3 className="font-headline-sm text-2xl mt-3">₹499 / month</h3>
            <p className="text-xs text-on-surface-variant mt-1">
              Unlimited tables, Multi-branch menu sync, Split GST + WhatsApp bills, Offers/Tiers, Inventory & Staff HR.
            </p>
          </div>
          <button
            onClick={() => handleUpgrade('MONTHLY')}
            disabled={processing !== null}
            className="w-full py-3 rounded-full bg-primary text-on-primary font-bold text-sm"
          >
            {processing === 'MONTHLY' ? 'Activating...' : 'Upgrade Monthly (₹499)'}
          </button>
        </div>

        <div className="bg-[#fff2e6] p-lg rounded-xl border-2 border-primary flex flex-col justify-between space-y-md">
          <div>
            <span className="text-xs uppercase font-bold px-3 py-1 rounded-full bg-primary text-on-primary">
              Best Value · Save 17%
            </span>
            <h3 className="font-headline-sm text-2xl mt-3">₹4,999 / year</h3>
            <p className="text-xs text-on-surface-variant mt-1">
              Full PostiKK Aaharr Growth OS (~₹416/mo effective) with priority WhatsApp onboarding support.
            </p>
          </div>
          <button
            onClick={() => handleUpgrade('YEARLY')}
            disabled={processing !== null}
            className="w-full py-3 rounded-full bg-on-surface text-surface font-bold text-sm"
          >
            {processing === 'YEARLY' ? 'Activating...' : 'Upgrade Yearly (₹4,999)'}
          </button>
        </div>
      </div>

      {data?.history?.length > 0 && (
        <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/40">
          <h3 className="font-headline-sm text-sm uppercase text-primary mb-3">Payment History</h3>
          <div className="space-y-2 text-xs">
            {data.history.map((h: any) => (
              <div key={h.id} className="flex justify-between items-center py-2 border-b border-outline-variant/20">
                <div>
                  <span className="font-bold">{h.plan} ({h.billingCycle})</span>
                  <span className="ml-2 text-on-surface-variant">{h.razorpayOrderId}</span>
                </div>
                <div className="font-bold">
                  ₹{Number(h.amountInr)} · {h.status}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
