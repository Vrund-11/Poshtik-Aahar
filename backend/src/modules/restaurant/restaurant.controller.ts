import { Hono } from 'hono';
import { db } from '@foodmart/database';
import { RestaurantService } from './restaurant.service';
import { ensureTablesHaveShortCodes } from '../../lib/tableCodes';

const router = new Hono();

// ─────────────────────────────────────────────
// GET /restaurants (Discovery list — cached 6 hours)
// ─────────────────────────────────────────────
router.get('/', async (c) => {
  try {
    const { data, cached } = await RestaurantService.getDiscoveryList();
    return c.json({
      success: true,
      cached,
      data,
    });
  } catch (err: any) {
    c.status(500);
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// GET /restaurants/:id (Detail — cached 1 hour)
// ─────────────────────────────────────────────
router.get('/:id', async (c) => {
  const id = c.req.param('id');

  try {
    const { data, cached } = await RestaurantService.getRestaurantDetail(id);
    return c.json({
      success: true,
      cached,
      data,
    });
  } catch (err: any) {
    c.status(404);
    return c.json({
      success: false,
      message: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// GET /restaurants/:id/tables (Public table picker fallback when QR camera fails)
// ─────────────────────────────────────────────
router.get('/:id/tables', async (c) => {
  const id = c.req.param('id');
  const branches = await db.branch.findMany({
    where: { restaurantId: id, isActive: true },
    include: {
      floors: {
        orderBy: { sortOrder: 'asc' },
        include: {
          tables: {
            where: { isActive: true },
            orderBy: { number: 'asc' },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  const tables: Array<{
    id: string;
    number: number;
    capacity: number;
    status: string;
    qrCode: string;
    shortCode: string | null;
    floorName: string;
    branchName: string;
  }> = [];

  for (const b of branches) {
    for (const f of b.floors) {
      const hydrated = await ensureTablesHaveShortCodes(f.tables);
      for (const t of hydrated) {
        tables.push({
          id: t.id,
          number: t.number,
          capacity: t.capacity,
          status: t.status,
          qrCode: t.qrCode,
          shortCode: t.shortCode ?? null,
          floorName: f.name,
          branchName: b.name,
        });
      }
    }
  }

  return c.json({ success: true, data: tables });
});

export const restaurantRouter = router;
