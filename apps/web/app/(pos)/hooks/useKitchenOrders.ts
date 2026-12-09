import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@foodmart/shared';
import { useRealtimeStore } from '../stores/realtimeStore';
import { useEffect } from 'react';

export function useKitchenOrders(restaurantId: string | null) {
  const queryClient = useQueryClient();
  const lastOrderUpdate = useRealtimeStore((s) => s.lastOrderUpdate);
  const streamStatus = useRealtimeStore((s) => s.streamStatus);
  const streamConnected = streamStatus === 'connected';

  const query = useQuery({
    queryKey: ['kitchen-orders', restaurantId],
    queryFn: async () => {
      const res: any = await api.get(`/orders/restaurant/${restaurantId}`);
      return res.success ? res.data : [];
    },
    enabled: !!restaurantId,
    staleTime: 15_000,
    refetchInterval: streamConnected ? 30_000 : 5_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  // Sync cache with SSE notifications
  useEffect(() => {
    if (lastOrderUpdate && restaurantId) {
      queryClient.invalidateQueries({ queryKey: ['kitchen-orders', restaurantId] });
    }
  }, [lastOrderUpdate, restaurantId, queryClient]);

  return query;
}
