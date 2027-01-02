'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSessionStore } from '../../../stores/sessionStore';
import { useCartStore, selectCartTotal } from '../../../stores/cartStore';
import { useAuthStore } from '../../../stores/authStore';
import { usePlaceOrder } from '../../../hooks/usePlaceOrder';
import { useSessionOrders } from '../../../hooks/useSessionOrders';
import { api, queryKeys } from '@foodmart/shared';
import { useQueryClient } from '@tanstack/react-query';
import { runPrepaidRazorpayCheckout } from '../../../lib/razorpayCheckout';
import Link from 'next/link';

export default function DineInCartPage() {
  const { sessionId } = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { activeSession, refreshSession } = useSessionStore();
  const { items: cartItems, updateQuantity, clearCart } = useCartStore();
  const user = useAuthStore((s) => s.user);
  const cartTotal = useCartStore(selectCartTotal);

  const [error, setError] = useState('');
  const [cookingNotes, setCookingNotes] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [prepaidRequired, setPrepaidRequired] = useState(false);
  const [prepaidPaying, setPrepaidPaying] = useState(false);
  const checkoutAttempt = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('foodmood_guest_profile');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.guestName) setGuestName(parsed.guestName);
          if (parsed.guestPhone) setGuestPhone(parsed.guestPhone);
        }
      } catch {}
    }
  }, []);

  const placeOrderMutation = usePlaceOrder(activeSession?.id || null);
  const { data: sessionOrders = [] } = useSessionOrders(activeSession?.id || null);

  const duplicateInCart = useMemo(() => {
    const infoByItem = new Map<string, { qty: number; by: string }>();
    for (const o of sessionOrders as any[]) {
      if (o.status === 'CANCELLED') continue;
      for (const it of o.items || []) {
        const cur = infoByItem.get(it.menuItemId) || { qty: 0, by: o.orderedByName || 'Table' };
        infoByItem.set(it.menuItemId, { qty: cur.qty + Number(it.quantity || 1), by: o.orderedByName || cur.by });
      }
    }
    return cartItems
      .filter((c) => infoByItem.has(c.menuItemId))
      .map((c) => ({ name: c.name, ...infoByItem.get(c.menuItemId)! }));
  }, [sessionOrders, cartItems]);

  useEffect(() => {
    if (!activeSession?.restaurantId) return;
    api
      .get<any>(`/restaurants/${activeSession.restaurantId}`)
      .then((res: any) => {
        if (res.success && res.data?.securityMode === 'PREPAID_FIRST') {
          setPrepaidRequired(true);
        }
      })
      .catch(() => {});
  }, [activeSession?.restaurantId]);

  useEffect(() => {
    if (!activeSession) {
      refreshSession().then(() => {
        const fresh = useSessionStore.getState().activeSession;
        if (!fresh) router.push('/scan');
      });
    }
  }, [activeSession]);

  const handlePlaceOrder = async () => {
    if (cartItems.length === 0 || !activeSession) return;
    setError('');

    const cleanPhone = guestPhone.replace(/\D/g, '').slice(-10);
    if (!user && cleanPhone.length !== 10) {
      setError('Please enter your 10-digit mobile number for order & bill updates.');
      return;
    }
    if (!user && guestName.trim().length < 2) {
      setError('Please enter your name.');
      return;
    }

    if (!user && typeof window !== 'undefined') {
      localStorage.setItem(
        'foodmood_guest_profile',
        JSON.stringify({ guestName: guestName.trim(), guestPhone: cleanPhone })
      );
    }

    const fingerprint = JSON.stringify({
      sessionId: activeSession.id,
      items: cartItems.map(({ menuItemId, quantity, notes, selectedModifiers }) => ({ menuItemId, quantity, notes, selectedModifiers })),
      cookingNotes,
      guestName: guestName.trim(),
      guestPhone: cleanPhone,
      prepaidRequired,
    });
    if (checkoutAttempt.current?.fingerprint !== fingerprint) {
      checkoutAttempt.current = {
        fingerprint,
        key: typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      };
    }
    const idempotencyKey = checkoutAttempt.current.key;

    const payload = {
      sessionId: activeSession.id,
      items: cartItems.map((item) => ({
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        notes: item.notes || '',
        selectedModifiers: item.selectedModifiers,
      })),
      notes: cookingNotes,
      orderedByName: guestName.trim() || user?.name || 'Guest',
      ...(!user ? { guestName: guestName.trim(), guestPhone: cleanPhone } : {}),
      clientIdempotencyKey: idempotencyKey,
    };

    if (prepaidRequired) {
      setPrepaidPaying(true);
      try {
        await runPrepaidRazorpayCheckout({
          sessionId: activeSession.id,
          items: payload.items,
          notes: cookingNotes,
          guestName: guestName.trim() || undefined,
          guestPhone: cleanPhone || undefined,
          skipAuto: true,
          clientIdempotencyKey: idempotencyKey,
        });
        checkoutAttempt.current = null;
        clearCart();
        router.push(`/dine-in/${sessionId}/tracking`);
      } catch (err: any) {
        setError(err.message || 'Online payment failed. Please try again.');
      } finally {
        setPrepaidPaying(false);
      }
      return;
    }

    placeOrderMutation.mutate(payload, {
      onSuccess: () => { checkoutAttempt.current = null; router.push(`/dine-in/${sessionId}/tracking`); },
      onError: (err: any) => setError(err.message || 'Failed to place order. Please try again.'),
    });
  };

  if (!activeSession) return null;

  const submitting = placeOrderMutation.isPending || prepaidPaying;
  const totalItemsCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-5xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href={`/dine-in/${sessionId}/menu`} className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <h1 className="text-base font-bold text-[#1F1B10]">Your Basket</h1>
          </div>
          <span className="px-2.5 py-1 rounded-md bg-[#B02F00] text-white text-xs font-semibold tabular-nums">
            Table {activeSession?.tableNumber}
          </span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 md:px-6 pt-6">
        {cartItems.length === 0 ? (
          <div className="bg-white border border-[#E7DDD0] rounded-xl p-10 text-center space-y-4">
            <span className="material-symbols-outlined text-4xl text-[#8C766D]">shopping_basket</span>
            <p className="text-sm font-medium text-[#5B4B41]">Your basket is currently empty</p>
            <Link
              href={`/dine-in/${sessionId}/menu`}
              className="inline-block px-5 py-2.5 bg-[#B02F00] text-white rounded-lg text-xs font-semibold"
            >
              Browse Menu
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-3">
              <p className="text-xs font-semibold text-[#5B4B41]">
                {activeSession.restaurantName} · {totalItemsCount} item(s)
              </p>

              <div className="bg-white border border-[#E7DDD0] rounded-xl divide-y divide-[#EFE7DA]">
                {cartItems.map((item) => (
                  <div key={item.id} className="p-4 flex items-center gap-3.5">
                    <div className="w-14 h-14 rounded-lg overflow-hidden bg-[#F6F0E4] border border-[#E7DDD0] shrink-0">
                      <img
                        className="w-full h-full object-cover"
                        src={item.imageUrl || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?q=80&w=300&auto=format&fit=crop'}
                        alt={item.name}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-semibold text-sm text-[#1F1B10] truncate">{item.name}</h4>
                      {item.selectedModifiers && item.selectedModifiers.length > 0 && (
                        <p className="text-xs text-[#7C665B] truncate">
                          {item.selectedModifiers.map((m) => m.name).join(', ')}
                        </p>
                      )}
                      {item.notes && <p className="text-[11px] text-[#B02F00]">Note: {item.notes}</p>}
                      <p className="text-xs font-semibold text-[#1F1B10] mt-1 tabular-nums">
                        ₹{item.price * item.quantity}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 bg-[#FBF7EF] px-2 py-1 rounded-lg border border-[#E7DDD0]">
                      <button
                        onClick={() => updateQuantity(item.id, Math.max(0, item.quantity - 1))}
                        className="w-6 h-6 rounded bg-white font-bold text-[#1F1B10]"
                      >
                        −
                      </button>
                      <span className="font-semibold text-xs w-4 text-center tabular-nums">{item.quantity}</span>
                      <button
                        onClick={() => updateQuantity(item.id, item.quantity + 1)}
                        className="w-6 h-6 rounded bg-white font-bold text-[#1F1B10]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <aside className="lg:col-span-5">
              <div className="bg-white border border-[#E7DDD0] rounded-xl p-5 space-y-4 sticky top-20">
                <h3 className="text-sm font-bold text-[#1F1B10]">Confirm Order</h3>

                {duplicateInCart.length > 0 && (
                  <div className="bg-amber-50 border border-amber-300 text-amber-900 text-xs p-3 rounded-lg">
                    <p className="font-bold">Co-Diner Duplicate Check:</p>
                    <ul className="list-disc pl-4 mt-1 space-y-0.5">
                      {duplicateInCart.map((d) => (
                        <li key={d.name}>
                          {d.name} ({d.qty}× by {d.by}) already ordered on this table.
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {error && (
                  <div className="bg-red-50 border border-red-200 text-red-700 text-xs p-3 rounded-lg font-medium">
                    {error}
                    {(error.startsWith('Menu changed.') || error.startsWith('Tax settings changed.')) && (
                      <div className="mt-2 space-y-2">
                        <p>Your basket is saved. Prices and tax shown here may be out of date. {error.startsWith('Menu changed.') ? 'Remove and re-add changed dishes from the updated menu. ' : ''}Confirm the current total with the restaurant before ordering.</p>
                        <button type="button" className="font-bold underline" onClick={() => {
                          void queryClient.invalidateQueries({ queryKey: queryKeys.menu(activeSession.restaurantId) });
                          router.push(`/dine-in/${sessionId}/menu`);
                        }}>Review updated menu</button>
                      </div>
                    )}
                  </div>
                )}

                {!user && (
                  <div className="space-y-2.5">
                    <label className="text-xs font-semibold text-[#5B4B41] block">
                      Guest Details (For Order & Bill)
                    </label>
                    <input
                      name="guestName"
                      type="text"
                      placeholder="Your Name"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      className="w-full h-10 bg-white border border-[#DDD2C3] px-3 rounded-lg text-xs"
                    />
                    <input
                      name="guestPhone"
                      type="tel"
                      placeholder="10-digit WhatsApp / Mobile Number"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      className="w-full h-10 bg-white border border-[#DDD2C3] px-3 rounded-lg text-xs"
                    />
                    <p className="text-[11px] text-[#7C665B]">
                      Used as contact information for this order.
                    </p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5B4B41] block">Kitchen Notes</label>
                  <textarea
                    rows={2}
                    placeholder="Optional allergy or spice instructions..."
                    value={cookingNotes}
                    onChange={(e) => setCookingNotes(e.target.value)}
                    className="w-full bg-white border border-[#DDD2C3] p-2.5 rounded-lg text-xs"
                  />
                </div>

                <div className="border-t border-[#EFE7DA] pt-3 flex justify-between items-center">
                  <span className="text-xs font-semibold text-[#5B4B41]">Basket Total</span>
                  <span className="font-bold text-lg text-[#B02F00] tabular-nums">₹{cartTotal}</span>
                </div>

                {prepaidRequired && (
                  <p className="text-xs leading-5 text-[#5B4B41]" role="status">
                    Rewards and points are temporarily unavailable for prepaid orders. Other eligible offers can still apply.
                  </p>
                )}
                <button
                  onClick={handlePlaceOrder}
                  disabled={submitting || cartItems.length === 0}
                  className="w-full h-11 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg text-xs font-semibold flex justify-center items-center gap-2 transition-colors disabled:opacity-50"
                >
                  {submitting
                    ? prepaidRequired
                      ? 'Processing Payment...'
                      : 'Placing Order...'
                    : prepaidRequired
                      ? `Pay ₹${cartTotal} & Place Order`
                      : 'Send Order to Kitchen'}
                  <span className="material-symbols-outlined text-[16px]">send</span>
                </button>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
