# Populated migration and restore drill

Status: passed on a disposable local PostgreSQL 18 instance on 2026-12-16. This verifies a representative V3 baseline upgrade and a PostgreSQL archive restore. It does not verify the Linux scheduled backup scripts, remote object storage, a production database, or recovery time under production load.

## Reproduce safely on Windows CMD

Run from the Foodmart repository root. These commands create and remove only the exact local databases named below. Do not point `DATABASE_URL` at a shared or production database.

```bat
createdb -h 127.0.0.1 -U postgres foodmart_upgrade_drill_20261216
psql -h 127.0.0.1 -U postgres -d foodmart_upgrade_drill_20261216 -v ON_ERROR_STOP=1 -f prisma\migrations\000000_v3_baseline\migration.sql
psql -h 127.0.0.1 -U postgres -d foodmart_upgrade_drill_20261216 -v ON_ERROR_STOP=1 -f scripts\pre-alignment-restaurant.sql
set "DATABASE_URL=postgresql://postgres@127.0.0.1:5432/foodmart_upgrade_drill_20261216"
node_modules\.bin\prisma.cmd migrate resolve --applied 000000_v3_baseline --schema=prisma/schema.prisma
node_modules\.bin\prisma.cmd migrate deploy --schema=prisma/schema.prisma
psql -h 127.0.0.1 -U postgres -d foodmart_upgrade_drill_20261216 -v ON_ERROR_STOP=1 -f scripts\check-upgraded-restaurant.sql
node_modules\.bin\prisma.cmd migrate diff --from-url postgresql://postgres@127.0.0.1:5432/foodmart_upgrade_drill_20261216 --to-schema-datamodel prisma/schema.prisma --exit-code
pg_dump -h 127.0.0.1 -U postgres -Fc --no-owner --no-acl -f scripts\foodmart_upgrade_drill_20261216.dump foodmart_upgrade_drill_20261216
createdb -h 127.0.0.1 -U postgres foodmart_restore_drill_20261216
pg_restore -h 127.0.0.1 -U postgres -d foodmart_restore_drill_20261216 --exit-on-error --no-owner --no-acl scripts\foodmart_upgrade_drill_20261216.dump
psql -h 127.0.0.1 -U postgres -d foodmart_restore_drill_20261216 -v ON_ERROR_STOP=1 -f scripts\check-upgraded-restaurant.sql
set "DATABASE_URL=postgresql://postgres@127.0.0.1:5432/foodmart_restore_drill_20261216"
node_modules\.bin\prisma.cmd migrate status --schema=prisma/schema.prisma
dropdb -h 127.0.0.1 -U postgres foodmart_restore_drill_20261216
dropdb -h 127.0.0.1 -U postgres foodmart_upgrade_drill_20261216
del scripts\foodmart_upgrade_drill_20261216.dump
```

The first database starts with the original baseline SQL and ten linked business rows: restaurant, branch, floor, table, menu, category, item, order, order item, and confirmed payment. `migrate resolve` records the already installed baseline **only in this throwaway rehearsal**. Later migrations run normally. The assertion SQL checks preserved values and new defaults, including inventory and payment attempt tables.

## Observed result

- Four migrations tracked; the three post-baseline migrations applied.
- `UPGRADED_DATA_PRESERVED` before and after restore.
- Prisma schema diff: `No difference detected` (exit 0).
- Restore migration status: `Database schema is up to date!`
- Both disposable databases and the archive were removed.

## Remaining release checks

Run the production Linux `backup-db.sh` and `restore-db.sh` on the chosen host, including checksum and off-host upload/download. Restore a sanitized copy of a representative populated staging database and time the recovery. Confirm that application traffic is stopped or routed away during restoration, then exercise login, order, settlement and reporting against the restored database. The Windows machine's `bash.exe` has no `/bin/bash`, so those Linux scripts were not exercised here.
