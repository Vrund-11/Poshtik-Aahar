import { useEffect } from 'react';
import { useRealtimeStore } from '../stores/realtimeStore';
import { TAKEAWAY_EVENTS, getCookie , getSseBaseUrl } from '@foodmart/shared';

const SSE_BASE = getSseBaseUrl();

/**
 * Opens an SSE connection to /sse/takeaway/:orderId.
 * Feeds status updates into Zustand realtimeStore.
 */
export function useTakeawayStream(orderId: string | null) {
  const updateOrderStatus = useRealtimeStore((s) => s.updateOrderStatus);

  useEffect(() => {
    if (!orderId) return;

    const token = getCookie('foodmood_token');
    const accessKey =
      typeof window !== 'undefined' ? localStorage.getItem(`foodmart_tk_key_${orderId}`) || '' : '';
    const qs = new URLSearchParams();
    if (token) qs.set('token', token);
    if (accessKey) qs.set('key', accessKey);
    const url = `${SSE_BASE}/sse/takeaway/${orderId}?${qs.toString()}`;
    const es = new EventSource(url);

    es.addEventListener(TAKEAWAY_EVENTS.ORDER_STATUS_UPDATED, (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data);
        if (data.status) {
          updateOrderStatus(orderId, data.status);
        }
      } catch { /* skip malformed */ }
    });

    es.addEventListener(TAKEAWAY_EVENTS.ORDER_CONFIRMED, () => {
      updateOrderStatus(orderId, 'PREPARING');
    });

    es.addEventListener(TAKEAWAY_EVENTS.ORDER_CANCELLED, () => {
      updateOrderStatus(orderId, 'CANCELLED');
    });

    es.addEventListener(TAKEAWAY_EVENTS.ORDER_COMPLETE, () => {
      updateOrderStatus(orderId, 'PICKED_UP');
      es.close();
    });

    es.onerror = () => {
      console.warn('[SSE] Takeaway stream error — will auto-reconnect');
    };

    return () => {
      es.close();
    };
  }, [orderId, updateOrderStatus]);
}
