import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeStore } from '../stores/realtimeStore';
import { api, RESTAURANT_EVENTS, getSseBaseUrl, queryKeys } from '@foodmart/shared';

const SSE_BASE = getSseBaseUrl();
const BACKOFF_MS = [1000, 2000, 5000, 10000, 15000];

export function useRestaurantStream(restaurantId: string | null) {
  const queryClient = useQueryClient();
  const {
    setStreamStatus,
    touchEvent,
    notifyOrderUpdate,
    notifyTableUpdate,
    notifyReservationUpdate,
    notifyQueueUpdate,
    notifyServiceRequestUpdate,
    notifyVerifyPendingUpdate,
  } = useRealtimeStore();

  useEffect(() => {
    if (!restaurantId) return;

    let cancelled = false;
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let hadDisconnect = false;

    const invalidateAllAfterRecovery = () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.kitchenOrders(restaurantId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.takeawayOrders(restaurantId) });
      queryClient.invalidateQueries({ queryKey: ['tables-layout'] });
      queryClient.invalidateQueries({ queryKey: ['queue'] });
      notifyOrderUpdate();
      notifyTableUpdate();
      notifyVerifyPendingUpdate();
      notifyServiceRequestUpdate();
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      if (retryTimer) clearTimeout(retryTimer);
      const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
      attempt++;
      retryTimer = setTimeout(() => {
        void connect();
      }, delay);
    };

    const connect = async () => {
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        hadDisconnect = true;
        setStreamStatus('offline');
        return;
      }

      if (es) {
        es.close();
        es = null;
      }

      setStreamStatus(hadDisconnect ? 'degraded' : 'connecting');

      let ticket = '';
      try {
        // Fetches a single-use 60s opaque ticket (also triggers HttpOnly cookie refresh if 15m expired)
        const ticketRes: any = await api.post('/auth/sse-ticket', undefined, {
          skipAuthRedirect: true,
        });
        ticket = ticketRes?.data?.ticket || '';
      } catch {
        hadDisconnect = true;
        setStreamStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'degraded'
        );
        scheduleReconnect();
        return;
      }

      if (cancelled || !ticket) {
        if (!cancelled) {
          hadDisconnect = true;
          setStreamStatus('degraded');
          scheduleReconnect();
        }
        return;
      }

      const url = `${SSE_BASE}/sse/restaurant/${restaurantId}?ticket=${encodeURIComponent(ticket)}`;
      const source = new EventSource(url, { withCredentials: true });
      es = source;

      const onConnected = () => {
        if (cancelled) return;
        const wasRecovering = hadDisconnect;
        hadDisconnect = false;
        attempt = 0;
        setStreamStatus('connected');
        touchEvent();
        if (wasRecovering) {
          invalidateAllAfterRecovery();
        }
      };

      source.onopen = onConnected;
      source.addEventListener('CONNECTED', onConnected);
      source.addEventListener('PING', () => touchEvent());

      const orderEvents = [
        RESTAURANT_EVENTS.NEW_ORDER,
        RESTAURANT_EVENTS.ORDER_STATUS_UPDATED,
        RESTAURANT_EVENTS.NEW_TAKEAWAY,
        RESTAURANT_EVENTS.ORDER_VOIDED,
      ];
      orderEvents.forEach((evt) => {
        source.addEventListener(evt, () => {
          notifyOrderUpdate();
          queryClient.invalidateQueries({ queryKey: queryKeys.kitchenOrders(restaurantId) });
          queryClient.invalidateQueries({ queryKey: queryKeys.takeawayOrders(restaurantId) });
        });
      });

      const tableEvents = [
        RESTAURANT_EVENTS.TABLE_SEATED,
        RESTAURANT_EVENTS.TABLE_VERIFIED,
        RESTAURANT_EVENTS.TABLE_TRANSFERRED,
        RESTAURANT_EVENTS.TABLE_STATE_CHANGED,
        RESTAURANT_EVENTS.BILL_REQUESTED,
        RESTAURANT_EVENTS.PAYMENT_PENDING_CONFIRMATION,
        RESTAURANT_EVENTS.PAYMENT_RECEIVED,
        RESTAURANT_EVENTS.TABLE_COMPLETED,
        RESTAURANT_EVENTS.TABLE_CLOSED,
      ];
      tableEvents.forEach((evt) => {
        source.addEventListener(evt, () => notifyTableUpdate());
      });

      source.addEventListener(RESTAURANT_EVENTS.TABLE_VERIFY_PENDING, () => {
        notifyVerifyPendingUpdate();
        notifyTableUpdate();
      });

      source.addEventListener(RESTAURANT_EVENTS.SERVICE_REQUEST, () => {
        notifyServiceRequestUpdate();
      });

      source.addEventListener(RESTAURANT_EVENTS.SERVICE_REQUEST_RESOLVED, () => {
        notifyServiceRequestUpdate();
      });

      source.addEventListener(RESTAURANT_EVENTS.NEW_RESERVATION, () => notifyReservationUpdate());
      source.addEventListener(RESTAURANT_EVENTS.RESERVATION_STATUS_CHANGED, () =>
        notifyReservationUpdate()
      );
      source.addEventListener(RESTAURANT_EVENTS.QUEUE_UPDATE, () => notifyQueueUpdate());
      source.addEventListener(RESTAURANT_EVENTS.QUEUE_UPDATED, () => notifyQueueUpdate());

      source.onerror = () => {
        if (cancelled) return;
        // Close dead EventSource explicitly so expired single-use ticket is never reused
        source.close();
        if (es === source) es = null;
        hadDisconnect = true;
        setStreamStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'degraded'
        );
        scheduleReconnect();
      };
    };

    const handleOnline = () => {
      if (cancelled) return;
      attempt = 0;
      void connect();
    };

    const handleOffline = () => {
      if (cancelled) return;
      hadDisconnect = true;
      if (es) {
        es.close();
        es = null;
      }
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      setStreamStatus('offline');
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    void connect();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (es) es.close();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  }, [
    restaurantId,
    queryClient,
    setStreamStatus,
    touchEvent,
    notifyOrderUpdate,
    notifyTableUpdate,
    notifyReservationUpdate,
    notifyQueueUpdate,
    notifyServiceRequestUpdate,
    notifyVerifyPendingUpdate,
  ]);
}
