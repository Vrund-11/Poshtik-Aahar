import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@foodmart/shared';
import { useRealtimeStore } from '../stores/realtimeStore';
import { useEffect } from 'react';

export function useQueue(branchId: string | null) {
  const queryClient = useQueryClient();
  const lastQueueUpdate = useRealtimeStore((s) => s.lastQueueUpdate);
  const streamConnected = useRealtimeStore((s) => s.streamStatus === 'connected');

  const query = useQuery({
    queryKey: ['queue', branchId],
    queryFn: async () => {
      const res: any = await api.get(`/queue/${branchId}`);
      return res.success ? res.data : [];
    },
    enabled: !!branchId,
    staleTime: 15_000,
    refetchInterval: streamConnected ? 45_000 : 10_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  useEffect(() => {
    if (lastQueueUpdate && branchId) {
      queryClient.invalidateQueries({ queryKey: ['queue', branchId] });
    }
  }, [lastQueueUpdate, branchId, queryClient]);

  return query;
}
