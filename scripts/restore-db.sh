#!/usr/bin/env bash
set -euo pipefail

# Restore drill / disaster recovery script for PostiKK Aaharr PostgreSQL backups
# Usage: DATABASE_URL=postgres://... ./scripts/restore-db.sh /path/to/postikk_aaharr_YYYYMMDDTHHMMSSZ.sql.gz

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_FILE="${1:?Usage: ./scripts/restore-db.sh /path/to/postikk_aaharr_YYYYMMDDTHHMMSSZ.sql.gz}"

if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "[restore] Backup file not found: ${BACKUP_FILE}" >&2
  exit 1
fi

if [[ ! -f "${BACKUP_FILE}.sha256" ]]; then
  echo "[restore] Backup checksum missing: ${BACKUP_FILE}.sha256" >&2
  exit 1
fi

echo "[restore] Verifying SHA-256 checksum..."
expected_hash="$(cut -d ' ' -f1 "${BACKUP_FILE}.sha256")"
if [[ ! "${expected_hash}" =~ ^[[:xdigit:]]{64}$ ]] ||
   [[ "$(wc -l < "${BACKUP_FILE}.sha256")" -ne 1 ]]; then
  echo "[restore] Invalid backup checksum file" >&2
  exit 1
fi
actual_hash="$(sha256sum "${BACKUP_FILE}" | cut -d ' ' -f1)"
if [[ "${actual_hash}" != "${expected_hash,,}" ]]; then
  echo "[restore] Backup checksum FAILED" >&2
  exit 1
fi

existing_tables="$(psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -Atqc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
if [[ "${existing_tables}" != "0" ]]; then
  echo "[restore] Target database is not empty; restore into a fresh database" >&2
  exit 1
fi

echo "[restore] Restoring ${BACKUP_FILE} into target database..."
gunzip -c "${BACKUP_FILE}" | psql "${DATABASE_URL}" -v ON_ERROR_STOP=1
echo "[restore] Verification query:"
psql "${DATABASE_URL}" -c "SELECT count(*) AS restaurants FROM \"Restaurant\";"
echo "[restore] Restore complete."
