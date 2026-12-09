import { MenuRepository } from './menu.repository';
import { redis } from '../../config/redis';

export class MenuService {
  static async getRestaurantMenu(restaurantId: string) {
    const cacheKey = `menu:${restaurantId}`;

    // 1. Try reading from cache
    try {
      const cachedMenu = await redis.get(cacheKey);
      if (cachedMenu) {
        console.log(`[Cache] Serving menu for restaurant: ${restaurantId}`);
        return { data: JSON.parse(cachedMenu), cached: true };
      }
    } catch (err) {
      console.error('Cache read failed:', err);
    }

    // 2. Query DB
    const activeMenu = await MenuRepository.findActiveMenu(restaurantId);
    if (!activeMenu) {
      throw new Error('Active menu not found for this restaurant');
    }

    const categories = await MenuRepository.findCategoriesWithItems(activeMenu.id);

    // Sanitize and serialize Decimals and json modifiers
    const sanitizedMenu = categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      sortOrder: cat.sortOrder,
      isActive: cat.isActive,
      items: cat.items.map((item: any) => {
        let parsedModifiers = [];
        try {
          parsedModifiers = typeof item.modifiers === 'string'
            ? JSON.parse(item.modifiers)
            : (item.modifiers || []);
        } catch {
          parsedModifiers = [];
        }
        return {
          id: item.id,
          name: item.name,
          nameHi: item.nameHi || null,
          description: item.description,
          price: Number(item.price),
          imageUrl: item.imageUrl,
          isVeg: item.isVeg,
          dietaryType: item.dietaryType || (item.isVeg ? 'VEG' : 'NON_VEG'),
          avgRating: Number(item.avgRating || 0),
          ratingCount: item.ratingCount ?? 0,
          isAvailable: item.isAvailable,
          spiceLevel: item.spiceLevel ?? 0,
          isChefSpecial: Boolean(item.isChefSpecial),
          isBestseller: Boolean(item.isBestseller),
          sortOrder: item.sortOrder,
          modifiers: parsedModifiers,
        };
      }),
    }));

    // 3. Cache the serialized menu (1 hour TTL)
    try {
      await redis.set(cacheKey, JSON.stringify(sanitizedMenu), 'EX', 3600);
      console.log(`[Cache] Cached menu for restaurant: ${restaurantId}`);
    } catch (err) {
      console.error('Cache write failed:', err);
    }

    return { data: sanitizedMenu, cached: false };
  }
}
