'use client';

import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTakeawayOrders } from '../../hooks/useTakeawayOrders';
import { useUpdateOrderStatus } from '../../hooks/useUpdateOrderStatus';
import { api } from '@foodmart/shared';
import { printKotTicket } from '../../lib/thermalPrinter';
import { Badge, Button, PageHeader } from '@/components/ui';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface Order {
  id: string;
  tokenNumber?: string | null;
  kotNumber?: number | null;
  paymentStatus?: string;
  gatewayOrderId?: string | null;
  orderedByName?: string | null;
  guestPhone?: string | null;
  status: 'RECEIVED' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  type: 'DINE_IN' | 'TAKEAWAY';
  notes?: string;
  createdAt: string;
  items: OrderItem[];
  customer?: {
    name: string;
    phone: string;
  };
}

export default function TakeawayManagement() {
  const { user } = useAuth();
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [pickupOrder, setPickupOrder] = useState<Order | null>(null);
  const [tenderMethod, setTenderMethod] = useState<'CASH' | 'UPI' | 'CARD'>('CASH');
  const [actionError, setActionError] = useState('');
  const [actionPending, setActionPending] = useState(false);

  const { data: rawOrders = [], isLoading: loading, isError: loadError, refetch } = useTakeawayOrders(
    user?.restaurantId || null
  );
  const orders = rawOrders as Order[];

  const updateStatusMutation = useUpdateOrderStatus();
  const updating = actionPending || updateStatusMutation.isPending;

  const handleTakeawayAction = async (id: string, action: 'accept' | 'reject' | 'ready') => {
    setActionError('');
    setActionPending(true);
    try {
      const result: any = await api.patch(`/takeaway/${id}/${action}`);
      if (!result.success) throw new Error(result.message || 'Could not update takeaway order');
      setSelectedOrder(null);
      await refetch();
    } catch (error: any) {
      setActionError(error?.message || 'Could not update takeaway order. Please retry.');
    } finally {
      setActionPending(false);
    }
  };

  const handlePickup = async () => {
    if (!pickupOrder) return;
    setActionError('');
    setActionPending(true);
    try {
      if (pickupOrder.gatewayOrderId) {
        if (pickupOrder.paymentStatus !== 'CONFIRMED') throw new Error('Online payment is still pending. Check the payment before handover.');
        await updateStatusMutation.mutateAsync({ orderId: pickupOrder.id, status: 'DELIVERED' });
      } else {
        const result: any = await api.patch(`/takeaway/${pickupOrder.id}/paid`, { method: tenderMethod });
        if (!result.success) throw new Error(result.message || 'Could not record payment');
      }
      setPickupOrder(null);
      await refetch();
    } catch (error: any) {
      setActionError(error?.message || 'Pickup could not be completed. Please retry.');
    } finally {
      setActionPending(false);
    }
  };

  const pendingOrders = orders.filter((o) => o.status === 'RECEIVED');
  const preparingOrders = orders.filter((o) => o.status === 'PREPARING');
  const readyOrders = orders.filter((o) => o.status === 'READY');
  const completedOrders = orders.filter((o) => o.status === 'DELIVERED').slice(0, 10);

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

  const orderCode = (o: Order) => o.tokenNumber || `FM-${o.id.slice(-4).toUpperCase()}`;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Parcel Dispatch"
        title="Takeaway Board"
        subtitle="Track incoming parcel orders, kitchen readiness, and guest handover."
        actions={
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            {user?.restaurantId && (
              <button
                type="button"
                onClick={() => {
                  const link = `${window.location.origin}/takeaway/${user.restaurantId}/menu?prepaid=1`;
                  navigator.clipboard?.writeText(link);
                  alert(`Prepaid Link Copied:\n${link}`);
                }}
                className="px-3 py-1.5 rounded-lg border border-[#F2C6B0] bg-[#FFF4EE] text-[#B02F00]"
              >
                Copy Prepaid Link
              </button>
            )}
            <Badge tone="primary" className="tabular-nums">
              {pendingOrders.length + preparingOrders.length + readyOrders.length} Active
            </Badge>
            <Badge tone="success" className="tabular-nums">
              {completedOrders.length} Picked Up
            </Badge>
          </div>
        }
      />

      {actionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</p>}
      {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Could not load takeaway orders. <button type="button" className="underline" onClick={() => refetch()}>Retry</button></p>}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-64 bg-[#EFE7D8] rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
          {/* Pending */}
          <div className="bg-[#FBF7EF] border border-[#E7DDD0] p-3.5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#B02F00]">
                Pending
              </span>
              <Badge tone="primary">{pendingOrders.length}</Badge>
            </div>
            {pendingOrders.length === 0 ? (
              <p className="text-xs text-[#8C766D] py-6 text-center">No pending orders</p>
            ) : (
              pendingOrders.map((o) => (
                <div
                  key={o.id}
                  onClick={() => setSelectedOrder(o)}
                  className="fm-card-interactive p-3.5 space-y-2.5 cursor-pointer"
                >
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-mono font-bold text-[#1F1B10]">{orderCode(o)}</span>
                    <span className="text-[#7C665B] tabular-nums">{formatTime(o.createdAt)}</span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#1F1B10]">
                      {o.customer?.name || 'Takeaway Guest'}
                    </p>
                    <p className="text-xs text-[#7C665B] tabular-nums">
                      {o.items.length} items · ₹{Number(o.totalAmount)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    className="w-full"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedOrder(o);
                    }}
                  >
                    Review & Accept
                  </Button>
                </div>
              ))
            )}
          </div>

          {/* Preparing */}
          <div className="bg-[#FBF7EF] border border-[#E7DDD0] p-3.5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#B45309]">
                Preparing
              </span>
              <Badge tone="warning">{preparingOrders.length}</Badge>
            </div>
            {preparingOrders.length === 0 ? (
              <p className="text-xs text-[#8C766D] py-6 text-center">None in prep</p>
            ) : (
              preparingOrders.map((o) => (
                <div key={o.id} className="fm-card p-3.5 space-y-2.5">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-mono font-bold text-[#1F1B10]">{orderCode(o)}</span>
                    <span className="text-[#7C665B] tabular-nums">{formatTime(o.createdAt)}</span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#1F1B10]">
                      {o.customer?.name || 'Takeaway Guest'}
                    </p>
                    <div className="mt-1 space-y-0.5 text-xs text-[#5B4B41]">
                      {o.items.map((item) => (
                        <p key={item.id}>
                          {item.quantity}× {item.name}
                        </p>
                      ))}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={updating}
                    onClick={() => handleTakeawayAction(o.id, 'ready')}
                  >
                    Mark Ready
                  </Button>
                </div>
              ))
            )}
          </div>

          {/* Ready */}
          <div className="bg-[#FBF7EF] border border-[#E7DDD0] p-3.5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#15803D]">
                Ready for Pickup
              </span>
              <Badge tone="success">{readyOrders.length}</Badge>
            </div>
            {readyOrders.length === 0 ? (
              <p className="text-xs text-[#8C766D] py-6 text-center">No ready parcels</p>
            ) : (
              readyOrders.map((o) => (
                <div key={o.id} className="fm-card p-3.5 space-y-2.5 border-l-4 border-l-[#15803D]">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-mono font-bold text-[#1F1B10]">{orderCode(o)}</span>
                    <span className="font-semibold text-[#B02F00] tabular-nums">
                      ₹{Number(o.totalAmount)}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#1F1B10]">
                    {o.customer?.name || 'Takeaway Guest'}
                  </p>
                  <Button
                    size="sm"
                    className="w-full bg-[#15803D] hover:bg-[#166534]"
                    disabled={updating}
                    onClick={() => { setActionError(''); setTenderMethod('CASH'); setPickupOrder(o); }}
                  >
                    {o.gatewayOrderId ? 'Confirm Pickup' : 'Collect Payment & Handover'}
                  </Button>
                </div>
              ))
            )}
          </div>

          {/* Completed */}
          <div className="bg-[#FBF7EF] border border-[#E7DDD0] p-3.5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#5B4B41]">
                Completed
              </span>
              <Badge tone="neutral">{completedOrders.length}</Badge>
            </div>
            {completedOrders.length === 0 ? (
              <p className="text-xs text-[#8C766D] py-6 text-center">No completed parcels</p>
            ) : (
              completedOrders.map((o) => (
                <div key={o.id} className="fm-card p-3 space-y-1 opacity-75 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#1F1B10]">{orderCode(o)}</span>
                    <span className="text-[#15803D] font-semibold">✓ Done</span>
                  </div>
                  <p className="text-[#5B4B41]">{o.customer?.name || 'Takeaway Guest'}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {pickupOrder && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="pickup-title" className="bg-white w-full max-w-md rounded-xl border border-[#E7DDD0] p-5 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="pickup-title" className="text-lg font-bold">Handover {orderCode(pickupOrder)}</h2>
                <p className="text-sm text-[#5B4B41]">{pickupOrder.customer?.name || 'Takeaway Guest'}</p>
              </div>
              <button type="button" aria-label="Close pickup" disabled={updating} onClick={() => setPickupOrder(null)} className="text-[#5B4B41]">✕</button>
            </div>
            <p className="text-sm">Amount: <strong className="tabular-nums">₹{Number(pickupOrder.totalAmount).toFixed(2)}</strong></p>
            {pickupOrder.gatewayOrderId ? (
              <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Online payment confirmed. Hand over the parcel, then confirm pickup.</p>
            ) : (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">How did the guest pay?</legend>
                <div className="flex flex-wrap gap-2">
                  {(['CASH', 'UPI', 'CARD'] as const).map((method) => (
                    <label key={method} className={`cursor-pointer rounded-lg border px-3 py-2 text-sm ${tenderMethod === method ? 'border-[#B02F00] bg-[#FFF4EE]' : 'border-[#DDD2C3]'}`}>
                      <input type="radio" name="pickup-tender" value={method} checked={tenderMethod === method} onChange={() => setTenderMethod(method)} className="mr-2" />
                      {method}
                    </label>
                  ))}
                </div>
                <p className="text-xs text-[#7C665B]">Confirm the payment in hand or on your UPI/card terminal before recording it.</p>
              </fieldset>
            )}
            {actionError && <p role="alert" className="text-sm text-red-700">{actionError}</p>}
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" disabled={updating} onClick={() => setPickupOrder(null)}>Cancel</Button>
              <Button className="flex-1" disabled={updating} onClick={handlePickup}>{updating ? 'Saving…' : pickupOrder.gatewayOrderId ? 'Confirm Pickup' : 'Record Paid & Picked Up'}</Button>
            </div>
          </div>
        </div>
      )}

      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-xl border border-[#E7DDD0] p-5 space-y-4 shadow-lg text-xs">
            <div className="flex justify-between items-center border-b border-[#EFE7DA] pb-3">
              <div>
                <p className="text-[11px] font-semibold text-[#B02F00]">Order Verification</p>
                <h3 className="text-base font-bold text-[#1F1B10]">
                  {orderCode(selectedOrder)} · {selectedOrder.customer?.name || 'Takeaway Guest'}
                </h3>
              </div>
              <button onClick={() => setSelectedOrder(null)} className="text-[#5B4B41]">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {(selectedOrder.customer?.phone || selectedOrder.guestPhone) && (
              <p className="text-[#5B4B41] tabular-nums">Phone: {selectedOrder.customer?.phone || selectedOrder.guestPhone}</p>
            )}
            <div className="flex items-center gap-2">
              <Badge tone={selectedOrder.gatewayOrderId && selectedOrder.paymentStatus === 'CONFIRMED' ? 'success' : 'warning'}>
                {selectedOrder.gatewayOrderId && selectedOrder.paymentStatus === 'CONFIRMED' ? 'PAID ONLINE' : 'COLLECT AT COUNTER'}
              </Badge>
              <button
                type="button"
                onClick={() =>
                  printKotTicket({
                    kotNumber: selectedOrder.kotNumber,
                    orderId: selectedOrder.id,
                    tableLabel: 'TAKEAWAY',
                    tokenNumber: orderCode(selectedOrder),
                    customerName: selectedOrder.customer?.name || selectedOrder.orderedByName || 'Guest',
                    customerPhone: selectedOrder.customer?.phone || selectedOrder.guestPhone || undefined,
                    paidOnline: Boolean(selectedOrder.gatewayOrderId && selectedOrder.paymentStatus === 'CONFIRMED'),
                    notes: selectedOrder.notes,
                    createdAt: selectedOrder.createdAt,
                    items: selectedOrder.items,
                  })
                }
                className="px-2.5 py-1 rounded border border-[#DDD2C3] bg-[#FBF7EF] font-semibold"
              >
                Print Desk / KOT Slip
              </button>
            </div>

            <div className="bg-[#FCF9F3] border border-[#E7DDD0] rounded-lg p-3 space-y-1.5">
              {selectedOrder.items.map((item) => (
                <div key={item.id} className="flex justify-between">
                  <span className="text-[#1F1B10]">
                    {item.quantity}× {item.name}
                  </span>
                  <span className="font-semibold tabular-nums">₹{Number(item.totalPrice)}</span>
                </div>
              ))}
              <div className="border-t border-[#E7DDD0] pt-2 mt-2 flex justify-between font-bold text-sm">
                <span>Total</span>
                <span className="text-[#B02F00] tabular-nums">₹{Number(selectedOrder.totalAmount)}</span>
              </div>
            </div>

            {selectedOrder.gatewayOrderId && <p className="text-amber-800">Online payments cannot be rejected here. Review refunds with the payment provider.</p>}
            <div className="flex gap-2.5 pt-1">
              <Button
                variant="outline"
                className="flex-1"
                disabled={updating || Boolean(selectedOrder.gatewayOrderId)}
                onClick={() => handleTakeawayAction(selectedOrder.id, 'reject')}
              >
                Reject Order
              </Button>
              <Button
                className="flex-1"
                disabled={updating}
                onClick={() => handleTakeawayAction(selectedOrder.id, 'accept')}
              >
                Accept & Send to Kitchen
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
