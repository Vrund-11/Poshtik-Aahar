'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSessionStore } from '../../../stores/sessionStore';
import { useRealtimeStore } from '../../../stores/realtimeStore';
import { useTableStream } from '../../../hooks/useTableStream';
import { useSessionOrders } from '../../../hooks/useSessionOrders';
import Link from 'next/link';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  selectedModifiers?: Array<{ groupName: string; name: string; price: number }>;
}

interface Order {
  id: string;
  status: string;
  roundNumber?: number;
  kotNumber?: number;
  orderedByName?: string;
  items: OrderItem[];
  createdAt: string;
}

export default function DineInTrackingPage() {
  const { sessionId } = useParams();
  const router = useRouter();
  const { activeSession, refreshSession } = useSessionStore();
  const { data: queryOrders = [], isLoading } = useSessionOrders(activeSession?.id || null);
  const liveOrderStatuses = useRealtimeStore((s) => s.orderStatuses);
  const [sseConnected, setSseConnected] = useState(false);

  useTableStream(activeSession?.id || null, setSseConnected);

  const [orders, setOrders] = useState<Order[]>([]);

  useEffect(() => {
    if (queryOrders) {
      setOrders(
        (queryOrders as Order[]).map((o) => ({
          ...o,
          status: liveOrderStatuses[o.id] || o.status,
        }))
      );
    }
  }, [queryOrders, liveOrderStatuses]);

  useEffect(() => {
    if (!activeSession) {
      refreshSession().then(() => {
        const fresh = useSessionStore.getState().activeSession;
        if (!fresh) router.push('/scan');
      });
    }
  }, [activeSession]);

  if (!activeSession || isLoading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const sessionTotal = orders.reduce((sum, o) => {
    if (o.status === 'CANCELLED') return sum;
    return sum + o.items.reduce((itemSum, item) => itemSum + Number(item.totalPrice), 0);
  }, 0);

  const getAggregatedStep = () => {
    if (orders.length === 0) return 1;
    if (orders.some((o) => o.status === 'READY')) return 3;
    if (orders.some((o) => o.status === 'PREPARING')) return 2;
    if (orders.every((o) => o.status === 'DELIVERED' || o.status === 'SERVED')) return 4;
    return 1;
  };

  const currentStep = getAggregatedStep();

  const statusText =
    currentStep >= 4
      ? 'Served'
      : currentStep === 3
        ? 'Ready to Serve'
        : currentStep === 2
          ? 'Preparing in Kitchen'
          : 'Order Received';

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-24">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-4xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href={`/dine-in/${sessionId}/menu`} className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <h1 className="text-base font-bold text-[#1F1B10]">Order Status</h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5B4B41] px-2 py-0.5 rounded bg-[#FBF7EF] border border-[#E7DDD0]">
              <span className={`w-1.5 h-1.5 rounded-full ${sseConnected ? 'bg-[#15803D]' : 'bg-[#8C766D]'}`} />
              {sseConnected ? 'Live' : 'Connecting'}
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[#B02F00] text-white text-xs font-semibold tabular-nums">
              Table {activeSession?.tableNumber}
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 md:px-6 pt-6 space-y-5">
        <section className="bg-white border border-[#E7DDD0] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#B02F00]">Kitchen Status</p>
              <h2 className="text-xl font-bold text-[#1F1B10]">{statusText}</h2>
            </div>
            {sessionTotal > 0 && (
              <div className="text-right">
                <p className="text-[11px] text-[#7C665B]">Running Total</p>
                <p className="text-lg font-bold text-[#1F1B10] tabular-nums">₹{sessionTotal}</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
            {[
              { step: 1, label: 'Received' },
              { step: 2, label: 'Preparing' },
              { step: 3, label: 'Ready / Served' },
            ].map((s) => (
              <div
                key={s.step}
                className={`p-2.5 rounded-lg border text-center font-semibold ${
                  currentStep >= s.step
                    ? 'bg-[#FFF1EB] border-[#B02F00] text-[#B02F00]'
                    : 'bg-[#FBF7EF] border-[#E7DDD0] text-[#8C766D]'
                }`}
              >
                {s.label}
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-[#E7DDD0] rounded-xl divide-y divide-[#EFE7DA]">
          <div className="px-5 py-3.5">
            <h3 className="text-sm font-bold text-[#1F1B10]">Ordered Items</h3>
          </div>
          {orders.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#7C665B]">No active orders yet.</p>
          ) : (
            orders
              .filter((o) => o.status !== 'CANCELLED')
              .map((o) => {
                const rStep =
                  o.status === 'DELIVERED' || o.status === 'SERVED'
                    ? 4
                    : o.status === 'READY'
                      ? 3
                      : o.status === 'PREPARING'
                        ? 2
                        : 1;
                const stepLabels = ['Received', 'Preparing', 'Ready', 'Served'];
                return (
                <div key={o.id} className="p-4 space-y-3">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-[#1F1B10]">
                      Round #{o.roundNumber || 1}
                      {(o as any).orderedByName ? ` · Ordered by ${(o as any).orderedByName}` : ''}
                      {o.kotNumber ? ` · KOT #${o.kotNumber}` : ''}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#FFF1EB] text-[#B02F00] font-semibold">
                      {stepLabels[rStep - 1]}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {stepLabels.map((lbl, idx) => (
                      <div key={lbl} className="space-y-1">
                        <div className={`h-1.5 rounded-full ${idx + 1 <= rStep ? 'bg-[#B02F00]' : 'bg-[#EFE7DA]'}`} />
                        <p className={`text-[10px] font-medium ${idx + 1 <= rStep ? 'text-[#B02F00]' : 'text-[#8C766D]'}`}>
                          {lbl}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="divide-y divide-[#F6F0E4]">
                    {o.items.map((item) => (
                      <div key={item.id} className="py-1.5 flex justify-between items-center text-xs">
                        <span>
                          <strong className="tabular-nums">{item.quantity}×</strong> {item.name}
                          {item.selectedModifiers?.length
                            ? ` (${item.selectedModifiers.map((m) => m.name).join(', ')})`
                            : ''}
                        </span>
                        <span className="font-semibold tabular-nums">₹{Number(item.totalPrice)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                );
              })
          )}
        </section>
      </main>

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-[#E7DDD0] p-3.5 z-40">
        <div className="max-w-4xl mx-auto flex gap-3">
          <button
            onClick={() => router.push(`/dine-in/${sessionId}/menu`)}
            className="flex-1 py-2.5 border border-[#DDD2C3] bg-white rounded-lg text-xs font-semibold text-[#1F1B10]"
          >
            + Add More Items
          </button>
          <button
            onClick={() => router.push(`/dine-in/${sessionId}/bill`)}
            className="flex-1 py-2.5 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg text-xs font-semibold"
          >
            View & Pay Bill
          </button>
        </div>
      </div>
    </div>
  );
}
