import { db } from '@foodmart/database';

export class RestaurantRepository {
  static async findActiveRestaurants() {
    const [restaurants, orderGroups] = await Promise.all([
      db.restaurant.findMany({
        where: {
          status: {
            in: ['ACTIVE', 'TRIAL'],
          },
        },
        include: {
          branches: {
            where: { isActive: true },
          },
          photos: {
            orderBy: { sortOrder: 'asc' },
          },
          complaints: {
            where: { rating: { not: null } },
            select: { rating: true },
          },
        },
      }),
      db.order.groupBy({
        by: ['restaurantId'],
        where: { status: { notIn: ['CANCELLED'] } },
        _count: { _all: true },
      }),
    ]);

    const orderCountMap = new Map(orderGroups.map((g) => [g.restaurantId, g._count._all]));
    return restaurants.map((r) => ({ ...r, orderCount: orderCountMap.get(r.id) ?? 0 }));
  }

  static async findUniqueActiveRestaurant(id: string) {
    const [restaurant, orderCount] = await Promise.all([
      db.restaurant.findUnique({
        where: { id },
        include: {
          branches: {
            where: { isActive: true },
          },
          photos: {
            orderBy: { sortOrder: 'asc' },
          },
          complaints: {
            where: { rating: { not: null } },
            select: { rating: true },
          },
        },
      }),
      db.order.count({
        where: { restaurantId: id, status: { notIn: ['CANCELLED'] } },
      }),
    ]);

    if (!restaurant) return null;
    return { ...restaurant, orderCount };
  }
}
