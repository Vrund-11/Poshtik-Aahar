import { db } from '@foodmart/database';

const MAX_ATTEMPTS = 12;
const BACKOFF_MS = [1_000, 5_000, 30_000, 120_000, 600_000];

type MaterialDelta = { rawMaterialId: string; deltaQty: number };

/** Persist this operation inside the caller's order/payment transaction. */
export async function enqueueInventoryOperation(
  tx: any,
  params: { orderId: string; restaurantId: string; operation: 'DEDUCT' | 'REVERSE'; payload?: MaterialDelta[] }
) {
  const idempotencyKey = `${params.orderId}:${params.operation}`;
  const payload = params.payload || [];
  await tx.inventoryOperation.upsert({
    where: { idempotencyKey },
    create: {
      idempotencyKey,
      orderId: params.orderId,
      restaurantId: params.restaurantId,
      operation: params.operation,
      payload,
    },
    update: {},
  });
}

/** Snapshot recipe consumption when enqueuing, so later menu edits cannot change an old order. */
export async function inventoryPayloadForItems(
  tx: any,
  restaurantId: string,
  items: Array<{ menuItemId: string; quantity: number }>
): Promise<MaterialDelta[]> {
  const recipes = await tx.menuItemRecipe.findMany({
    where: {
      menuItemId: { in: [...new Set(items.map((item) => item.menuItemId))] },
      menuItem: { category: { menu: { restaurantId } } },
      rawMaterial: { restaurantId },
    },
  });
  const totals = new Map<string, number>();
  for (const item of items) {
    for (const recipe of recipes) {
      if (recipe.menuItemId !== item.menuItemId) continue;
      totals.set(recipe.rawMaterialId, (totals.get(recipe.rawMaterialId) || 0) + Number(recipe.qtyPerServing) * item.quantity);
    }
  }
  return [...totals].map(([rawMaterialId, deltaQty]) => ({ rawMaterialId, deltaQty: -deltaQty }));
}

async function processOne() {
  const claimed = await db.$queryRaw<Array<{ id: string; attempts: number }>>`
    UPDATE inventory_operations
    SET status = 'PROCESSING', attempts = attempts + 1, "updatedAt" = NOW()
    WHERE id = (
      SELECT id FROM inventory_operations
      WHERE (status = 'PENDING' AND "nextAttemptAt" <= NOW())
         OR (status = 'PROCESSING' AND "updatedAt" < NOW() - INTERVAL '2 minutes')
      ORDER BY "createdAt"
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, attempts
  `;
  if (!claimed.length) return false;
  const id = claimed[0].id;
  try {
    await db.$transaction(async (tx: any) => {
      await tx.$queryRaw`SELECT id FROM inventory_operations WHERE id = ${id} FOR UPDATE`;
      const op = await tx.inventoryOperation.findUniqueOrThrow({ where: { id } });
      if (op.status !== 'PROCESSING' || op.attempts !== claimed[0].attempts) return;
      if (op.operation === 'REVERSE') {
        const deduction = await tx.inventoryOperation.findUnique({ where: { idempotencyKey: `${op.orderId}:DEDUCT` } });
        if (deduction && deduction.status !== 'COMPLETED') throw new Error('Waiting for inventory deduction before reversal');
      }
      const movements = op.operation === 'DEDUCT'
        ? (op.payload as MaterialDelta[])
        : await tx.stockMovement.findMany({
            where: { referenceId: op.orderId, reason: 'ORDER_DEDUCTION' },
            select: { rawMaterialId: true, deltaQty: true },
          }).then((rows: any[]) => rows.map((row) => ({ rawMaterialId: row.rawMaterialId, deltaQty: Math.abs(Number(row.deltaQty)) })));
      for (const movement of movements) {
        const key = `${op.idempotencyKey}:${movement.rawMaterialId}`;
        const alreadyApplied = await tx.stockMovement.findUnique({ where: { idempotencyKey: key }, select: { id: true } });
        if (alreadyApplied) continue;
        await tx.rawMaterial.update({
          where: { id: movement.rawMaterialId, restaurantId: op.restaurantId },
          data: { currentStock: { increment: movement.deltaQty } },
        });
        await tx.stockMovement.create({
          data: {
            rawMaterialId: movement.rawMaterialId,
            deltaQty: movement.deltaQty,
            reason: op.operation === 'DEDUCT' ? 'ORDER_DEDUCTION' : 'ADJUSTMENT',
            referenceId: op.operation === 'DEDUCT' ? op.orderId : `void:${op.orderId}`,
            idempotencyKey: key,
          },
        });
      }
      await tx.inventoryOperation.update({ where: { id }, data: { status: 'COMPLETED', lastError: null } });
    });
  } catch (error) {
    const attempt = claimed[0].attempts;
    const terminal = attempt >= MAX_ATTEMPTS;
    const delay = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];
    await db.$executeRaw`
      UPDATE inventory_operations
      SET status = ${terminal ? 'FAILED' : 'PENDING'},
          "nextAttemptAt" = NOW() + (${delay} * INTERVAL '1 millisecond'),
          "lastError" = ${String(error).slice(0, 1000)},
          "updatedAt" = NOW()
      WHERE id = ${id} AND status = 'PROCESSING' AND attempts = ${attempt}
    `;
    console.error(`[Inventory] operation ${id} ${terminal ? 'failed permanently' : 'will retry'}:`, error);
  }
  return true;
}

let workerRunning = false;
export async function drainInventoryOperations(batchSize = 50) {
  if (workerRunning) return 0;
  workerRunning = true;
  try {
    let processed = 0;
    while (processed < batchSize && await processOne()) processed++;
    return processed;
  } finally {
    workerRunning = false;
  }
}

export function startInventoryOperationWorker() {
  const timer = setInterval(() => { void drainInventoryOperations().catch((error) => console.error('[Inventory] worker poll failed:', error)); }, 2_000);
  timer.unref();
  return () => clearInterval(timer);
}
