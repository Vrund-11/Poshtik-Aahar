import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeStore } from '../stores/realtimeStore';
import { TABLE_EVENTS, getCookie, getSseBaseUrl, queryKeys } from '@foodmart/shared';

const SSE_BASE = getSseBaseUrl();

/**
 * Opens an SSE connection to /sse/table/:sessionId.
 * Feeds all incoming events directly into Zustand realtimeStore.
 */
export function useTableStream(
  sessionId: string | null,
  onConnectionChange?: (connected: boolean) => void
) {
  const updateOrderStatus = useRealtimeStore((s) => s.updateOrderStatus);
  const setSessionStatus = useRealtimeStore((s) => s.setSessionStatus);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!sessionId) return;

    const token = getCookie('foodmood_token');
    const guestToken =
      typeof window !== 'undefined' ? localStorage.getItem('foodmood_guest_token') : null;
    const params = new URLSearchParams();
    if (token) params.set('token', token);
    if (guestToken) params.set('guestToken', guestToken);
    const url = `${SSE_BASE}/sse/table/${sessionId}?${params.toString()}`;
    const es = new EventSource(url);

    es.onopen = () => {
      if (onConnectionChange) onConnectionChange(true);
    };

    // Order lifecycle events → update individual order status
    const orderEvents = [
      TABLE_EVENTS.ORDER_RECEIVED,
      TABLE_EVENTS.ORDER_PREPARING,
      TABLE_EVENTS.ORDER_READY,
      TABLE_EVENTS.ORDER_SERVED,
      TABLE_EVENTS.ORDER_DELIVERED,
      TABLE_EVENTS.ORDER_STATUS_UPDATED,
      TABLE_EVENTS.ORDER_VOIDED,
    ];

    orderEvents.forEach((eventName) => {
      es.addEventListener(eventName, (e: MessageEvent) => {
        try {
          const data = JSON.parse(e.data);
          queryClient.invalidateQueries({ queryKey: queryKeys.sessionOrders(sessionId) });
          queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) });
          if (eventName === TABLE_EVENTS.ORDER_VOIDED && data.orderId) {
            updateOrderStatus(data.orderId, 'CANCELLED');
            return;
          }
          if (data.orderId && data.status) {
            updateOrderStatus(data.orderId, data.status);
          } else if (data.orderId) {
            const statusMap: Record<string, string> = {
              [TABLE_EVENTS.ORDER_RECEIVED]: 'RECEIVED',
              [TABLE_EVENTS.ORDER_PREPARING]: 'PREPARING',
              [TABLE_EVENTS.ORDER_READY]: 'READY',
              [TABLE_EVENTS.ORDER_SERVED]: 'SERVED',
              [TABLE_EVENTS.ORDER_DELIVERED]: 'DELIVERED',
            };
            if (statusMap[eventName]) {
              updateOrderStatus(data.orderId, statusMap[eventName]);
            }
          }
        } catch {
          // Malformed event data
        }
      });
    });

    // Session lifecycle events
    es.addEventListener(TABLE_EVENTS.BILL_GENERATED, () => {
      setSessionStatus('BILL_REQUESTED');
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) });
    });

    es.addEventListener(TABLE_EVENTS.TABLE_TRANSFERRED, () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.sessionOrders(sessionId) });
    });

    es.addEventListener(TABLE_EVENTS.MENU_UPDATED, () => {
      queryClient.invalidateQueries({ queryKey: ['menu'] });
    });

    es.addEventListener(TABLE_EVENTS.PAYMENT_CONFIRMED, () => {
      setSessionStatus('CLOSED');
    });

    es.addEventListener(TABLE_EVENTS.SESSION_CLOSED, () => {
      setSessionStatus('CLOSED');
      es.close();
    });

    es.onerror = () => {
      if (onConnectionChange) onConnectionChange(false);
      console.warn('[SSE] Table stream error — will auto-reconnect');
    };

    return () => {
      es.close();
      if (onConnectionChange) onConnectionChange(false);
    };
  }, [sessionId, updateOrderStatus, setSessionStatus, onConnectionChange, queryClient]);
}
