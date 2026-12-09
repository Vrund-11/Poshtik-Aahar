'use client';

import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useKitchenOrders } from '../../hooks/useKitchenOrders';
import { Badge, EmptyState, PageHeader, StatCard } from '@/components/ui';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface Order {
  id: string;
  kotNumber?: number | null;
  status: 'RECEIVED' | 'PREPARING' | 'READY' | 'SERVED' | 'DELIVERED' | 'CANCELLED';
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  type: 'DINE_IN' | 'TAKEAWAY';
  tokenNumber?: string | null;
  notes?: string;
  createdAt: string;
  items: OrderItem[];
  session?: {
    table: {
      number: number;
    };
  };
}

export default function OrderManagement() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<'ALL' | 'DINE_IN' | 'TAKEAWAY' | 'ACTIVE'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const { data: rawOrders = [], isLoading: loading } = useKitchenOrders(
    user?.restaurantId || null
  );
  const orders = rawOrders as Order[];

  const getElapsedTime = (createdAt: string) => {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
    if (mins >= 1440) return `${Math.floor(mins / 1440)}d ago`;
    if (mins >= 60) return `${Math.floor(mins / 60)}h ago`;
    return mins === 0 ? 'Just now' : `${mins}m ago`;
  };

  const statusTone = (status: Order['status']) => {
    switch (status) {
      case 'RECEIVED':
        return 'warning';
      case 'PREPARING':
        return 'primary';
      case 'READY':
      case 'SERVED':
      case 'DELIVERED':
        return 'success';
      case 'CANCELLED':
        return 'danger';
      default:
        return 'neutral';
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const hit =
        o.id.toLowerCase().includes(q) ||
        String(o.kotNumber || '').includes(q) ||
        o.session?.table?.number?.toString().includes(q) ||
        o.items.some((item) => item.name.toLowerCase().includes(q));
      if (!hit) return false;
    }
    if (filter === 'DINE_IN') return o.type === 'DINE_IN';
    if (filter === 'TAKEAWAY') return o.type === 'TAKEAWAY';
    if (filter === 'ACTIVE') return ['RECEIVED', 'PREPARING', 'READY'].includes(o.status);
    return true;
  });

  const activeOrders = orders.filter((o) => ['RECEIVED', 'PREPARING', 'READY'].includes(o.status));
  const pendingCount = orders.filter((o) => o.status === 'RECEIVED').length;
  const dineInLive = activeOrders.filter((o) => o.type === 'DINE_IN').length;
  const takeawayLive = activeOrders.filter((o) => o.type === 'TAKEAWAY').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Live Dispatch"
        title="Order Stream"
        subtitle="Real-time dine-in KOTs and takeaway tickets from PostgreSQL."
        actions={
          <div className="relative w-64">
            <span className="material-symbols-outlined text-[18px] text-[#7C665B] absolute left-3 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 pl-9 pr-3 bg-white border border-[#DDD2C3] rounded-lg text-xs outline-none focus:border-[#B02F00]"
              placeholder="Search orders, tables, dishes..."
            />
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Orders" value={orders.length} icon="receipt_long" hint="Loaded tickets" />
        <StatCard label="Active Now" value={activeOrders.length} icon="skillet" valueClassName="text-[#B02F00]" hint={`${pendingCount} waiting kitchen accept`} />
        <StatCard label="Dine-In Live" value={dineInLive} icon="table_restaurant" hint="Active floor tickets" />
        <StatCard label="Takeaway Live" value={takeawayLive} icon="local_mall" hint="Active parcel tickets" />
      </div>

      <div className="flex flex-wrap gap-2">
        {(['ALL', 'ACTIVE', 'DINE_IN', 'TAKEAWAY'] as const).map((opt) => (
          <button
            key={opt}
            onClick={() => setFilter(opt)}
            className={`fm-btn px-3 py-1.5 rounded-lg text-xs font-semibold ${
              filter === opt
                ? 'bg-[#B02F00] text-white'
                : 'bg-white border border-[#E7DDD0] text-[#5B4B41] hover:text-[#1F1B10]'
            }`}
          >
            {opt === 'ALL' ? 'All Orders' : opt === 'ACTIVE' ? 'Active' : opt === 'DINE_IN' ? 'Dine-In' : 'Takeaway'}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-56 bg-[#EFE7D8] rounded-xl" />
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          icon="receipt"
          title="No orders match filter"
          description="Try switching filters or placing a ticket on Counter POS."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredOrders.map((o) => {
            const ticketCode = o.kotNumber
              ? `KOT #${String(o.kotNumber).padStart(3, '0')}`
              : `FM-${o.id.slice(-4).toUpperCase()}`;
            return (
              <div
                key={o.id}
                className="fm-card p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <div className="flex justify-between items-start border-b border-[#F0E7DA] pb-2.5">
                    <div className="space-y-1">
                      <Badge tone={o.type === 'TAKEAWAY' ? 'neutral' : 'info'}>
                        {o.type === 'TAKEAWAY'
                          ? `Takeaway ${o.tokenNumber || ''}`.trim()
                          : `Table T-${String(o.session?.table?.number || '?').padStart(2, '0')}`}
                      </Badge>
                      <h3 className="font-mono font-bold text-sm text-[#1F1B10]">{ticketCode}</h3>
                    </div>
                    <span className="text-[11px] font-medium text-[#7C665B] tabular-nums">
                      {getElapsedTime(o.createdAt)}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {o.items.map((item) => (
                      <div key={item.id} className="flex justify-between gap-2">
                        <span className="text-[#1F1B10]">
                          <span className="font-mono font-semibold text-[#B02F00]">{item.quantity}×</span>{' '}
                          {item.name}
                        </span>
                        <span className="text-[#7C665B] tabular-nums">₹{Number(item.totalPrice)}</span>
                      </div>
                    ))}
                  </div>

                  {o.notes && (
                    <p className="bg-[#FBF7EF] border border-[#E7DDD0] px-2.5 py-1.5 rounded-md text-[11px] text-[#5B4B41]">
                      Note: {o.notes}
                    </p>
                  )}
                </div>

                <div className="border-t border-[#F0E7DA] pt-3 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-[#7C665B] uppercase block">Total</span>
                    <span className="font-bold text-sm text-[#1F1B10] tabular-nums">
                      ₹{Number(o.totalAmount).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <Badge tone={statusTone(o.status) as any}>{o.status}</Badge>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
