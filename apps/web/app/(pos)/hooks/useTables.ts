import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@foodmart/shared';
import { useRealtimeStore } from '../stores/realtimeStore';
import { useEffect } from 'react';

export function useTables(floorId: string | null) {
  const queryClient = useQueryClient();
  const lastTableUpdate = useRealtimeStore((s) => s.lastTableUpdate);
  const streamConnected = useRealtimeStore((s) => s.streamStatus === 'connected');

  const query = useQuery({
    queryKey: ['tables-layout', floorId],
    queryFn: async () => {
      const res: any = await api.get(`/owner/floors/${floorId}/tables`);
      return res.success ? res.data : [];
    },
    enabled: !!floorId,
    staleTime: 15_000,
    refetchInterval: streamConnected ? 45_000 : 10_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  useEffect(() => {
    if (lastTableUpdate && floorId) {
      queryClient.invalidateQueries({ queryKey: ['tables-layout', floorId] });
    }
  }, [lastTableUpdate, floorId, queryClient]);

  return query;
}
