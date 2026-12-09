'use client';

import React, { useState, useEffect, useRef } from 'react';
import { api } from '@foodmart/shared';
import { useAuthStore } from '../stores/authStore';
import { useRealtimeStore } from '../stores/realtimeStore';
import { useKitchenOrders } from '../hooks/useKitchenOrders';
import { useUpdateOrderStatus } from '../hooks/useUpdateOrderStatus';
import { useRouter } from 'next/navigation';
import { kitchenAlertPlayer } from '../lib/kitchenAudio';
import { connectBluetoothPrinter, isBleConnected, printKotTicket } from '../lib/thermalPrinter';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  notes?: string;
  selectedModifiers?: any[];
}

interface Order {
  id: string;
  kotNumber?: number | null;
  roundNumber?: number;
  tokenNumber?: string | null;
  status: 'RECEIVED' | 'PREPARING' | 'READY' | 'SERVED' | 'DELIVERED' | 'CANCELLED';
  notes?: string;
  createdAt: string;
  items: OrderItem[];
  type: 'DINE_IN' | 'TAKEAWAY';
  session?: {
    table: {
      number: number;
    };
  };
}

export default function KitchenDisplaySystem() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const streamStatus = useRealtimeStore((s) => s.streamStatus);
  const router = useRouter();
  const [time, setTime] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [voiceLang, setVoiceLang] = useState<'hi-IN' | 'en-IN'>('hi-IN');
  const [autoPrint, setAutoPrint] = useState(false);
  const [blePrinterName, setBlePrinterName] = useState('');
  const [voidTarget, setVoidTarget] = useState<Order | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const seenOrderIds = useRef<Set<string>>(new Set());
  const initialLoaded = useRef(false);

  const { data: rawOrders = [], isLoading: loading, refetch } = useKitchenOrders(user?.restaurantId || null);
  const updateStatusMutation = useUpdateOrderStatus();

  useEffect(() => {
    if (user && !['CHEF', 'MANAGER', 'OWNER', 'CASHIER'].includes(user.role)) {
      router.replace('/login');
    }
  }, [user]);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setNowMs(Date.now());
    };
    updateTime();
    const clockInterval = setInterval(updateTime, 1000);
    return () => clearInterval(clockInterval);
  }, []);

  const orders = (rawOrders as Order[]).filter((o) =>
    ['RECEIVED', 'PREPARING', 'READY'].includes(o.status)
  );
  const newOrders = orders.filter((o) => o.status === 'RECEIVED');
  const preparingOrders = orders.filter((o) => o.status === 'PREPARING');
  const readyOrders = orders.filter((o) => o.status === 'READY');

  const getTableLabel = (o: Order) =>
    o.type === 'TAKEAWAY'
      ? `Takeaway ${o.tokenNumber || ''}`.trim()
      : `Table ${o.session?.table?.number ?? '?'}`;

  // Loop audio chime while RECEIVED orders are waiting; announce brand new arrivals
  useEffect(() => {
    if (loading) return;

    if (!initialLoaded.current) {
      orders.forEach((o) => seenOrderIds.current.add(o.id));
      initialLoaded.current = true;
    } else {
      const brandNew = newOrders.filter((o) => !seenOrderIds.current.has(o.id));
      brandNew.forEach((o) => {
        seenOrderIds.current.add(o.id);
        if (soundEnabled) {
          kitchenAlertPlayer.announceOrder(getTableLabel(o), o.items.length, voiceLang);
        }
        if (autoPrint) {
          printKotTicket({
            kotNumber: o.kotNumber,
            orderId: o.id,
            tableLabel: getTableLabel(o),
            roundNumber: o.roundNumber,
            notes: o.notes,
            createdAt: o.createdAt,
            items: o.items,
          });
        }
      });
    }

    if (newOrders.length > 0 && soundEnabled) {
      kitchenAlertPlayer.startLoop(() => kitchenAlertPlayer.playChime());
    } else {
      kitchenAlertPlayer.stopLoop();
    }

    return () => kitchenAlertPlayer.stopLoop();
  }, [newOrders.length, loading, soundEnabled, voiceLang, autoPrint]);

  const handleUpdateStatus = async (id: string, status: Order['status']) => {
    try {
      await updateStatusMutation.mutateAsync({ orderId: id, status });
    } catch (e) {
      console.error(e);
    }
  };

  const handleVoidOrder = async () => {
    if (!voidTarget || voidReason.trim().length < 2) return;
    try {
      await api.post(`/orders/${voidTarget.id}/void`, { reason: voidReason.trim() });
      await printKotTicket({
        kotNumber: voidTarget.kotNumber,
        orderId: voidTarget.id,
        tableLabel: getTableLabel(voidTarget),
        roundNumber: voidTarget.roundNumber,
        createdAt: new Date(),
        items: voidTarget.items,
        isCancelled: true,
        cancelReason: voidReason.trim(),
      });
      setVoidTarget(null);
      setVoidReason('');
      refetch();
    } catch (e) {
      console.error(e);
    }
  };

  const getElapsedMins = (createdAt: string) =>
    Math.max(0, Math.floor((nowMs - new Date(createdAt).getTime()) / 60000));

  const getSlaClasses = (mins: number) => {
    if (mins >= 15 && mins < 1440) return 'border-[#B91C1C]';
    if (mins >= 10 && mins < 1440) return 'border-[#D97706]';
    return 'border-[#E7DDD0]';
  };

  const formatElapsedLabel = (mins: number) => {
    if (mins >= 1440) return `${Math.floor(mins / 1440)}d ago`;
    if (mins >= 60) return `${Math.floor(mins / 60)}h ago`;
    if (mins >= 15) return `Late · ${mins}m`;
    if (mins === 0) return 'Just now';
    return `${mins}m ago`;
  };

  const renderCard = (o: Order, nextLabel: string, nextStatus: Order['status'], btnClass: string) => {
    const mins = getElapsedMins(o.createdAt);
    const kotTitle = o.kotNumber
      ? `KOT #${String(o.kotNumber).padStart(3, '0')}`
      : `KOT #${o.id.slice(-4).toUpperCase()}`;

    return (
      <div
        key={o.id}
        className={`bg-white p-4 rounded-xl border ${getSlaClasses(mins)} flex flex-col gap-3`}
      >
        <div className="flex justify-between items-start border-b border-[#EFE7DA] pb-2.5">
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded tabular-nums ${
                  mins >= 1440
                    ? 'bg-[#F6F0E4] text-[#5B4B41]'
                    : mins >= 15
                      ? 'bg-red-50 text-red-700'
                      : mins >= 10
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-[#FFF1EB] text-[#B02F00]'
                }`}
              >
                {formatElapsedLabel(mins)}
              </span>
              {(o.roundNumber || 1) > 1 && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#1F1B10] text-white">
                  Round {o.roundNumber}
                </span>
              )}
            </div>
            <h3 className="font-mono font-bold text-base text-[#1F1B10] mt-1 tabular-nums">{kotTitle}</h3>
            <span className="text-xs font-medium text-[#5B4B41]">{getTableLabel(o)}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              title="Print KOT"
              onClick={() =>
                printKotTicket({
                  kotNumber: o.kotNumber,
                  orderId: o.id,
                  tableLabel: getTableLabel(o),
                  roundNumber: o.roundNumber,
                  notes: o.notes,
                  createdAt: o.createdAt,
                  items: o.items,
                })
              }
              className="p-1.5 rounded-lg hover:bg-[#FBF7EF] text-[#5B4B41] hover:text-[#1F1B10]"
            >
              <span className="material-symbols-outlined text-[18px]">print</span>
            </button>
            {['OWNER', 'MANAGER', 'CASHIER'].includes(user?.role || '') && (
              <button
                title="Void KOT"
                onClick={() => setVoidTarget(o)}
                className="p-1.5 rounded-lg hover:bg-red-50 text-red-600"
              >
                <span className="material-symbols-outlined text-[18px]">cancel</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1.5 flex-grow">
          {o.items.map((item) => (
            <div key={item.id} className="text-sm flex justify-between items-start">
              <div className="flex-1 pr-2">
                <span className="font-mono font-bold text-[#B02F00] tabular-nums">{item.quantity}×</span>
                <span className="ml-2 font-medium text-[#1F1B10]">{item.name}</span>
                {item.selectedModifiers && item.selectedModifiers.length > 0 && (
                  <p className="text-xs text-[#7C665B] ml-6">
                    + {item.selectedModifiers.map((x: any) => x.name).join(', ')}
                  </p>
                )}
                {item.notes && (
                  <p className="text-xs text-[#B02F00] font-medium ml-6">Note: {item.notes}</p>
                )}
              </div>
            </div>
          ))}
          {o.notes && (
            <div className="bg-[#FBF7EF] border border-[#E7DDD0] p-2 rounded-lg text-xs text-[#5B4B41]">
              Kitchen note: {o.notes}
            </div>
          )}
        </div>

        <button
          onClick={() => handleUpdateStatus(o.id, nextStatus)}
          className={`w-full py-2.5 rounded-lg text-xs font-semibold transition-colors ${btnClass}`}
        >
          {nextLabel}
        </button>
      </div>
    );
  };

  return (
    <div className="h-screen w-screen bg-[#FCF9F3] text-[#1F1B10] overflow-hidden flex flex-col font-sans">
      <header className="flex flex-wrap justify-between items-center w-full px-5 min-h-14 py-2 bg-white border-b border-[#E7DDD0] z-10 shrink-0 gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-base font-bold text-[#B02F00] tracking-tight mr-2">
            PostiKK Aaharr KDS
          </span>
          <button
            onClick={() => {
              kitchenAlertPlayer.unlock();
              setSoundEnabled(!soundEnabled);
            }}
            className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
              soundEnabled ? 'bg-[#B02F00] text-white border-[#B02F00]' : 'bg-white border-[#DDD2C3] text-[#5B4B41]'
            }`}
          >
            Sound: {soundEnabled ? 'ON' : 'MUTED'}
          </button>
          <button
            onClick={() => setVoiceLang(voiceLang === 'hi-IN' ? 'en-IN' : 'hi-IN')}
            className="px-3 py-1 rounded-lg text-xs font-semibold border border-[#DDD2C3] bg-white text-[#1F1B10]"
          >
            Voice: {voiceLang === 'hi-IN' ? 'हिंदी' : 'EN'}
          </button>
          <button
            onClick={() => setAutoPrint(!autoPrint)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
              autoPrint ? 'bg-[#1F1B10] text-white border-[#1F1B10]' : 'bg-white border-[#DDD2C3] text-[#5B4B41]'
            }`}
          >
            Auto-Print: {autoPrint ? 'ON' : 'OFF'}
          </button>
          <button
            onClick={async () => {
              try {
                const name = await connectBluetoothPrinter();
                setBlePrinterName(name);
              } catch (err: any) {
                alert(err.message);
              }
            }}
            className="px-3 py-1 rounded-lg text-xs font-semibold border border-[#DDD2C3] bg-white text-[#1F1B10]"
          >
            {isBleConnected() ? `BT: ${blePrinterName}` : 'Connect BT Printer'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="font-mono text-xs text-[#5B4B41] bg-[#FBF7EF] border border-[#E7DDD0] px-3 py-1 rounded-lg font-semibold tabular-nums">
            {time}
          </div>
          <button
            onClick={() => router.push('/manager')}
            className="px-3 py-1 border border-[#DDD2C3] bg-white rounded-lg text-xs font-semibold hover:border-[#B02F00]"
          >
            Floor
          </button>
          <button
            onClick={() => logout()}
            className="px-3 py-1 border border-[#DDD2C3] bg-white rounded-lg text-xs font-semibold hover:border-red-300 text-[#5B4B41]"
          >
            Logout
          </button>
        </div>
      </header>

      {streamStatus !== 'connected' && (
        <div
          data-testid="kds-stream-banner"
          className={`px-5 py-2 text-xs font-bold flex items-center justify-between gap-2 shrink-0 border-b ${
            streamStatus === 'offline'
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-amber-100 text-amber-950 border-amber-300'
          }`}
        >
          <span>
            {streamStatus === 'offline'
              ? 'Kitchen offline — internet connection lost. Reconnecting automatically...'
              : streamStatus === 'connecting'
                ? 'Connecting to live kitchen stream — polling every 5s as backup'
                : 'Live updates paused — polling every 5s'}
          </span>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-2.5 py-1 rounded bg-white/90 text-[#1F1B10] text-[11px] font-bold"
          >
            Refresh Now
          </button>
        </div>
      )}

      <main className="flex-1 grid grid-cols-1 md:grid-cols-3 w-full h-full overflow-hidden">
        <section className="flex flex-col border-r border-[#E7DDD0] bg-[#FCF9F3] h-full overflow-hidden">
          <div className="bg-[#FBF7EF] py-3 px-4 flex justify-between items-center border-b border-[#E7DDD0]">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#B02F00]">New Requests</h2>
            <span className="bg-[#FFF1EB] text-[#B02F00] border border-[#E7DDD0] px-2 py-0.5 rounded-md text-xs font-bold tabular-nums">
              {newOrders.length}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 custom-scrollbar">
            {loading ? (
              <div className="py-10 text-center text-xs text-[#7C665B]">Loading...</div>
            ) : newOrders.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#8C766D]">No pending orders.</div>
            ) : (
              newOrders.map((o) =>
                renderCard(o, 'Accept & Start Preparing', 'PREPARING', 'bg-[#B02F00] hover:bg-[#962800] text-white')
              )
            )}
          </div>
        </section>

        <section className="flex flex-col border-r border-[#E7DDD0] bg-[#FCF9F3] h-full overflow-hidden">
          <div className="bg-[#FBF7EF] py-3 px-4 flex justify-between items-center border-b border-[#E7DDD0]">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#B45309]">Preparing</h2>
            <span className="bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-md text-xs font-bold tabular-nums">
              {preparingOrders.length}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 custom-scrollbar">
            {preparingOrders.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#8C766D]">No active meals.</div>
            ) : (
              preparingOrders.map((o) =>
                renderCard(o, 'Mark Food Ready', 'READY', 'bg-[#1F1B10] hover:bg-[#343024] text-white')
              )
            )}
          </div>
        </section>

        <section className="flex flex-col bg-[#FCF9F3] h-full overflow-hidden">
          <div className="bg-[#FBF7EF] py-3 px-4 flex justify-between items-center border-b border-[#E7DDD0]">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#15803D]">Ready to Serve</h2>
            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md text-xs font-bold tabular-nums">
              {readyOrders.length}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 custom-scrollbar">
            {readyOrders.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#8C766D]">No food waiting.</div>
            ) : (
              readyOrders.map((o) =>
                renderCard(o, 'Mark Served (Dispatch)', 'SERVED', 'bg-[#15803D] hover:bg-[#166534] text-white')
              )
            )}
          </div>
        </section>
      </main>

      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white p-5 rounded-xl max-w-md w-full space-y-4 border border-[#E7DDD0] shadow-lg">
            <h3 className="font-bold text-base text-[#B91C1C]">Void KOT ({getTableLabel(voidTarget)})</h3>
            <input
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Reason (e.g. Guest cancelled, wrong item)"
              className="w-full border border-[#DDD2C3] rounded-lg px-3.5 py-2.5 text-sm bg-white outline-none focus:border-[#B02F00]"
            />
            <div className="flex gap-2.5">
              <button
                onClick={() => {
                  setVoidTarget(null);
                  setVoidReason('');
                }}
                className="flex-1 py-2.5 rounded-lg border border-[#DDD2C3] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleVoidOrder}
                disabled={voidReason.trim().length < 2}
                className="flex-1 py-2.5 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-40"
              >
                Void & Print Slip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
