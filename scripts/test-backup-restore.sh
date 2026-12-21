#!/usr/bin/env bash
set -euo pipefail

# Exercise the Linux backup/restore scripts only against disposable loopback databases.
# Usage: PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGPASSWORD=... ./scripts/test-backup-restore.sh
if [[ "${PGHOST:-}" != "127.0.0.1" ]]; then
  echo "[drill] PGHOST must be 127.0.0.1" >&2
  exit 1
fi
if [[ ! "${PGPORT:-5432}" =~ ^[0-9]+$ || ! "${PGUSER:-}" =~ ^[A-Za-z0-9_-]+$ ]]; then
  echo "[drill] PGPORT and PGUSER must be simple local connection values" >&2
  exit 1
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_db="foodmart_backup_test_${BASHPID}_${RANDOM}"
restore_db="foodmart_restore_test_${BASHPID}_${RANDOM}"
scratch="$(mktemp -d "${repo_root}/scripts/.backup-restore-test.XXXXXXXX")"
source_created=false
restore_created=false
pg_port="${PGPORT:-5432}"
pg_user="${PGUSER}"

cleanup() {
  result=$?
  trap - EXIT
  if [[ "${restore_created}" == true ]] &&
     ! dropdb -h 127.0.0.1 -p "${pg_port}" -U "${pg_user}" "${restore_db}"; then
    echo "[drill] Could not drop ${restore_db}" >&2
    result=1
  fi
  if [[ "${source_created}" == true ]] &&
     ! dropdb -h 127.0.0.1 -p "${pg_port}" -U "${pg_user}" "${source_db}"; then
    echo "[drill] Could not drop ${source_db}" >&2
    result=1
  fi
  rm -rf -- "${scratch}"
  exit "${result}"
}
trap cleanup EXIT

source_url="postgresql://${pg_user}@127.0.0.1:${pg_port}/${source_db}"
restore_url="postgresql://${pg_user}@127.0.0.1:${pg_port}/${restore_db}"

createdb -h 127.0.0.1 -p "${pg_port}" -U "${pg_user}" "${source_db}"
source_created=true
createdb -h 127.0.0.1 -p "${pg_port}" -U "${pg_user}" "${restore_db}"
restore_created=true
psql "${source_url}" -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE "Restaurant" (id text PRIMARY KEY);
INSERT INTO "Restaurant" VALUES ('r1');
CREATE TABLE backup_restore_sentinel (id integer PRIMARY KEY, marker text NOT NULL);
INSERT INTO backup_restore_sentinel VALUES (1, 'BACKUP_OK');
SQL

BACKUP_DIR="${scratch}/backup" DATABASE_URL="${source_url}" bash "${repo_root}/scripts/backup-db.sh"
archive="$(find "${scratch}/backup" -maxdepth 1 -type f -name 'postikk_aaharr_*.sql.gz' -print -quit)"
if [[ -z "${archive}" || ! -f "${archive}.sha256" ]]; then
  echo "[drill] Backup archive or checksum missing" >&2
  exit 1
fi

mkdir "${scratch}/offhost"
cp "${archive}" "${archive}.sha256" "${scratch}/offhost/"
copied="${scratch}/offhost/$(basename "${archive}")"
DATABASE_URL="${restore_url}" bash "${repo_root}/scripts/restore-db.sh" "${copied}"
marker="$(psql "${restore_url}" -v ON_ERROR_STOP=1 -Atqc 'SELECT marker FROM backup_restore_sentinel WHERE id = 1')"
if [[ "${marker}" != "BACKUP_OK" ]]; then
  echo "[drill] Restored data mismatch" >&2
  exit 1
fi
if DATABASE_URL="${restore_url}" bash "${repo_root}/scripts/restore-db.sh" "${copied}" > "${scratch}/nonempty.log" 2>&1; then
  echo "[drill] Nonempty restore target was accepted" >&2
  exit 1
fi
if ! grep -q 'Target database is not empty' "${scratch}/nonempty.log"; then
  echo "[drill] Nonempty target failed for an unexpected reason" >&2
  exit 1
fi

printf 'corrupt' >> "${copied}"
if DATABASE_URL="${restore_url}" bash "${repo_root}/scripts/restore-db.sh" "${copied}" > "${scratch}/corrupt.log" 2>&1; then
  echo "[drill] Corrupt archive was accepted" >&2
  exit 1
fi
if ! grep -q 'FAILED' "${scratch}/corrupt.log"; then
  echo "[drill] Corrupt archive failed for an unexpected reason" >&2
  exit 1
fi
rm "${copied}.sha256"
if DATABASE_URL="${restore_url}" bash "${repo_root}/scripts/restore-db.sh" "${copied}" > "${scratch}/missing.log" 2>&1; then
  echo "[drill] Missing checksum was accepted" >&2
  exit 1
fi
if ! grep -q 'Backup checksum missing' "${scratch}/missing.log"; then
  echo "[drill] Missing checksum failed for an unexpected reason" >&2
  exit 1
fi
echo "[drill] Portable restore and checksum rejection passed"
