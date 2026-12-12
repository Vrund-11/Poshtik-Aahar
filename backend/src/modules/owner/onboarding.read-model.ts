import { db, Prisma } from "@foodmart/database";
import { buildSetupChecks, type SetupFacts } from "@foodmart/shared";

// Fixed SQL only. The tenant ID is always bound as a parameter by the adapter.
// No credential fields are returned; only the derived gateway configuration flag.
export const READINESS_SELECT = `
SELECT r."setupCompleted" AS "defaultsSaved", r."allowDineIn", r."allowTakeaway",
       r."allowReservations", r."qrOrderingPaused",
       (r."securityMode" = 'PREPAID_FIRST') AS "prepaidRequired",
       (r."onlinePayEnabled" AND COALESCE(r."razorpayKeyId", '') <> ''
        AND COALESCE(r."razorpaySecretEnc", '') <> ''
        AND COALESCE(r."razorpayWebhookSecretEnc", '') <> '') AS "gatewayConfigured",
       (SELECT COUNT(*)::int FROM "Branch" b WHERE b."restaurantId" = r.id AND b."isActive") AS "activeBranches",
       (SELECT COUNT(*)::int FROM "MenuItem" i
         JOIN "MenuCategory" c ON c.id = i."categoryId"
         JOIN "Menu" m ON m.id = c."menuId"
         LEFT JOIN "Branch" b ON b.id = m."branchId"
         WHERE m."restaurantId" = r.id AND m."isActive" AND c."isActive" AND i."isAvailable"
           AND (m."branchId" IS NULL OR (b."isActive" AND b."restaurantId" = r.id))) AS "availableMenuItems",
       (SELECT COUNT(*)::int FROM "Table" t JOIN "Floor" f ON f.id = t."floorId"
         JOIN "Branch" b ON b.id = f."branchId"
         WHERE b."restaurantId" = r.id AND b."isActive" AND t."isActive") AS "activeTables",
       (SELECT COUNT(*)::int FROM "Staff" s WHERE s."restaurantId" = r.id AND s."isActive") AS "activeStaff",
       (r."setupCompleted" AND EXISTS(SELECT 1 FROM "tax_configs" tc WHERE tc."restaurantId" = r.id)) AS "taxConfigured"
FROM "Restaurant" r WHERE r.id = `;
export function readinessFromFacts(facts?: SetupFacts | null) {
  if (!facts) return null;
  const checks = buildSetupChecks(facts);
  const remainingRequired = checks.filter(
    (check) => check.state === "required",
  ).length;
  return { checks, remainingRequired, configured: remainingRequired === 0 };
}
export async function getOnboardingReadinessSingleQuery(restaurantId: string) {
  const rows = await db.$queryRaw<SetupFacts[]>(
    Prisma.sql`${Prisma.raw(READINESS_SELECT)}${restaurantId}`,
  );
  return readinessFromFacts(rows[0]);
}
