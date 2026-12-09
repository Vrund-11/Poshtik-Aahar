import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@foodmart/shared';
import { useRealtimeStore } from '../stores/realtimeStore';
import { useEffect } from 'react';

export function useTakeawayOrders(restaurantId: string | null) {
  const queryClient = useQueryClient();
  const lastOrderUpdate = useRealtimeStore((s) => s.lastOrderUpdate);
  const streamConnected = useRealtimeStore((s) => s.streamStatus === 'connected');

  const query = useQuery({
    queryKey: ['takeaway-orders', restaurantId],
    queryFn: async () => {
      const res: any = await api.get(`/takeaway/restaurant/${restaurantId}`);
      return res.success ? res.data : [];
    },
    enabled: !!restaurantId,
    staleTime: 15_000,
    refetchInterval: streamConnected ? 45_000 : 10_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  useEffect(() => {
    if (lastOrderUpdate && restaurantId) {
      queryClient.invalidateQueries({ queryKey: ['takeaway-orders', restaurantId] });
    }
  }, [lastOrderUpdate, restaurantId, queryClient]);

  return query;
}
