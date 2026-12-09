'use client';

import React, { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@foodmart/shared';
import { useCartStore } from '../../stores/cartStore';
import Link from 'next/link';
import { Badge, Button, EmptyState } from '@/components/ui';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  menuItemId: string;
  selectedModifiers?: any[];
}

interface OrderDetails {
  id: string;
  restaurantId: string;
  type: 'DINE_IN' | 'TAKEAWAY';
  status: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  createdAt: string;
  tokenNumber?: string;
  tableNumber?: string;
  notes?: string;
  items: OrderItem[];
}

export default function OrderDetailsPage() {
  const { id } = useParams();
  const router = useRouter();
  const addItem = useCartStore((s) => s.addItem);

  useEffect(() => {
    document.body.classList.add('auth-page-active');
    return () => document.body.classList.remove('auth-page-active');
  }, []);

  const { data: order, isLoading: orderLoading } = useQuery<OrderDetails | null>({
    queryKey: ['order', id],
    queryFn: async () => {
      const res: any = await api.get(`/orders/${id}`);
      return res.success ? res.data : null;
    },
    enabled: !!id,
  });

  const { data: restaurant, isLoading: restLoading } = useQuery<any | null>({
    queryKey: ['restaurant-info', order?.restaurantId],
    queryFn: async () => {
      const res: any = await api.get(`/restaurants/${order?.restaurantId}`);
      return res.success ? res.data : null;
    },
    enabled: !!order?.restaurantId,
  });

  const loading = orderLoading || restLoading;
  const restaurantAddress = restaurant?.branches?.[0]?.address || restaurant?.cuisineType || '';

  const handleReorderEverything = () => {
    if (!order || !order.items || order.items.length === 0) return;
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
    if (order.type === 'DINE_IN') {
      router.push(`/dine-in/${order.id}/cart`);
    } else {
      router.push(`/takeaway/${order.restaurantId}/cart`);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center p-6">
        <div className="max-w-md w-full">
          <EmptyState
            icon="receipt_long"
            title="Order not found"
            description="This receipt could not be found in your account."
            action={<Button href="/orders">Back to Orders</Button>}
          />
        </div>
      </div>
    );
  }

  const isActive = ['PREPARING', 'RECEIVED', 'CONFIRMED'].includes(order.status);
  const isCompleted = ['DELIVERED', 'SERVED', 'COMPLETED'].includes(order.status);
  const isCancelled = order.status === 'CANCELLED';

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/orders" className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <span className="font-bold text-base text-[#B02F00]">PostiKK Aaharr</span>
          </div>
          <Link href="/discover" className="text-xs font-semibold text-[#5B4B41] hover:text-[#B02F00]">
            Discover
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-6 space-y-5">
        <div className="fm-card p-5 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#7C665B]">Order Receipt</p>
            <h1 className="font-mono font-bold text-xl text-[#1F1B10] tabular-nums">
              #FM-{order.id.slice(-6).toUpperCase()}
            </h1>
            <p className="text-xs text-[#5B4B41]">
              {restaurant?.name || 'Partner Outlet'}
              {restaurantAddress ? ` · ${restaurantAddress}` : ''}
            </p>
          </div>
          <div className="text-right space-y-1">
            <Badge
              tone={
                isCompleted ? 'success' : isActive ? 'warning' : isCancelled ? 'danger' : 'neutral'
              }
            >
              {order.status}
            </Badge>
            <p className="text-[11px] text-[#7C665B] tabular-nums">
              {new Date(order.createdAt).toLocaleString('en-IN')}
            </p>
          </div>
        </div>

        <div className="fm-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#1F1B10]">Items Ordered</h2>
          <div className="divide-y divide-[#F0E7DA] text-xs">
            {order.items.map((item) => (
              <div key={item.id} className="py-2.5 flex items-start justify-between gap-4">
                <div>
                  <p className="font-semibold text-[#1F1B10]">
                    <span className="font-mono text-[#B02F00] mr-1.5">{item.quantity}×</span>
                    {item.name}
                  </p>
                  {item.selectedModifiers && item.selectedModifiers.length > 0 && (
                    <p className="text-[11px] text-[#7C665B] mt-0.5">
                      {item.selectedModifiers.map((m: any) => m.name).join(', ')}
                    </p>
                  )}
                </div>
                <span className="font-semibold tabular-nums text-[#1F1B10]">
                  ₹{Number(item.totalPrice).toFixed(2)}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-[#E7DDD0] pt-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#5B4B41]">
              <span>Subtotal</span>
              <span className="tabular-nums">₹{Number(order.subtotal).toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-[#5B4B41]">
              <span>Taxes (GST)</span>
              <span className="tabular-nums">₹{Number(order.taxAmount).toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-[#1F1B10] pt-1.5 border-t border-[#F0E7DA]">
              <span>Total Paid</span>
              <span className="text-[#B02F00] tabular-nums">₹{Number(order.totalAmount).toFixed(2)}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <Button onClick={handleReorderEverything}>Reorder Items</Button>
          <Button href="/orders" variant="outline">
            All Orders
          </Button>
        </div>
      </main>
    </div>
  );
}
