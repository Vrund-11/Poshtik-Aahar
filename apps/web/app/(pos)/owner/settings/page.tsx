'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import { useAuth } from '../../context/AuthContext';

export default function BusinessSettingsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  // Tax Config
  const [taxEnabled, setTaxEnabled] = useState(true);
  const [cgstPercent, setCgstPercent] = useState('2.5');
  const [sgstPercent, setSgstPercent] = useState('2.5');
  const [serviceChargePercent, setServiceChargePercent] = useState('0');

  // Loyalty Config
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(true);
  const [pointsPerHundred, setPointsPerHundred] = useState('1');

  // Restaurant Compliance, UPI & Social Profile
  const [securityMode, setSecurityMode] = useState<'OPEN' | 'VERIFY_CODE' | 'PREPAID_FIRST'>('VERIFY_CODE');
  const [gstin, setGstin] = useState('');
  const [fssaiNumber, setFssaiNumber] = useState('');
  const [upiId, setUpiId] = useState('');
  const [upiName, setUpiName] = useState('');
  const [googleReviewUrl, setGoogleReviewUrl] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [razorpayKeyId, setRazorpayKeyId] = useState('');
  const [razorpaySecret, setRazorpaySecret] = useState('');
  const [hasRzpSecret, setHasRzpSecret] = useState(false);
  const [razorpayWebhookSecret, setRazorpayWebhookSecret] = useState('');
  const [hasWebhookSecret, setHasWebhookSecret] = useState(false);
  const [webhookPath, setWebhookPath] = useState('');
  const [onlinePayEnabled, setOnlinePayEnabled] = useState(false);
  const [kotPrinterTarget, setKotPrinterTarget] = useState('');
  const [billPrinterTarget, setBillPrinterTarget] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setKotPrinterTarget(localStorage.getItem('foodmart_print_bridge_kot') || '');
      setBillPrinterTarget(localStorage.getItem('foodmart_print_bridge_bill') || '');
    }
  }, []);

  useEffect(() => {
    const fetchAll = async () => {
      if (!user?.restaurantId) return;
      try {
        const [taxRes, loyRes, restRes, gwRes] = await Promise.all([
          api.get<any>('/owner/tax'),
          api.get<any>('/owner/loyalty'),
          api.get<any>(`/restaurants/${user.restaurantId}`),
          api.get<any>('/owner/payment-gateway').catch(() => ({ success: false })),
        ]);
        if (gwRes?.success && gwRes.data) {
          setRazorpayKeyId(gwRes.data.razorpayKeyId || '');
          setHasRzpSecret(Boolean(gwRes.data.hasSecret));
          setHasWebhookSecret(Boolean(gwRes.data.hasWebhookSecret));
          setWebhookPath(gwRes.data.webhookPath || `/api/v1/payments/razorpay/webhook/${user.restaurantId}`);
          setOnlinePayEnabled(Boolean(gwRes.data.onlinePayEnabled));
        }
        if (taxRes.success && taxRes.data) {
          setTaxEnabled(Boolean(taxRes.data.isActive));
          setCgstPercent(String(taxRes.data.cgstPercent ?? 2.5));
          setSgstPercent(String(taxRes.data.sgstPercent ?? 2.5));
          setServiceChargePercent(String(taxRes.data.serviceChargePercent ?? 0));
        }
        if (loyRes.success && loyRes.data) {
          setLoyaltyEnabled(Boolean(loyRes.data.isActive));
          setPointsPerHundred(String(loyRes.data.pointsPerHundred ?? 1));
        }
        if (restRes.success && restRes.data) {
          setSecurityMode(restRes.data.securityMode || 'VERIFY_CODE');
          setGstin(restRes.data.gstin || '');
          setFssaiNumber(restRes.data.fssaiNumber || '');
          setUpiId(restRes.data.upiId || '');
          setUpiName(restRes.data.upiName || '');
          setGoogleReviewUrl(restRes.data.googleReviewUrl || '');
          setInstagramUrl(restRes.data.instagramUrl || '');
          setWhatsappPhone(restRes.data.whatsappPhone || '');
        }
      } catch (e) {
        console.error('Failed to load settings:', e);
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, [user?.restaurantId]);

  const handleSave = async () => {
    setSaving(true);
    setMsg('');
    try {
      const cgst = Number(cgstPercent || 0);
      const sgst = Number(sgstPercent || 0);
      await Promise.all([
        api.patch('/owner/tax', {
          gstPercent: cgst + sgst,
          cgstPercent: cgst,
          sgstPercent: sgst,
          serviceChargePercent: Number(serviceChargePercent || 0),
          isActive: taxEnabled,
        }),
        api.patch('/owner/loyalty', {
          pointsPerHundred: Number(pointsPerHundred || 0),
          isActive: loyaltyEnabled,
        }),
        api.patch('/owner/profile', {
          securityMode,
          gstin,
          fssaiNumber,
          upiId,
          upiName,
          googleReviewUrl,
          instagramUrl,
          whatsappPhone,
        }),
        api.patch('/owner/payment-gateway', {
          razorpayKeyId,
          ...(razorpaySecret.trim() ? { razorpaySecret } : {}),
          ...(razorpayWebhookSecret.trim() ? { razorpayWebhookSecret } : {}),
          onlinePayEnabled,
        }),
      ]);
      if (typeof window !== 'undefined') {
        localStorage.setItem('foodmart_print_bridge_kot', kotPrinterTarget.trim());
        localStorage.setItem('foodmart_print_bridge_bill', billPrinterTarget.trim());
      }
      if (razorpaySecret.trim()) {
        setHasRzpSecret(true);
        setRazorpaySecret('');
      }
      if (razorpayWebhookSecret.trim()) {
        setHasWebhookSecret(true);
        setRazorpayWebhookSecret('');
      }
      setMsg('Settings saved successfully.');
    } catch (err: any) {
      setMsg(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-md animate-pulse">
        <div className="h-8 bg-surface-container rounded-lg w-48" />
        <div className="h-64 bg-surface-container rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <p className="text-xs font-medium text-[#7C665B]">Compliance & Payments</p>
          <h1 className="text-2xl font-bold text-[#1F1B10] tracking-tight">Business Settings</h1>
          <p className="text-xs text-[#5B4B41] mt-0.5">
            GST rates, Direct UPI QR, QR security mode, FSSAI/GSTIN, and printer bridge.
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="fm-btn px-4 py-2 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg text-xs font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save All Settings'}
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-[#FFF1EB] border border-[#FAD4C5] text-[#B02F00] text-xs font-semibold">
          {msg}
        </div>
      )}

      {/* QR Security Mode */}
      <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-md">
        <h3 className="font-headline-sm text-sm uppercase text-primary">Table QR Ordering Mode</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-sm">
          {[
            { mode: 'OPEN', label: 'Open (Zero Friction)', desc: 'Scan QR -> menu opens instantly.' },
            { mode: 'VERIFY_CODE', label: 'Mode B (2-Digit Verify)', desc: '1-time staff code unlocks whole meal.' },
            { mode: 'PREPAID_FIRST', label: 'Prepaid First', desc: 'Pay UPI/counter before kitchen ticket.' },
          ].map((opt) => (
            <button
              key={opt.mode}
              type="button"
              onClick={() => setSecurityMode(opt.mode as any)}
              className={`p-md rounded-xl border text-left transition-all ${
                securityMode === opt.mode
                  ? 'border-primary bg-primary/10'
                  : 'border-outline-variant bg-surface'
              }`}
            >
              <p className="font-headline-sm text-xs uppercase">{opt.label}</p>
              <p className="text-[11px] text-on-surface-variant mt-1">{opt.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* GST & Tax Configuration */}
      <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-md">
        <div className="flex justify-between items-center">
          <h3 className="font-headline-sm text-sm uppercase text-primary">GST & Service Charge</h3>
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input type="checkbox" checked={taxEnabled} onChange={(e) => setTaxEnabled(e.target.checked)} />
            Enable GST
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">CGST (%)</label>
            <input
              type="number"
              step="0.1"
              value={cgstPercent}
              onChange={(e) => setCgstPercent(e.target.value)}
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">SGST (%)</label>
            <input
              type="number"
              step="0.1"
              value={sgstPercent}
              onChange={(e) => setSgstPercent(e.target.value)}
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Service Charge (%)</label>
            <input
              type="number"
              step="0.5"
              value={serviceChargePercent}
              onChange={(e) => setServiceChargePercent(e.target.value)}
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5 text-sm"
            />
          </div>
        </div>
      </div>

      {/* UPI, GSTIN, FSSAI & Growth Links */}
      <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-md">
        <h3 className="font-headline-sm text-sm uppercase text-primary">Invoice Compliance, Direct UPI & Social</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-md text-xs">
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">GSTIN</label>
            <input
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              placeholder="24ABCDE1234F1Z5"
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">FSSAI Number</label>
            <input
              value={fssaiNumber}
              onChange={(e) => setFssaiNumber(e.target.value)}
              placeholder="10724000000000"
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Merchant UPI ID (0% Fee)</label>
            <input
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="restaurant@okicici"
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">UPI Display Name</label>
            <input
              value={upiName}
              onChange={(e) => setUpiName(e.target.value)}
              placeholder="Spice Garden"
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Google Review URL</label>
            <input
              value={googleReviewUrl}
              onChange={(e) => setGoogleReviewUrl(e.target.value)}
              placeholder="https://g.page/r/..."
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Instagram URL</label>
            <input
              value={instagramUrl}
              onChange={(e) => setInstagramUrl(e.target.value)}
              placeholder="https://instagram.com/..."
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">WhatsApp Phone</label>
            <input
              value={whatsappPhone}
              onChange={(e) => setWhatsappPhone(e.target.value)}
              placeholder="9876543210"
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Loyalty Points per ₹100</label>
            <div className="flex items-center gap-3">
              <input
                type="number"
                step="0.5"
                value={pointsPerHundred}
                onChange={(e) => setPointsPerHundred(e.target.value)}
                className="flex-1 bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
              />
              <label className="flex items-center gap-1 font-bold">
                <input type="checkbox" checked={loyaltyEnabled} onChange={(e) => setLoyaltyEnabled(e.target.checked)} />
                On
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Razorpay Prepaid Gateway & Silent Print Bridge */}
      <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-md">
        <div className="flex justify-between items-center">
          <h3 className="font-headline-sm text-sm uppercase text-primary">Razorpay Prepaid Gateway (Optional)</h3>
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input type="checkbox" checked={onlinePayEnabled} onChange={(e) => setOnlinePayEnabled(e.target.checked)} />
            Enable Online Checkout
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-md text-xs">
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Razorpay Key ID</label>
            <input
              value={razorpayKeyId}
              onChange={(e) => setRazorpayKeyId(e.target.value)}
              placeholder="rzp_live_xxxxxxxx"
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">
              Razorpay Key Secret {hasRzpSecret ? '(Encrypted & Saved ✓)' : ''}
            </label>
            <input
              type="password"
              value={razorpaySecret}
              onChange={(e) => setRazorpaySecret(e.target.value)}
              placeholder={hasRzpSecret ? 'Enter new secret to replace' : 'Paste Razorpay secret'}
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">
              Razorpay Webhook Secret {hasWebhookSecret ? '(Encrypted & Saved ✓)' : ''}
            </label>
            <input
              type="password"
              value={razorpayWebhookSecret}
              onChange={(e) => setRazorpayWebhookSecret(e.target.value)}
              placeholder={hasWebhookSecret ? 'Enter new webhook secret to replace' : 'Paste Razorpay webhook secret'}
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">
              Your Dedicated Razorpay Webhook URL
            </label>
            <div className="flex gap-2">
              <input
                readOnly
                value={`${typeof window !== 'undefined' ? window.location.origin : ''}${webhookPath || `/api/v1/payments/razorpay/webhook/${user?.restaurantId || ''}`}`}
                className="flex-1 bg-surface border border-outline-variant rounded-xl px-3 py-2.5 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => {
                  const full = `${window.location.origin}${webhookPath || `/api/v1/payments/razorpay/webhook/${user?.restaurantId || ''}`}`;
                  navigator.clipboard?.writeText(full);
                  setMsg('Copied per-restaurant Razorpay webhook URL.');
                }}
                className="px-3 py-2 rounded-xl border border-outline-variant bg-surface font-bold shrink-0"
              >
                Copy
              </button>
            </div>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Kitchen Printer Target (Print Bridge)</label>
            <input
              value={kotPrinterTarget}
              onChange={(e) => setKotPrinterTarget(e.target.value)}
              placeholder="tcp://192.168.1.50:9100"
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Counter Bill Printer Target</label>
            <input
              value={billPrinterTarget}
              onChange={(e) => setBillPrinterTarget(e.target.value)}
              placeholder="\\\\localhost\\POS80"
              className="w-full bg-surface border border-outline-variant rounded-xl px-4 py-2.5"
            />
          </div>
        </div>
        <div className="pt-2 border-t border-outline-variant/20 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-on-surface-variant">Receive phone alerts even when PostiKK Aaharr tab is closed (Web Push VAPID).</span>
          <button
            type="button"
            onClick={async () => {
              try {
                if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
                  setMsg('Web Push not supported in this browser.');
                  return;
                }
                const keyRes: any = await api.get('/owner/push/vapid-public-key');
                const vapidKey = keyRes?.data?.publicKey;
                if (!vapidKey) {
                  setMsg('Configure VAPID keys on backend to enable background push notifications.');
                  return;
                }
                const reg = await navigator.serviceWorker.ready;
                const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey });
                const subJson = sub.toJSON();
                await api.post('/owner/push/subscribe', {
                  endpoint: sub.endpoint,
                  keys: subJson.keys,
                });
                setMsg('Background Web Push enabled for this device!');
              } catch (err: any) {
                setMsg(err.message || 'Push opt-in cancelled or blocked.');
              }
            }}
            className="px-4 py-2 rounded-full bg-surface border border-outline-variant font-bold"
          >
            Enable Push Alerts
          </button>
        </div>
      </div>
    </div>
  );
}
