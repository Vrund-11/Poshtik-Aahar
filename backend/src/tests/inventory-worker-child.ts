import { db } from '@foodmart/database';
import { drainInventoryOperations } from '../modules/inventory/inventory-operations';

async function main() {
  await drainInventoryOperations(100);
  await db.$disconnect();
}

main().catch(async error => {
  console.error(error);
  await db.$disconnect();
  process.exitCode = 1;
});
