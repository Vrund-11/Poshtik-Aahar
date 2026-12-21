'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { useSessionStore } from '../../../stores/sessionStore';
import { useTableStream } from '../../../hooks/useTableStream';
import { useRealtimeStore } from '../../../stores/realtimeStore';
import QrCodeImg from '../../../components/QrCodeImg';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  selectedModifiers?: Array<{ name: string; price: number }>;
}

interface Order {
  id: string;
  status: string;
  paymentStatus?: string;
  gatewayOrderId?: string | null;
  subtotal: number;
  cgstAmount?: number;
  sgstAmount?: number;
  items: OrderItem[];
}

export default function DineInBillPage() {
  const { sessionId } = useParams();
  const router = useRouter();
  const { activeSession, refreshSession, claimPayment } = useSessionStore();
  const liveSessionStatus = useRealtimeStore((s) => s.sessionStatus);

  const [sessionData, setSessionData] = useState<any>(null);
  const [billPreview, setBillPreview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paymentState, setPaymentState] = useState<'idle' | 'verifying' | 'notified'>('idle');
  const [sseConnected, setSseConnected] = useState(false);

  // Loyalty & Reward Auto-Apply / Swap / Remove
  const [rewardEval, setRewardEval] = useState<any>(null);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [rewardErr, setRewardErr] = useState('');
  const [applyingReward, setApplyingReward] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [useWalletPts, setUseWalletPts] = useState(false);
  const [rewardsSynced, setRewardsSynced] = useState(false);

  const handleApplyReward = async (opts: {
    rewardCode?: string;
    skipAuto?: boolean;
    redeemPoints?: number;
  }) => {
    const id = (activeSession?.id || sessionId) as string;
    const restId = sessionData?.table?.floor?.branch?.restaurantId || activeSession?.restaurantId;
    if (!id || !restId) return;
    setApplyingReward(true);
    setRewardErr('');
    try {
      const storedToken =
        typeof window !== 'undefined' ? localStorage.getItem(`foodmart_loyalty_${restId}`) || '' : '';
      const res: any = await api.post('/loyalty/apply-to-session', {
        sessionId: id,
        loyaltyToken: storedToken || undefined,
        rewardCode: opts.rewardCode || undefined,
        skipAuto: opts.skipAuto,
        redeemPoints: opts.redeemPoints,
      });
      if (res.success && res.data) {
        setRewardEval(res.data.evaluation);
        if (res.data.previewTotals) setBillPreview(res.data.previewTotals);
        if (opts.rewardCode && !res.data.evaluation?.appliedRewardCode) {
          setRewardErr(`Code "${opts.rewardCode}" is invalid, expired, or already used.`);
        }
      }
    } catch (err: any) {
      setRewardErr(err?.message || 'Could not apply reward');
    } finally {
      setApplyingReward(false);
      setRewardsSynced(true);
    }
  };

  const handleRequestPrintedBill = async () => {
    const id = (activeSession?.id || sessionId) as string;
    if (!id) return;
    try {
      const billRes: any = await api.post(`/sessions/${id}/request-bill`);
      if (billRes.success && billRes.data) setBillPreview(billRes.data);
      await loadBillData();
    } catch {}
  };

  useTableStream((activeSession?.id || (sessionId as string)) || null, setSseConnected);

  const loadBillData = async () => {
    const id = (activeSession?.id || sessionId) as string;
    if (!id) return;
    try {
      const res: any = await api.get(`/sessions/${id}`);
      if (res.success && res.data) {
        setError('');
        setSessionData(res.data);
        if (res.data.previewTotals) setBillPreview(res.data.previewTotals);
        if (res.data.status === 'PAYMENT_PENDING') setPaymentState('notified');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load bill');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!activeSession) {
      refreshSession().then(() => loadBillData());
    } else {
      loadBillData();
    }
  }, [activeSession?.id, sessionId]);

  useEffect(() => {
    if (!sessionData || sessionData.status === 'CLOSED') return;
    const interval = window.setInterval(() => { void loadBillData(); }, 10_000);
    return () => window.clearInterval(interval);
  }, [sessionData?.id, sessionData?.status, activeSession?.id, sessionId]);

  useEffect(() => {
    const restId = sessionData?.table?.floor?.branch?.restaurantId || activeSession?.restaurantId;
    if (!sessionData || !restId || rewardsSynced) return;
    if (sessionData.orders?.length === 0 || sessionData.previewTotals?.amountDue === 0) return;
    const isSkipped = sessionData.appliedRewardLabel === '__SKIPPED__';
    handleApplyReward({
      skipAuto: isSkipped,
      redeemPoints: Number(sessionData.loyaltyPointsUsed || 0),
    });
  }, [sessionData, activeSession?.restaurantId, rewardsSynced]);

  useEffect(() => {
    const currentStatus = liveSessionStatus || sessionData?.status || activeSession?.status;
    if (currentStatus === 'CLOSED') {
      const token = sessionData?.billToken || activeSession?.billToken;
      if (token) router.push(`/bill/${token}`);
      else router.push(`/dine-in/${sessionId}/success`);
    }
  }, [liveSessionStatus, sessionData?.status, activeSession?.status, sessionId, router]);

  const handleClaimPayment = async (method: 'UPI' | 'CASH') => {
    setPaymentState('verifying');
    setError('');
    try {
      await claimPayment(method);
      setPaymentState('notified');
    } catch (err: any) {
      setError(err.message || 'Failed to notify payment. Please try again.');
      setPaymentState('idle');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!sessionData) {
    return <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center p-4"><div role="alert" className="max-w-sm rounded-xl border border-red-200 bg-white p-5 text-center space-y-3"><h1 className="font-bold">Bill unavailable</h1><p className="text-sm text-red-700">{error || 'Could not load your table bill.'}</p><button type="button" className="rounded-lg bg-[#B02F00] px-4 py-2 text-sm font-semibold text-white" onClick={() => { setLoading(true); void loadBillData(); }}>Retry</button></div></div>;
  }

  const orders: Order[] = (sessionData?.orders || []).filter(
    (o: Order) => o.status !== 'CANCELLED' && (!o.gatewayOrderId || o.paymentStatus === 'CONFIRMED')
  );
  const consolidatedItems: Record<string, { quantity: number; totalPrice: number; unitPrice: number }> = {};

  orders.forEach((order) => {
    order.items.forEach((item) => {
      const modsStr = item.selectedModifiers?.length ? item.selectedModifiers.map((m) => m.name).join(', ') : '';
      const key = item.name + (modsStr ? ` (${modsStr})` : '');
      if (consolidatedItems[key]) {
        consolidatedItems[key].quantity += item.quantity;
        consolidatedItems[key].totalPrice += Number(item.totalPrice);
      } else {
        consolidatedItems[key] = {
          quantity: item.quantity,
          totalPrice: Number(item.totalPrice),
          unitPrice: Number(item.unitPrice),
        };
      }
    });
  });

  const preview = billPreview || sessionData?.previewTotals;
  const subtotal = preview?.subtotal ?? orders.reduce((sum, o) => sum + Number(o.subtotal), 0);
  const discountAmount = preview?.discountAmount ?? Number(sessionData?.discountAmount || 0);
  const serviceCharge = preview?.serviceCharge ?? Number(sessionData?.serviceCharge || 0);
  const cgstAmount = preview?.cgstAmount ?? Number(sessionData?.cgstAmount || 0);
  const sgstAmount = preview?.sgstAmount ?? Number(sessionData?.sgstAmount || 0);
  const roundOff = preview?.roundOff ?? Number(sessionData?.roundOff || 0);
  const grandTotal =
    preview?.grandTotal ??
    (Number(sessionData?.grandTotal || 0) || Math.round(subtotal - discountAmount + serviceCharge + cgstAmount + sgstAmount));

  const amountDue = Number(preview?.amountDue ?? grandTotal);
  const prepaidAmount = Number(preview?.prepaidAmount ?? 0);
  const paymentPending = Boolean(preview?.paymentPending);
  const restaurant = sessionData?.table?.floor?.branch?.restaurant;
  const tableNumber = sessionData?.table?.number ?? activeSession?.tableNumber ?? '?';
  const restaurantName = restaurant?.name ?? activeSession?.restaurantName ?? 'Restaurant';
  const upiId = restaurant?.upiId;
  const upiName = restaurant?.upiName || restaurantName;
  const upiUri = upiId && amountDue > 0 && !paymentPending && paymentState === 'idle'
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(upiName)}&am=${amountDue.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Table-${tableNumber}`)}`
    : '';

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-3xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href={`/dine-in/${sessionId}/tracking`} className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <h1 className="text-base font-bold text-[#1F1B10] truncate">{restaurantName}</h1>
          </div>
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${sseConnected ? 'bg-[#15803D]' : 'bg-[#8C766D]'}`} />
            <span className="px-2.5 py-1 rounded-md bg-[#B02F00] text-white text-xs font-semibold tabular-nums">
              Table {tableNumber}
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 md:px-6 pt-6 space-y-5">
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-xs p-3 rounded-lg font-medium">
            {error}
          </div>
        )}

        <section className="bg-white border border-[#E7DDD0] rounded-xl p-5 md:p-6 space-y-4">
          <div className="flex justify-between items-center border-b border-[#EFE7DA] pb-3">
            <h2 className="text-sm font-bold text-[#1F1B10]">Consolidated GST Bill</h2>
            {restaurant?.gstin && (
              <span className="text-[11px] font-mono text-[#7C665B]">GSTIN: {restaurant.gstin}</span>
            )}
          </div>

          <div className="divide-y divide-[#F6F0E4]">
            {Object.entries(consolidatedItems).map(([key, item]) => (
              <div key={key} className="py-2 flex justify-between items-start text-xs">
                <div>
                  <p className="font-semibold text-[#1F1B10]">{key}</p>
                  <p className="text-[#7C665B] tabular-nums">₹{item.unitPrice} × {item.quantity}</p>
                </div>
                <span className="font-semibold text-[#1F1B10] tabular-nums">₹{item.totalPrice.toFixed(2)}</span>
              </div>
            ))}
          </div>

          <div className="border-t border-[#E7DDD0] pt-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#5B4B41]">
              <span>Subtotal</span>
              <span className="tabular-nums">₹{subtotal.toFixed(2)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-[#15803D]">
                <span>Discount</span>
                <span className="tabular-nums">− ₹{discountAmount.toFixed(2)}</span>
              </div>
            )}
            {serviceCharge > 0 && (
              <div className="flex justify-between text-[#5B4B41]">
                <span>Service Charge</span>
                <span className="tabular-nums">₹{serviceCharge.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-[#5B4B41]">
              <span>CGST ({preview?.cgstPercent ?? 0}%)</span>
              <span className="tabular-nums">₹{cgstAmount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-[#5B4B41]">
              <span>SGST ({preview?.sgstPercent ?? 0}%)</span>
              <span className="tabular-nums">₹{sgstAmount.toFixed(2)}</span>
            </div>
            {roundOff !== 0 && (
              <div className="flex justify-between text-[#5B4B41]">
                <span>Round Off</span>
                <span className="tabular-nums">{roundOff > 0 ? `+ ₹${roundOff.toFixed(2)}` : `− ₹${Math.abs(roundOff).toFixed(2)}`}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold text-[#1F1B10] border-t border-dashed border-[#DDD2C3] pt-2.5 tabular-nums">
              <span>Grand Total</span>
              <span className="text-[#B02F00]">₹{grandTotal}</span>
            </div>
            {prepaidAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Already paid online</span>
                <span>₹{prepaidAmount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold">
              <span>Amount due</span>
              <span>₹{amountDue.toFixed(2)}</span>
            </div>
          </div>

          {/* Loyalty & Reward Auto-Apply / Swap / Cancel */}
          <div className="border-t border-[#E7DDD0] pt-3 space-y-2.5 text-xs">
            {rewardEval?.summaryLabel || discountAmount > 0 ? (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-emerald-900">
                      ✅ Applied: {rewardEval?.summaryLabel || sessionData?.appliedRewardLabel || 'Reward Discount'}
                    </p>
                    <p className="text-[11px] text-emerald-800">
                      Saving ₹{discountAmount.toFixed(2)} on this bill
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {rewardEval?.availableCodes?.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSwapOpen(!swapOpen)}
                        className="px-2 py-1 rounded border border-emerald-300 bg-white text-emerald-900 font-semibold text-[11px]"
                      >
                        Swap
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={applyingReward}
                      onClick={() => {
                        setManualCodeInput('');
                        setUseWalletPts(false);
                        handleApplyReward({ skipAuto: true, redeemPoints: 0 });
                      }}
                      className="px-2 py-1 rounded border border-emerald-300 bg-white text-[#B91C1C] font-semibold text-[11px]"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#5B4B41]">Rewards &amp; Promo Code</span>
                  <button
                    type="button"
                    disabled={applyingReward}
                    onClick={() => handleApplyReward({ skipAuto: false, redeemPoints: useWalletPts ? 9999 : 0 })}
                    className="text-[11px] font-semibold text-[#B02F00] hover:underline"
                  >
                    Auto-apply best deal
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={manualCodeInput}
                onChange={(e) => setManualCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter FM-XXXX reward code"
                className="flex-1 h-8 px-2.5 bg-white border border-[#DDD2C3] rounded-lg text-xs font-mono uppercase"
              />
              <button
                type="button"
                disabled={applyingReward || !manualCodeInput.trim()}
                onClick={() => handleApplyReward({ rewardCode: manualCodeInput.trim(), skipAuto: false })}
                className="px-3 h-8 rounded-lg bg-[#1F1B10] text-white font-semibold disabled:opacity-40"
              >
                {applyingReward ? '...' : 'Apply'}
              </button>
            </div>
            {rewardErr && <p className="text-[11px] text-[#B91C1C] font-semibold">{rewardErr}</p>}

            {swapOpen && rewardEval?.availableCodes?.length > 0 && (
              <div className="p-2.5 rounded-lg bg-white border border-[#E7DDD0] space-y-1.5">
                <p className="font-semibold text-[11px] text-[#7C665B]">Pick a saved reward to apply:</p>
                {rewardEval.availableCodes.map((rc: any) => (
                  <button
                    key={rc.id}
                    type="button"
                    onClick={() => {
                      setManualCodeInput(rc.code);
                      setSwapOpen(false);
                      handleApplyReward({ rewardCode: rc.code, skipAuto: false });
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-md border border-[#EFE7DA] hover:border-[#B02F00] flex items-center justify-between"
                  >
                    <span>
                      <strong className="font-mono text-[#B02F00]">{rc.code}</strong> · {rc.title}
                    </span>
                    <span className="font-bold text-emerald-700">−₹{rc.discountValue}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="bg-white border border-[#E7DDD0] rounded-xl p-5 md:p-6 text-center space-y-4">
          <h3 className="text-sm font-bold text-[#1F1B10]">
            {paymentPending ? 'Online payment is being checked' : paymentState === 'notified' ? 'Waiting for staff confirmation' : amountDue > 0 ? 'Pay via UPI or Counter Cash' : 'No payment due'}
          </h3>
          {paymentPending && <p className="text-xs text-amber-800">Please wait for payment reconciliation before paying again or closing the table.</p>}
          {!paymentPending && amountDue === 0 && <p className="text-xs text-emerald-800">No further payment is due. Staff will close the table.</p>}

          {upiUri && (
            <div className="space-y-3">
              <p className="text-xs text-[#5B4B41]">This QR pays the full amount due. For a split payment, ask staff to record each share at the counter.</p>
              <QrCodeImg value={upiUri} size={172} alt="Scan UPI QR to pay" />
              <p className="text-xs text-[#7C665B]">
                UPI ID: <span className="font-mono font-semibold text-[#1F1B10]">{upiId}</span>
              </p>
              <a
                href={upiUri}
                className="inline-flex items-center justify-center px-4 py-2 bg-[#FBF7EF] border border-[#DDD2C3] rounded-lg text-xs font-semibold text-[#B02F00]"
              >
                Open UPI App (₹{amountDue.toFixed(2)})
              </a>
            </div>
          )}

          {paymentState === 'idle' && amountDue > 0 && !paymentPending && (
            <div className="space-y-2.5 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  onClick={() => handleClaimPayment('UPI')}
                  className="w-full py-2.5 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg text-xs font-semibold"
                >
                  I&apos;ve Paid via UPI
                </button>
                <button
                  onClick={() => handleClaimPayment('CASH')}
                  className="w-full py-2.5 bg-[#FBF7EF] border border-[#DDD2C3] text-[#1F1B10] rounded-lg text-xs font-semibold"
                >
                  Pay Cash at Counter
                </button>
              </div>
              <button
                type="button"
                onClick={handleRequestPrintedBill}
                className="w-full py-2 rounded-lg border border-dashed border-[#DDD2C3] text-xs font-semibold text-[#5B4B41] hover:bg-[#FCF9F3]"
              >
                Call Staff for Printed Bill
              </button>
            </div>
          )}

          {paymentState === 'verifying' && (
            <div className="py-3 text-xs font-medium text-[#B02F00] flex items-center justify-center gap-2">
              <span className="w-4 h-4 rounded-full border-2 border-[#B02F00] border-t-transparent animate-spin" />
              <span>Notifying counter...</span>
            </div>
          )}

          {paymentState === 'notified' && (
            <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-lg text-emerald-800 text-xs space-y-1.5">
              <p className="font-semibold">Notification Sent to Counter</p>
              <p>Waiting for staff to settle Table {tableNumber}. Your GST invoice will open automatically.</p>
              {sessionData?.billToken && (
                <Link href={`/bill/${sessionData.billToken}`} className="inline-block underline text-[#B02F00] font-semibold">
                  View Bill Preview
                </Link>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
