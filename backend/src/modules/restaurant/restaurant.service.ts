import { RestaurantRepository } from './restaurant.repository';
import { redis } from '../../config/redis';

const DISCOVERY_LIST_TTL = 6 * 60 * 60; // 6 hours
const RESTAURANT_DETAIL_TTL = 60 * 60;  // 1 hour

function enrichRestaurantMetrics(r: any) {
  const ratings = (r.complaints || [])
    .map((c: any) => c.rating)
    .filter((v: any) => typeof v === 'number' && v > 0);
  const reviewCount = ratings.length;
  const rating =
    reviewCount > 0
      ? (ratings.reduce((s: number, n: number) => s + n, 0) / reviewCount).toFixed(1)
      : null;
  const orderCount = r.orderCount ?? 0;
  const { complaints: _c, ...rest } = r;
  return { ...rest, rating, reviewCount, orderCount };
}

export class RestaurantService {
  static async getDiscoveryList() {
    // Check Redis cache
    try {
      const cached = await redis.get('discovery:list');
      if (cached) {
        console.log('[Cache] Serving discovery list from Redis cache');
        return { data: JSON.parse(cached), cached: true };
      }
    } catch (err) {
      console.error('[Cache] Redis read error for discovery list:', err);
    }

    const raw = await RestaurantRepository.findActiveRestaurants();
    const restaurants = raw.map(enrichRestaurantMetrics);

    // Cache in Redis
    try {
      await redis.set('discovery:list', JSON.stringify(restaurants), 'EX', DISCOVERY_LIST_TTL);
      console.log('[Cache] Cached discovery list in Redis (6h TTL)');
    } catch (err) {
      console.error('[Cache] Redis write error for discovery list:', err);
    }

    return { data: restaurants, cached: false };
  }

  static async getRestaurantDetail(id: string) {
    // Check Redis cache
    try {
      const cached = await redis.get(`restaurant:${id}`);
      if (cached) {
        console.log(`[Cache] Serving restaurant ${id} from Redis cache`);
        return { data: JSON.parse(cached), cached: true };
      }
    } catch (err) {
      console.error(`[Cache] Redis read error for restaurant ${id}:`, err);
    }

    const raw = await RestaurantRepository.findUniqueActiveRestaurant(id);
    if (!raw || !['ACTIVE', 'TRIAL'].includes(raw.status)) {
      throw new Error('Restaurant not found or inactive');
    }
    const restaurant = enrichRestaurantMetrics(raw);

    // Cache in Redis
    try {
      await redis.set(`restaurant:${id}`, JSON.stringify(restaurant), 'EX', RESTAURANT_DETAIL_TTL);
      console.log(`[Cache] Cached restaurant ${id} in Redis (1h TTL)`);
    } catch (err) {
      console.error(`[Cache] Redis write error for restaurant ${id}:`, err);
    }

    return { data: restaurant, cached: false };
  }
}
