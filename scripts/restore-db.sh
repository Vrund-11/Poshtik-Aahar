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

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "[restore] Verifying SHA-256 checksum..."
  sha256sum -c "${BACKUP_FILE}.sha256"
fi

echo "[restore] Restoring ${BACKUP_FILE} into target database..."
gunzip -c "${BACKUP_FILE}" | psql "${DATABASE_URL}" -v ON_ERROR_STOP=1
echo "[restore] Verification query:"
psql "${DATABASE_URL}" -c "SELECT count(*) AS restaurants FROM \"Restaurant\";"
echo "[restore] Restore complete."
