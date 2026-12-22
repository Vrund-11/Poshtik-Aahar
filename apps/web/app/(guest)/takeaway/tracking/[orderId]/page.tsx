'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { api, getSseBaseUrl } from '@foodmart/shared';
import Link from 'next/link';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  selectedModifiers?: Array<{ groupName: string; name: string; price: number }>;
}

interface OrderDetails {
  id: string;
  status: string;
  tokenNumber: string;
  totalAmount: number;
  paymentStatus?: string;
  refundSummary?: { processedPaise: number; checking: boolean; failed: boolean };
  gatewayOrderId?: string | null;
  items: OrderItem[];
  createdAt: string;
}

export default function TakeawayTrackingPage() {
  const { orderId } = useParams();
  const [order, setOrder] = useState<OrderDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sseConnected, setSseConnected] = useState(false);

  const fetchOrderDetails = async () => {
    if (!orderId) return;
    try {
      const qs = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('key') || '' : '';
      const storedKey = typeof window !== 'undefined' ? localStorage.getItem(`foodmart_tk_key_${orderId}`) || '' : '';
      const accessKey = qs || storedKey;
      if (qs && typeof window !== 'undefined') localStorage.setItem(`foodmart_tk_key_${orderId}`, qs);
      const res: any = await api.get(`/takeaway/${orderId}${accessKey ? `?key=${encodeURIComponent(accessKey)}` : ''}`);
      if (!res.success || !res.data) throw new Error(res.message || 'Order details are unavailable.');
      setOrder(res.data);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Could not load order details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrderDetails();
    const token = document.cookie.split('; ').find((r) => r.startsWith('foodmood_token='))?.split('=')[1];
    const qs = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('key') || '' : '';
    const storedKey = typeof window !== 'undefined' ? localStorage.getItem(`foodmart_tk_key_${orderId}`) || '' : '';
    const accessKey = qs || storedKey;
    const params = new URLSearchParams();
    if (token) params.set('token', token);
    if (accessKey) params.set('key', accessKey);

    const eventSource = new EventSource(`${getSseBaseUrl()}/sse/takeaway/${orderId}?${params.toString()}`);
    eventSource.onopen = () => setSseConnected(true);
    const handleEvent = () => fetchOrderDetails();
    eventSource.addEventListener('ORDER_STATUS_UPDATED', handleEvent);
    eventSource.addEventListener('ORDER_CONFIRMED', handleEvent);
    eventSource.addEventListener('ORDER_CANCELLED', handleEvent);
    eventSource.addEventListener('ORDER_READY', handleEvent);
    eventSource.addEventListener('ORDER_COMPLETE', handleEvent);
    eventSource.onerror = () => setSseConnected(false);
    const poll = window.setInterval(() => { void fetchOrderDetails(); }, 10_000);
    return () => { eventSource.close(); window.clearInterval(poll); };
  }, [orderId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center p-5">
        <div className="bg-white border border-[#E7DDD0] rounded-xl p-8 max-w-sm w-full text-center space-y-3">
          <h3 className="font-bold text-base text-[#1F1B10]">Order unavailable</h3>
          <p role="alert" className="text-sm text-red-700">{error || 'We could not find this order.'}</p>
          <button type="button" className="rounded-lg border border-[#DDD2C3] px-4 py-2 text-xs font-semibold" onClick={() => { setLoading(true); void fetchOrderDetails(); }}>Retry</button>
          <Link href="/discover" className="inline-block px-5 py-2 bg-[#B02F00] text-white rounded-lg text-xs font-semibold">
            Back to Discover
          </Link>
        </div>
      </div>
    );
  }

  const currentStep =
    order.status === 'DELIVERED' ? 4 : order.status === 'READY' ? 3 : order.status === 'PREPARING' ? 2 : 1;

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-3xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between">
          <Link href="/discover" className="text-xs font-semibold text-[#5B4B41] hover:text-[#1F1B10]">
            ← Home
          </Link>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5B4B41]">
            <span className={`w-1.5 h-1.5 rounded-full ${sseConnected ? 'bg-[#15803D]' : 'bg-[#8C766D]'}`} />
            {sseConnected ? 'Live updates' : 'Refreshing every 10 seconds'}
          </span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 md:px-6 pt-6 space-y-5">
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Update failed: {error}. Showing the last known order status.</p>}
        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 text-center space-y-4">
          <div>
            <p className="text-xs font-semibold text-[#7C665B]">Pickup Token</p>
            <p className="font-mono text-3xl font-bold text-[#B02F00] tabular-nums">#{order.tokenNumber}</p>
            <p className="text-sm font-semibold text-[#1F1B10] mt-1">
              {order.status === 'CANCELLED' ? 'Order cancelled. Contact the restaurant for help.' : currentStep >= 4
                ? 'Picked up · Enjoy your meal!'
                : currentStep === 3
                  ? 'Ready for pickup at counter!'
                  : currentStep === 2
                    ? 'Preparing your order in kitchen'
                    : 'Order received'}
            </p>
          </div>
          {order.status !== 'CANCELLED' && <div className="grid grid-cols-4 gap-2 text-left">
            {['Received', 'Preparing', 'Ready', 'Picked Up'].map((lbl, idx) => (
              <div key={lbl} className="space-y-1">
                <div className={`h-2 rounded-full ${idx + 1 <= currentStep ? 'bg-[#B02F00]' : 'bg-[#EFE7DA]'}`} />
                <p className={`text-[10px] font-semibold ${idx + 1 <= currentStep ? 'text-[#B02F00]' : 'text-[#8C766D]'}`}>
                  {lbl}
                </p>
              </div>
            ))}
          </div>}
        </div>

        <div className="bg-white border border-[#E7DDD0] rounded-xl p-5 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[#1F1B10]">Order Summary</h2>
          <div className="divide-y divide-[#F0E7DA]">
            {order.items.map((item) => (
              <div key={item.id} className="py-2 flex justify-between items-center">
                <span>
                  <strong className="tabular-nums">{item.quantity}×</strong> {item.name}
                </span>
                <span className="font-semibold tabular-nums">₹{item.totalPrice}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-[#E7DDD0] flex justify-between font-bold text-sm tabular-nums">
            <span>{order.paymentStatus === 'CONFIRMED'
              ? (order.gatewayOrderId ? 'Payment recorded online' : 'Payment recorded at counter')
              : order.status === 'CANCELLED' ? 'Cancelled order total'
              : order.gatewayOrderId ? 'Online payment confirmation pending'
              : order.status === 'DELIVERED' ? 'Payment status unavailable'
              : 'Amount due at pickup'}</span>
            <span className="text-[#B02F00]">₹{order.totalAmount}</span>
          </div>
          {order.refundSummary && (order.refundSummary.processedPaise > 0 || order.refundSummary.checking || order.refundSummary.failed) && (
            <section aria-label="Refund status" className="rounded-lg bg-[#FCF9F3] p-3 text-sm space-y-1">
              <h3 className="font-semibold">Refund status</h3>
              {order.refundSummary.processedPaise > 0 && <p>Refund processed: ₹{(order.refundSummary.processedPaise / 100).toFixed(2)}. Your payment provider may take additional time to credit it.</p>}
              {order.refundSummary.checking && <p>A refund request is being checked. Contact the restaurant for help.</p>}
              {order.refundSummary.failed && <p>A refund request failed. Contact the restaurant for help.</p>}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
