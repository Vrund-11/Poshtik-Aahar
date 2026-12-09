'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { api } from '@foodmart/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../stores/authStore';
import { useCartStore } from '../stores/cartStore';
import { useOrderHistory } from '../hooks/useOrderHistory';
import { useRestaurants } from '../hooks/useRestaurants';
import Navigation from '../components/Navigation';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  menuItemId: string;
  selectedModifiers?: any[];
}

interface Order {
  id: string;
  restaurantId: string;
  type: 'DINE_IN' | 'TAKEAWAY';
  status: string;
  totalAmount: number;
  createdAt: string;
  restaurantName?: string;
  itemsCount: number;
  items: OrderItem[];
}

export default function MyOrdersPage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const addItem = useCartStore((s) => s.addItem);

  useEffect(() => {
    if (!authLoading && !user) router.push('/guest-login');
  }, [authLoading, user, router]);

  const [activeTab, setActiveTab] = useState<'ALL' | 'DINE_IN' | 'TAKEAWAY'>('ALL');
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  const { data: orderHistory = [], isLoading: ordersLoading } = useOrderHistory(user?.userId || null);
  const { data: restaurants = [] } = useRestaurants();
  const { data: reservations = [] } = useQuery<any[]>({
    queryKey: ['my-reservations', user?.userId],
    queryFn: async () => {
      const res: any = await api.get('/reservations/customer/my');
      return res.success ? res.data : [];
    },
    enabled: !!user?.userId,
  });

  const orders = useMemo<Order[]>(() => {
    if (!orderHistory) return [];
    const nameMap = new Map<string, string>(restaurants.map((r: any) => [r.id as string, r.name as string]));
    return (orderHistory as any[]).map((o: any) => ({
      id: o.id,
      restaurantId: o.restaurantId,
      type: o.type,
      status: o.status,
      totalAmount: Number(o.totalAmount),
      createdAt: o.createdAt,
      restaurantName: nameMap.get(o.restaurantId) || 'PostiKK Aaharr Partner',
      itemsCount: o.items?.reduce((sum: number, i: any) => sum + i.quantity, 0) || 0,
      items: o.items || [],
    }));
  }, [orderHistory, restaurants]);

  const filteredOrders = orders.filter((o) => activeTab === 'ALL' || o.type === activeTab);

  const handleReorder = (order: Order) => {
    if (!order.items?.length) return;
    setReorderingId(order.id);
    order.items.forEach((item) => {
      addItem(
        {
          menuItemId: item.menuItemId,
          name: item.name,
          price: Number(item.unitPrice),
          quantity: item.quantity,
          selectedModifiers: item.selectedModifiers || [],
          notes: '',
        },
        order.restaurantId
      );
    });
    router.push(order.type === 'DINE_IN' ? `/dine-in/${order.restaurantId}/cart` : `/takeaway/${order.restaurantId}/cart`);
  };

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-20 md:pb-12">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-4xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/discover" className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <h1 className="text-base font-bold text-[#1F1B10]">Order History</h1>
          </div>
          <Link href="/discover" className="text-xs font-semibold text-[#B02F00] hover:underline">
            Explore
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 md:px-6 pt-6 space-y-5">
        <div className="flex gap-2">
          {(['ALL', 'DINE_IN', 'TAKEAWAY'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border ${
                activeTab === tab
                  ? 'bg-[#B02F00] border-[#B02F00] text-white'
                  : 'bg-white border-[#E7DDD0] text-[#5B4B41]'
              }`}
            >
              {tab === 'ALL' ? 'All Orders' : tab === 'DINE_IN' ? 'Dine-In' : 'Takeaway'}
            </button>
          ))}
        </div>

        <section className="space-y-3">
          {ordersLoading ? (
            <div className="p-8 text-center text-xs text-[#7C665B]">Loading order history...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="bg-white border border-[#E7DDD0] rounded-xl p-10 text-center text-xs text-[#7C665B]">
              No past orders found.
            </div>
          ) : (
            filteredOrders.map((order) => (
              <div key={order.id} className="bg-white border border-[#E7DDD0] rounded-xl p-4 space-y-2.5 text-xs">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <p className="font-semibold text-sm text-[#1F1B10]">{order.restaurantName}</p>
                    <p className="text-[#7C665B] tabular-nums">
                      {order.type} · {new Date(order.createdAt).toLocaleDateString('en-IN')} · {order.itemsCount} item(s)
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#F6F0E4] text-[#1F1B10] font-semibold">
                    {order.status}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#F0E7DA]">
                  <span className="font-bold text-sm text-[#B02F00] tabular-nums">₹{order.totalAmount}</span>
                  <div className="flex gap-2">
                    <Link href={`/orders/${order.id}`} className="px-3 py-1 rounded border border-[#E7DDD0] font-semibold">
                      Details
                    </Link>
                    <button
                      onClick={() => handleReorder(order)}
                      disabled={reorderingId === order.id}
                      className="px-3 py-1 rounded bg-[#B02F00] text-white font-semibold"
                    >
                      Reorder
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>

        {reservations.length > 0 && (
          <section className="bg-white border border-[#E7DDD0] rounded-xl divide-y divide-[#EFE7DA] text-xs">
            <div className="px-4 py-3 font-bold text-sm text-[#1F1B10]">Upcoming Reservations</div>
            {reservations.map((r) => (
              <div key={r.id} className="px-4 py-3 flex justify-between items-center">
                <div>
                  <p className="font-semibold">{r.branch?.restaurant?.name} ({r.branch?.name})</p>
                  <p className="text-[#7C665B] tabular-nums">
                    {new Date(r.date).toLocaleDateString('en-IN')} · {r.timeSlot} · Party of {r.partySize}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">{r.status}</span>
              </div>
            ))}
          </section>
        )}
      </main>

      <Navigation />
    </div>
  );
}
