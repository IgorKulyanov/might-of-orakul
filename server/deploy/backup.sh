#!/usr/bin/env bash
# Суточная копия сейвов (и заказов оплаты, если есть).
# Timer: orakul-backup.timer · вручную: /usr/local/bin/orakul-backup.sh
set -euo pipefail
DATA_DIR="${ORACUL_DATA_DIR:-/var/lib/orakul/data}"
SRC="${DATA_DIR}/users.json"
DEST_DIR="${ORACUL_BACKUP_DIR:-/var/backups/orakul}"
KEEP_DAYS="${ORACUL_BACKUP_KEEP:-14}"

mkdir -p "$DEST_DIR"
stamp="$(date +%Y-%m-%d_%H%M)"

if [[ -f "$SRC" ]]; then
  cp -a "$SRC" "$DEST_DIR/users-${stamp}.json"
  # «последний» для быстрого отката
  cp -a "$SRC" "$DEST_DIR/users-latest.json"
  echo "[orakul-backup] users → $DEST_DIR/users-${stamp}.json"
else
  echo "[orakul-backup] нет файла $SRC" >&2
fi

# ЮKassa-заказы (рядом с API data или в server/data)
for pay in \
  "${DATA_DIR}/payment-orders.json" \
  /opt/orakul/server/data/payment-orders.json
do
  if [[ -f "$pay" ]]; then
    cp -a "$pay" "$DEST_DIR/payment-orders-${stamp}.json"
    echo "[orakul-backup] payments → payment-orders-${stamp}.json"
    break
  fi
done

find "$DEST_DIR" -name 'users-*.json' ! -name 'users-latest.json' -mtime +"$KEEP_DAYS" -delete 2>/dev/null || true
find "$DEST_DIR" -name 'payment-orders-*.json' -mtime +"$KEEP_DAYS" -delete 2>/dev/null || true
echo "[orakul-backup] done"
