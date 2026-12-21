import { db } from '@foodmart/database';
import { getNowIST } from '../../lib/offerEngine';

export class InventoryService {
  static async deductForOrder(
    orderId: string,
    items: Array<{ menuItemId: string; quantity: number }>
  ) {
    try {
      const order = await db.order.findUnique({ where: { id: orderId }, select: { restaurantId: true } });
      if (!order) return;
      const { restaurantId } = order;
      const menuItemIds = items.map((i) => i.menuItemId);
      const recipes = await db.menuItemRecipe.findMany({
        where: {
          menuItemId: { in: menuItemIds },
          menuItem: { category: { menu: { restaurantId } } },
          rawMaterial: { restaurantId },
        },
      });
      if (recipes.length === 0) return;

      const deltaByMaterial = new Map<string, number>();
      for (const item of items) {
        for (const rec of recipes.filter((r) => r.menuItemId === item.menuItemId)) {
          const used = Number(rec.qtyPerServing) * item.quantity;
          deltaByMaterial.set(
            rec.rawMaterialId,
            (deltaByMaterial.get(rec.rawMaterialId) || 0) + used
          );
        }
      }

      await db.$transaction(async (tx) => {
        for (const [rawMaterialId, used] of deltaByMaterial.entries()) {
          await tx.rawMaterial.update({
            where: { id: rawMaterialId, restaurantId },
            data: { currentStock: { decrement: used } },
          });
          await tx.stockMovement.create({
            data: {
              rawMaterialId,
              deltaQty: -used,
              reason: 'ORDER_DEDUCTION',
              referenceId: orderId,
            },
          });
        }
      });
    } catch (err) {
      console.error('[Inventory] Auto-deduct failed (non-fatal):', err);
    }
  }

  static async reverseForVoid(orderId: string) {
    try {
      const order = await db.order.findUnique({ where: { id: orderId }, select: { restaurantId: true } });
      if (!order) return;
      const { restaurantId } = order;
      const movements = await db.stockMovement.findMany({
        where: { referenceId: orderId, reason: 'ORDER_DEDUCTION', rawMaterial: { restaurantId } },
      });
      if (movements.length === 0) return;

      await db.$transaction(async (tx) => {
        for (const mv of movements) {
          const restore = Math.abs(Number(mv.deltaQty));
          await tx.rawMaterial.update({
            where: { id: mv.rawMaterialId, restaurantId },
            data: { currentStock: { increment: restore } },
          });
          await tx.stockMovement.create({
            data: {
              rawMaterialId: mv.rawMaterialId,
              deltaQty: restore,
              reason: 'ADJUSTMENT',
              referenceId: `void:${orderId}`,
            },
          });
        }
      });
    } catch (err) {
      console.error('[Inventory] Void stock reverse failed (non-fatal):', err);
    }
  }

  /**
   * Predicts tomorrow's dish demand using 4 weeks of same-weekday sales (IST),
   * weighted 40% (1w ago), 30% (2w ago), 20% (3w ago), 10% (4w ago), plus raw material needs.
   */
  static async getTomorrowPrepForecast(restaurantId: string) {
    const nowIST = getNowIST();
    const tomorrowDay = (nowIST.dayOfWeek + 1) % 7;
    const fourWeeksAgo = new Date(Date.now() - 29 * 86400 * 1000);

    const orders = await db.order.findMany({
      where: {
        restaurantId,
        status: { not: 'CANCELLED' },
        createdAt: { gte: fourWeeksAgo },
      },
      select: {
        createdAt: true,
        items: { select: { menuItemId: true, name: true, quantity: true } },
      },
    });

    // Bucket by weeks-ago (1..4) for matching weekday
    const itemStats = new Map<string, { name: string; buckets: number[] }>();
    const todayStartIstMs =
      Math.floor((Date.now() + 330 * 60 * 1000) / 86400000) * 86400000;

    for (const ord of orders) {
      const ordIst = getNowIST(ord.createdAt);
      if (ordIst.dayOfWeek !== tomorrowDay) continue;
      const ordDayIstMs =
        Math.floor((ord.createdAt.getTime() + 330 * 60 * 1000) / 86400000) * 86400000;
      const diffDays = Math.round((todayStartIstMs - ordDayIstMs) / 86400000);
      const weeksAgoIdx = Math.min(3, Math.max(0, Math.floor(diffDays / 7)));

      for (const it of ord.items) {
        const entry = itemStats.get(it.menuItemId) || { name: it.name, buckets: [0, 0, 0, 0] };
        entry.buckets[weeksAgoIdx] += it.quantity;
        itemStats.set(it.menuItemId, entry);
      }
    }

    const weights = [0.4, 0.3, 0.2, 0.1];
    const dishForecasts = Array.from(itemStats.entries())
      .map(([menuItemId, info]) => {
        const predictedQty = Math.max(
          1,
          Math.ceil(
            info.buckets.reduce((s, qty, idx) => s + qty * weights[idx], 0)
          )
        );
        return { menuItemId, name: info.name, predictedQty };
      })
      .sort((a, b) => b.predictedQty - a.predictedQty)
      .slice(0, 20);

    const recipeRows = await db.menuItemRecipe.findMany({
      where: {
        menuItemId: { in: dishForecasts.map((d) => d.menuItemId) },
        menuItem: { category: { menu: { restaurantId } } },
        rawMaterial: { restaurantId },
      },
      include: { rawMaterial: true },
    });

    const materialNeeds = new Map<
      string,
      { id: string; name: string; unit: string; neededQty: number; currentStock: number }
    >();
    for (const df of dishForecasts) {
      for (const r of recipeRows.filter((x) => x.menuItemId === df.menuItemId)) {
        const prev = materialNeeds.get(r.rawMaterialId) || {
          id: r.rawMaterialId,
          name: r.rawMaterial.name,
          unit: r.rawMaterial.unit,
          neededQty: 0,
          currentStock: Number(r.rawMaterial.currentStock),
        };
        prev.neededQty = Number((prev.neededQty + Number(r.qtyPerServing) * df.predictedQty).toFixed(3));
        materialNeeds.set(r.rawMaterialId, prev);
      }
    }

    return {
      tomorrowWeekday: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
        tomorrowDay
      ],
      dishes: dishForecasts,
      materialsNeeded: Array.from(materialNeeds.values()).map((m) => ({
        ...m,
        shortfallQty: Number(Math.max(0, m.neededQty - m.currentStock).toFixed(3)),
      })),
    };
  }
}
