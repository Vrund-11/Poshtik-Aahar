#!/usr/bin/env bash
set -euo pipefail

# Nightly PostgreSQL backup with optional Cloudflare R2 upload (10 GB free tier)
# Usage: DATABASE_URL=postgres://... [R2_BACKUP_URI=s3://bucket/backups] ./scripts/backup-db.sh

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/postikk-aaharr}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/postikk_aaharr_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
umask 077

echo "[backup] Starting pg_dump -> ${OUT_FILE}"
pg_dump "${DATABASE_URL}" --no-owner --no-acl --format=plain | gzip -9 > "${OUT_FILE}"
( cd "${BACKUP_DIR}" && sha256sum "$(basename "${OUT_FILE}")" > "$(basename "${OUT_FILE}").sha256" )

# Optional off-host upload to Cloudflare R2 (via rclone or awscli)
if [[ -n "${R2_RCLONE_REMOTE:-}" ]]; then
  echo "[backup] Uploading to R2 via rclone: ${R2_RCLONE_REMOTE}"
  rclone copy "${OUT_FILE}" "${R2_RCLONE_REMOTE}"
  rclone copy "${OUT_FILE}.sha256" "${R2_RCLONE_REMOTE}"
elif [[ -n "${R2_BACKUP_URI:-}" && -n "${R2_ENDPOINT_URL:-}" ]]; then
  echo "[backup] Uploading to R2 via aws s3 cp: ${R2_BACKUP_URI}"
  aws s3 cp "${OUT_FILE}" "${R2_BACKUP_URI}/" --endpoint-url "${R2_ENDPOINT_URL}"
  aws s3 cp "${OUT_FILE}.sha256" "${R2_BACKUP_URI}/" --endpoint-url "${R2_ENDPOINT_URL}"
fi

find "${BACKUP_DIR}" -type f -name "postikk_aaharr_*.sql.gz*" -mtime +"${RETENTION_DAYS}" -delete
echo "[backup] Complete: ${OUT_FILE}"
