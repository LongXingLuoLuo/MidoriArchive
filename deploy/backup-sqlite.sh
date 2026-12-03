#!/usr/bin/env bash
set -euo pipefail

# 宿主机 crontab 示例（请替换为本脚本的绝对路径）：
# 0 3 * * * /path/to/midori-archive/deploy/backup-sqlite.sh
CONTAINER_NAME="${CONTAINER_NAME:-midori-archive}"
DATA_DIR="${DATA_DIR:-/app/data}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

if [[ ! "${RETENTION_DAYS}" =~ ^[0-9]+$ ]]; then
  echo "RETENTION_DAYS must be a non-negative integer" >&2
  exit 1
fi

backup_name="midori-$(date +%Y%m%d-%H%M%S).sqlite"
docker exec -e "BACKUP_DATA_DIR=${DATA_DIR}" -e "BACKUP_NAME=${backup_name}" \
  "${CONTAINER_NAME}" bun -e '
    import { Database } from "bun:sqlite";
    import { mkdirSync } from "node:fs";
    import { join } from "node:path";

    const dataDir = process.env.BACKUP_DATA_DIR;
    const backupDir = join(dataDir, "backups");
    mkdirSync(backupDir, { recursive: true });
    const db = new Database(join(dataDir, "midori.sqlite"), { readonly: true });
    try {
      db.run("VACUUM INTO ?", [join(backupDir, process.env.BACKUP_NAME)]);
    } finally {
      db.close();
    }
  '
docker exec "${CONTAINER_NAME}" find "${DATA_DIR%/}/backups" \
  -type f -name 'midori-????????-??????.sqlite' -mtime "+${RETENTION_DAYS}" -delete
echo "Backup created: ${DATA_DIR%/}/backups/${backup_name}"
