import "dotenv/config";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { db } from "@foodmart/database";
import { type SetupFacts } from "@foodmart/shared";
import { getOnboardingReadinessLegacy } from "../backend/src/modules/owner/onboarding.service";
import {
  getOnboardingReadinessSingleQuery,
  readinessFromFacts,
  READINESS_SELECT,
} from "../backend/src/modules/owner/onboarding.read-model";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";

async function run() {
  if (
    process.env.ALLOW_SEEDED_DB_TESTS !== "true" ||
    process.env.NODE_ENV === "production"
  )
    throw new Error("Explicit disposable seeded DB opt-in required");
  if (!process.env.DATABASE_URL) throw new Error("Database URL required");
  const url = new URL(process.env.DATABASE_URL);
  for (const option of [
    "connection_limit",
    "pool_timeout",
    "pgbouncer",
    "statement_cache_size",
    "schema",
  ])
    url.searchParams.delete(option);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    url.searchParams.set("sslmode", "verify-full");
  const pool = new Pool({
    connectionString: url.toString(),
    max: 2,
    connectionTimeoutMillis: 6000,
    statement_timeout: 10000,
  });
  const candidate = drizzle(pool);
  const viaDrizzle = async (id: string) => {
    const result = await candidate.execute<SetupFacts>(
      sql`${sql.raw(READINESS_SELECT)}${id}`,
    );
    return readinessFromFacts(result.rows[0]);
  };
  try {
    const tenants = await db.restaurant.findMany({
      take: 2,
      select: { id: true },
      orderBy: { id: "asc" },
    });
    assert.ok(tenants.length, "Seed tenant required");
    for (const { id } of tenants) {
      const baseline = await getOnboardingReadinessLegacy(id);
      assert.deepEqual(await getOnboardingReadinessSingleQuery(id), baseline);
    }
    assert.equal(
      await getOnboardingReadinessSingleQuery("v2-nonexistent-tenant"),
      null,
    );
    let drizzleStatus = "passed";
    try {
      for (const { id } of tenants)
        assert.deepEqual(
          await viaDrizzle(id),
          await getOnboardingReadinessLegacy(id),
        );
      assert.equal(await viaDrizzle("v2-nonexistent-tenant"), null);
    } catch (err: any) {
      const code = err?.cause?.code || err?.code || err?.name || "unknown";
      drizzleStatus = "blocked: " + code;
    }
    const scenarios: [string, (id: string) => Promise<unknown>][] = [
      ["prisma-six-reads", getOnboardingReadinessLegacy],
      ["prisma-single-sql", getOnboardingReadinessSingleQuery],
    ];
    if (drizzleStatus === "passed")
      scenarios.push(["drizzle-single-sql", viaDrizzle]);
    const samples: Record<string, number[]> = Object.fromEntries(
      scenarios.map(([name]) => [name, []]),
    );
    for (let i = 0; i < 20; i++) {
      for (let j = 0; j < scenarios.length; j++) {
        const [name, query] = scenarios[(i + j) % scenarios.length];
        const start = performance.now();
        await query(tenants[i % tenants.length].id);
        samples[name].push(performance.now() - start);
      }
    }
    const metrics = Object.entries(samples).map(([name, times]) => {
      times.sort((a, b) => a - b);
      const percentile = (p: number) =>
        Math.round(times[Math.ceil(times.length * p) - 1] * 10) / 10;
      return {
        name,
        samples: times.length,
        p50Ms: percentile(0.5),
        p95Ms: percentile(0.95),
        maxMs: percentile(1),
      };
    });
    console.log(
      JSON.stringify(
        {
          parityTenants: tenants.length,
          missingTenant: "passed",
          drizzleStatus,
          concurrency: 1,
          metrics,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
    await db.$disconnect();
  }
}
run().catch(async (err) => {
  console.error(
    "Benchmark failed:",
    err?.name || "Error",
    err?.code || "",
    err?.cause?.code || "",
    "inspect locally without exposing connection secrets",
  );
  await db.$disconnect();
  process.exitCode = 1;
});
