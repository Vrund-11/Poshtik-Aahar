import { useQuery } from '@tanstack/react-query';
import { queryKeys, api } from '@foodmart/shared';

/**
 * Fetches restaurant menu. Cached for 1 hour — menu rarely changes during a session.
 */
export function useMenu(restaurantId: string | null) {
  return useQuery({
    queryKey: queryKeys.menu(restaurantId || ''),
    queryFn: async () => {
      const res: any = await api.get(`/menus/${restaurantId}/menu`);
      if (Array.isArray(res?.data)) return res.data;
      if (Array.isArray(res?.data?.categories)) return res.data.categories;
      if (Array.isArray(res?.categories)) return res.categories;
      return [];
    },
    enabled: !!restaurantId,
    staleTime: 60 * 60 * 1000, // 1 hour
  });
}
