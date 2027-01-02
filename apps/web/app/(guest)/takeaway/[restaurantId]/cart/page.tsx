'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, queryKeys } from '@foodmart/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  useCartStore,
  selectCartSubtotal,
  selectCartTax,
  selectCartTotal,
} from '../../../stores/cartStore';
import { runPrepaidRazorpayCheckout } from '../../../lib/razorpayCheckout';
import { Button, EmptyState } from '@/components/ui';

export default function TakeawayCartPage() {
  const { restaurantId } = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { items: cartItems, updateQuantity, clearCart } = useCartStore();
  const cartSubtotal = useCartStore(selectCartSubtotal);
  const cartTax = useCartStore(selectCartTax);
  const cartTotal = useCartStore(selectCartTotal);

  const [restaurantName, setRestaurantName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submissionInFlight = useRef(false);
  const [paymentOption, setPaymentOption] = useState<'ONLINE' | 'UPI' | 'COUNTER'>('ONLINE');
  const [error, setError] = useState('');
  const [takeawayNotes, setTakeawayNotes] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [prepaidOnly, setPrepaidOnly] = useState(false);

  // Loyalty Auto-Apply / Swap / Remove
  const [rewardPreview, setRewardPreview] = useState<any>(null);
  const [manualCode, setManualCode] = useState('');
  const [appliedManualCode, setAppliedManualCode] = useState('');
  const [skipAuto, setSkipAuto] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [rewardMsg, setRewardMsg] = useState('');

  const runPreview = async (opts: { code?: string; skip?: boolean } = {}) => {
    if (!restaurantId || cartItems.length === 0) return;
    try {
      const restId = String(restaurantId);
      const token =
        typeof window !== 'undefined' ? localStorage.getItem(`foodmart_loyalty_${restId}`) || '' : '';
      const useCode = opts.code !== undefined ? opts.code : appliedManualCode;
      const useSkip = opts.skip !== undefined ? opts.skip : skipAuto;
      const res: any = await api.post('/loyalty/preview', {
        restaurantId: restId,
        loyaltyToken: token || undefined,
        rewardCode: useCode || undefined,
        skipAuto: useSkip,
        items: cartItems.map((it: any) => ({
          menuItemId: it.menuItemId,
          quantity: it.quantity,
          selectedModifiers: it.selectedModifiers,
        })),
      });
      if (res.success && res.data) {
        setRewardPreview(res.data);
        if (useCode && !res.data.appliedRewardCode) {
          setRewardMsg(`Code "${useCode}" is invalid, expired, or already used.`);
        } else {
          setRewardMsg('');
        }
      }
    } catch {}
  };

  useEffect(() => {
    runPreview();
  }, [restaurantId, cartItems.length, appliedManualCode, skipAuto]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('prepaid') === '1') {
        setPrepaidOnly(true);
        setPaymentOption('ONLINE');
      }
      if (qs.get('name')) setGuestName(qs.get('name') || '');
      if (qs.get('phone')) setGuestPhone(qs.get('phone') || '');
      if (!qs.get('name') || !qs.get('phone')) {
        try {
          const saved = JSON.parse(localStorage.getItem('foodmood_guest_profile') || '{}');
          if (saved.guestName && !qs.get('name')) setGuestName(saved.guestName);
          if (saved.guestPhone && !qs.get('phone')) setGuestPhone(saved.guestPhone);
        } catch {}
      }
    }
    if (!restaurantId) return;
    api
      .get<any>(`/restaurants/${restaurantId}`)
      .then((res) => {
        if (res.success && res.data) setRestaurantName(res.data.name);
      })
      .catch(() => {});
  }, [restaurantId]);

  const handlePlaceOrder = async () => {
    if (cartItems.length === 0 || !restaurantId || submissionInFlight.current) return;
    setError('');

    const cleanPhone = guestPhone.replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10 || guestName.trim().length < 2) {
      setError('Please enter your Name and 10-digit Phone number for token & live updates.');
      return;
    }
    if (typeof window !== 'undefined') {
      localStorage.setItem(
        'foodmood_guest_profile',
        JSON.stringify({ guestName: guestName.trim(), guestPhone: cleanPhone })
      );
    }

    // Retain the same key for uncertain responses and reloads in this tab.
    // Without durable tab storage, refuse checkout rather than risk duplicates.
    const storageKey = `foodmart_takeaway_attempt_${restaurantId}`;
    const fingerprint = JSON.stringify({
      restaurantId: String(restaurantId), guestName: guestName.trim(), guestPhone: cleanPhone,
      rewardCode: appliedManualCode || null, skipAuto, paymentOption, prepaidOnly,
      items: cartItems.map(({ menuItemId, quantity, notes, selectedModifiers }) => ({ menuItemId, quantity, notes: notes || '', selectedModifiers })),
      notes: takeawayNotes,
    });
    let idempotencyKey: string;
    try {
      const rawAttempt = sessionStorage.getItem(storageKey);
      const saved = rawAttempt === null ? null : JSON.parse(rawAttempt);
      if (rawAttempt !== null && (!saved || typeof saved !== 'object' ||
          typeof saved.fingerprint !== 'string' || !saved.fingerprint ||
          typeof saved.key !== 'string' || !saved.key.trim())) {
        throw new Error('Invalid saved attempt');
      }
      if (saved && saved.fingerprint !== fingerprint && !window.confirm(
        'An earlier checkout may have reached the restaurant. Contact the restaurant to check before placing another order. Start a separate order anyway?'
      )) {
        setError('The earlier checkout may have been received. Contact the restaurant before starting a separate order.');
        return;
      }
      idempotencyKey = saved?.fingerprint === fingerprint && typeof saved?.key === 'string' && saved.key
        ? saved.key
        : typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `tk_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, key: idempotencyKey }));
    } catch {
      setError('Cannot safely resume or save this checkout attempt. Contact the restaurant to check for an existing order before trying again.');
      return;
    }
    submissionInFlight.current = true;
    setSubmitting(true);

    const payload = {
      restaurantId: String(restaurantId),
      guestName: guestName.trim(),
      guestPhone: cleanPhone,
      rewardCode: appliedManualCode || undefined,
      skipAuto: skipAuto || undefined,
      clientIdempotencyKey: idempotencyKey,
      items: cartItems.map((item: any) => ({
        menuItemId: item.menuItemId,
        name: item.name,
        quantity: item.quantity,
        notes: item.notes || '',
        selectedModifiers: item.selectedModifiers,
      })),
      notes: takeawayNotes,
    };

    try {
      if (prepaidOnly || paymentOption === 'ONLINE' || paymentOption === 'UPI') {
        const confirmed = await runPrepaidRazorpayCheckout(payload);
        if (typeof window !== 'undefined') {
          if (confirmed?.orderAccessKey) {
            localStorage.setItem(`foodmart_tk_key_${confirmed.id}`, confirmed.orderAccessKey);
          }
          if (confirmed?.loyaltyToken) {
            localStorage.setItem(`foodmart_loyalty_${restaurantId}`, confirmed.loyaltyToken);
          }
          if (confirmed?.newlyUnlockedCodes?.length) {
            sessionStorage.setItem(
              `foodmart_unlocked_${confirmed.id}`,
              JSON.stringify(confirmed.newlyUnlockedCodes)
            );
          }
        }
        try { sessionStorage.removeItem(storageKey); } catch { /* The confirmed order remains complete. */ }
        clearCart();
        const keyParam = confirmed?.orderAccessKey ? `&key=${encodeURIComponent(confirmed.orderAccessKey)}` : '';
        router.push(
          `/takeaway/${restaurantId}/success?orderId=${confirmed.id}&token=${
            confirmed.tokenNumber || ''
          }${keyParam}`
        );
        return;
      }

      const res: any = await api.post('/takeaway', payload);
      if (res.success && res.data) {
        if (typeof window !== 'undefined') {
          if (res.data.orderAccessKey) {
            localStorage.setItem(`foodmart_tk_key_${res.data.id}`, res.data.orderAccessKey);
          }
          if (res.data.loyaltyToken) {
            localStorage.setItem(`foodmart_loyalty_${restaurantId}`, res.data.loyaltyToken);
          }
        }
        try { sessionStorage.removeItem(storageKey); } catch { /* The confirmed order remains complete. */ }
        clearCart();
        const keyParam = res.data.orderAccessKey ? `&key=${encodeURIComponent(res.data.orderAccessKey)}` : '';
        router.push(
          `/takeaway/${restaurantId}/success?orderId=${res.data.id}&token=${res.data.tokenNumber}${keyParam}`
        );
      } else {
        setError(res.message || 'Failed to place takeaway order.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to place takeaway order.');
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }
  };

  if (cartItems.length === 0) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center p-6">
        <div className="max-w-md w-full">
          <EmptyState
            icon="shopping_basket"
            title="Your basket is empty"
            description="Select dishes from the takeaway menu to start an order."
            action={<Button href={`/takeaway/${restaurantId}/menu`}>Browse Menu</Button>}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href={`/takeaway/${restaurantId}/menu`} className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <div>
              <p className="font-bold text-sm text-[#1F1B10]">Review Takeaway Basket</p>
              <p className="text-[11px] text-[#7C665B]">{restaurantName}</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-[#B02F00]">Self-Pickup</span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-6 grid grid-cols-1 md:grid-cols-12 gap-5">
        <div className="md:col-span-7 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
              {error}
              {(error.startsWith('Menu changed.') || error.startsWith('Tax settings changed.')) && (
                <div className="mt-2 space-y-2">
                  <p>Your basket is saved. Prices and tax shown here may be out of date. {error.startsWith('Menu changed.') ? 'Remove and re-add changed dishes from the updated menu. ' : ''}Confirm the current total with the restaurant before ordering.</p>
                  <button type="button" className="font-bold underline" onClick={() => {
                    void queryClient.invalidateQueries({ queryKey: queryKeys.menu(String(restaurantId)) });
                    router.push(`/takeaway/${restaurantId}/menu`);
                  }}>Review updated menu</button>
                </div>
              )}
            </div>
          )}

          <div className="fm-card p-4 divide-y divide-[#F0E7DA]">
            {cartItems.map((item: any) => (
              <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1B10] truncate">{item.name}</p>
                  {item.selectedModifiers && item.selectedModifiers.length > 0 && (
                    <p className="text-[11px] text-[#7C665B] truncate">
                      {item.selectedModifiers.map((m: any) => m.name).join(', ')}
                    </p>
                  )}
                  <p className="text-xs font-semibold text-[#B02F00] tabular-nums mt-0.5">
                    ₹{item.price * item.quantity}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => updateQuantity(item.id, item.quantity - 1)}
                    className="w-7 h-7 rounded-lg border border-[#DDD2C3] bg-white font-bold text-xs"
                  >
                    −
                  </button>
                  <span className="font-bold text-xs w-4 text-center tabular-nums">{item.quantity}</span>
                  <button
                    onClick={() => updateQuantity(item.id, item.quantity + 1)}
                    className="w-7 h-7 rounded-lg border border-[#DDD2C3] bg-white font-bold text-xs"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="fm-card p-4 space-y-2 text-xs">
            <label className="font-semibold text-[#5B4B41] block">Packing Instructions (Optional)</label>
            <textarea
              rows={2}
              value={takeawayNotes}
              onChange={(e) => setTakeawayNotes(e.target.value)}
              placeholder="Cutlery preferences, sauces on side..."
              className="w-full p-2.5 bg-white border border-[#DDD2C3] rounded-lg resize-none"
            />
          </div>
        </div>

        <div className="md:col-span-5 space-y-4">
          <div className="fm-card p-4 space-y-2.5 text-xs">
            <h2 className="font-semibold text-sm text-[#1F1B10]">Your Name &amp; Phone (No Login Needed)</h2>
            <input
              type="text"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="Your Name (e.g. Rahul)"
              className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg"
            />
            <input
              type="tel"
              value={guestPhone}
              onChange={(e) => setGuestPhone(e.target.value)}
              placeholder="10-digit WhatsApp / Mobile Number"
              className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg"
            />
            <p className="text-[11px] text-[#7C665B]">
              For order updates, GST bill &amp; loyalty rewards.
            </p>
          </div>

          <div className="fm-card p-4 space-y-2.5 text-xs">
            <h2 className="font-semibold text-sm text-[#1F1B10]">
              {prepaidOnly ? 'Prepaid Online Checkout' : 'Payment Method'}
            </h2>
            {[
              { id: 'ONLINE', title: 'Online Checkout', desc: 'Card / UPI / NetBanking via Razorpay' },
              { id: 'UPI', title: 'UPI Pay', desc: 'Instant UPI verification' },
              ...(!prepaidOnly ? [{ id: 'COUNTER', title: 'Pay at Counter', desc: 'Settle at pickup desk' }] : []),
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPaymentOption(opt.id as any)}
                className={`w-full text-left p-3 rounded-lg border transition-colors ${
                  paymentOption === opt.id
                    ? 'bg-[#FFF1EB] border-[#B02F00]'
                    : 'bg-[#FCF9F3] border-[#E7DDD0]'
                }`}
              >
                <p className="font-semibold text-[#1F1B10]">{opt.title}</p>
                <p className="text-[11px] text-[#7C665B]">{opt.desc}</p>
              </button>
            ))}
          </div>

          <div className="fm-card p-4 space-y-2.5 text-xs">
            <h3 className="font-semibold text-sm text-[#1F1B10]">Rewards &amp; Offers</h3>
            {rewardPreview?.summaryLabel ? (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-emerald-900">✅ {rewardPreview.summaryLabel}</p>
                  <p className="text-[11px] text-emerald-800">
                    Saves ₹{Number(rewardPreview.discountAmount || 0).toFixed(2)}
                  </p>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  {rewardPreview.availableCodes?.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSwapOpen(!swapOpen)}
                      className="px-2 py-1 bg-white border border-emerald-300 rounded font-semibold text-[11px]"
                    >
                      Swap
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedManualCode('');
                      setManualCode('');
                      setSkipAuto(true);
                    }}
                    className="px-2 py-1 bg-white border border-emerald-300 text-[#B91C1C] rounded font-semibold text-[11px]"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between text-[#5B4B41]">
                <span>Have a reward code?</span>
                <button
                  type="button"
                  onClick={() => {
                    setSkipAuto(false);
                    runPreview({ skip: false });
                  }}
                  className="font-semibold text-[#B02F00] hover:underline"
                >
                  Auto-apply best deal
                </button>
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                placeholder="FM-XXXX reward code"
                className="flex-1 h-8 px-2.5 bg-white border border-[#DDD2C3] rounded-lg font-mono uppercase"
              />
              <button
                type="button"
                disabled={!manualCode.trim()}
                onClick={() => {
                  setSkipAuto(false);
                  setAppliedManualCode(manualCode.trim());
                }}
                className="px-3 h-8 rounded-lg bg-[#1F1B10] text-white font-semibold disabled:opacity-40"
              >
                Apply
              </button>
            </div>
            {rewardMsg && <p className="text-[11px] text-[#B91C1C] font-semibold">{rewardMsg}</p>}

            {swapOpen && rewardPreview?.availableCodes?.length > 0 && (
              <div className="p-2 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] space-y-1">
                {rewardPreview.availableCodes.map((rc: any) => (
                  <button
                    key={rc.id}
                    type="button"
                    onClick={() => {
                      setSkipAuto(false);
                      setManualCode(rc.code);
                      setAppliedManualCode(rc.code);
                      setSwapOpen(false);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded bg-white border border-[#EFE7DA] hover:border-[#B02F00] flex justify-between"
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

          <div className="fm-card p-4 space-y-2 text-xs">
            <div className="flex justify-between text-[#5B4B41]">
              <span>Subtotal</span>
              <span className="tabular-nums">₹{cartSubtotal}</span>
            </div>
            {Number(rewardPreview?.discountAmount || 0) > 0 && (
              <div className="flex justify-between text-[#15803D]">
                <span>Reward / Offer Discount</span>
                <span className="tabular-nums">− ₹{Number(rewardPreview.discountAmount).toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-[#5B4B41]">
              <span>Estimated GST</span>
              <span className="tabular-nums">
                ₹
                {Number(rewardPreview?.discountAmount || 0) > 0
                  ? Math.round(
                      Math.max(0, cartSubtotal - Number(rewardPreview.discountAmount)) * 0.05 * 100
                    ) / 100
                  : cartTax}
              </span>
            </div>
            <div className="border-t border-[#F0E7DA] pt-2 flex justify-between font-bold text-sm text-[#1F1B10]">
              <span>Total</span>
              <span className="text-[#B02F00] tabular-nums">
                ₹
                {Number(rewardPreview?.discountAmount || 0) > 0
                  ? Math.round(
                      Math.max(0, cartSubtotal - Number(rewardPreview.discountAmount)) * 1.05
                    )
                  : cartTotal}
              </span>
            </div>
            <Button onClick={handlePlaceOrder} disabled={submitting} className="w-full mt-2" size="lg">
              {submitting ? 'Placing Order...' : 'Place Takeaway Order'}
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
