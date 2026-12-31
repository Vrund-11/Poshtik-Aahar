import { db } from '@foodmart/database';
import { auditModifierConfiguration } from '../lib/modifierAudit';

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--restaurant' || !args[1]?.trim()) {
    throw new Error('Usage: tsx backend/src/scripts/audit-modifiers.ts --restaurant RESTAURANT_ID');
  }
  const restaurantId = args[1].trim();
  let cursor: string | undefined;
  let scanned = 0;
  let invalid = 0;
  do {
    const page = await db.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return tx.menuItem.findMany({
        where: { category: { menu: { restaurantId } } },
        select: { id: true, price: true, modifiers: true },
        orderBy: { id: 'asc' }, take: 250,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
    });
    for (const item of page) {
      scanned++;
      if (auditModifierConfiguration(item) === 'invalid') {
        invalid++;
        process.stdout.write(JSON.stringify({ itemId: item.id, result: 'invalid' }) + '\n');
      }
    }
    cursor = page.length === 250 ? page[page.length - 1].id : undefined;
  } while (cursor);
  process.stdout.write(JSON.stringify({ scanned, invalid, note: 'Pages are read separately; concurrent menu edits may affect results.' }) + '\n');
}

main().catch(() => {
  console.error('Audit failed. Check database access and command arguments.');
  process.exitCode = 1;
}).finally(() => db.$disconnect());
