#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="/srv/backups/ess-push-admin"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"
ENV_FILE="/srv/apps/ess-push-admin/infra/.env.prod"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

# Load non-sensitive DB identifiers from protected env file
POSTGRES_DB="$(grep -E '^POSTGRES_DB=' "${ENV_FILE}" | cut -d= -f2- || echo ess_push_center)"
POSTGRES_USER="$(grep -E '^POSTGRES_USER=' "${ENV_FILE}" | cut -d= -f2- || echo ess_push_app)"

OUT_FILE="${BACKUP_DIR}/ess_push_center_${TIMESTAMP}.dump"
docker exec ess-push-postgres pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -Fc > "${OUT_FILE}"
chmod 600 "${OUT_FILE}"

# Keep 7 days of daily compressed dumps
find "${BACKUP_DIR}" -type f -name 'ess_push_center_*.dump' -mtime +7 -delete
echo "[OK] Backup written: ${OUT_FILE} ($(stat -c%s "${OUT_FILE}") bytes)"
