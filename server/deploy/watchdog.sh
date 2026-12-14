#!/usr/bin/env bash
# Сторож API: раз в минуту спрашивает /api/health.
# Два провала подряд → restart orakul-api. В игру/карты не лезет.
set -u

HEALTH_URL="${ORACUL_HEALTH_URL:-http://127.0.0.1:8787/api/health}"
STATE_FILE="${ORACUL_WATCHDOG_STATE:-/var/lib/orakul/watchdog-fails}"
LOG_FILE="${ORACUL_WATCHDOG_LOG:-/var/log/orakul-watchdog.log}"
LOCK_DIR=/var/lib/orakul
SERVICE="${ORACUL_API_SERVICE:-orakul-api}"
# Сколько подряд «молчит» — тогда рестарт (1 = слишком дёргано при деплое).
FAIL_NEED="${ORACUL_WATCHDOG_FAILS:-2}"
CURL_MAX="${ORACUL_WATCHDOG_CURL_MAX:-8}"

mkdir -p "$(dirname "$STATE_FILE")" "$(dirname "$LOG_FILE")" "$LOCK_DIR" 2>/dev/null || true

log() {
  local line="[orakul-watchdog] $(date -Is) $*"
  echo "$line" >>"$LOG_FILE" 2>/dev/null || true
  logger -t orakul-watchdog "$*" 2>/dev/null || true
}

read_fails() {
  local n
  n="$(cat "$STATE_FILE" 2>/dev/null || echo 0)"
  n="${n//[^0-9]/}"
  echo "${n:-0}"
}

write_fails() {
  echo "$1" >"$STATE_FILE" 2>/dev/null || true
}

# Деплой может положить этот файл на пару минут — не рестартим.
if [[ -f /var/lib/orakul/deploy.lock ]]; then
  exit 0
fi

# Юнит выключен вручную — не трогаем.
if ! systemctl is-enabled --quiet "$SERVICE" 2>/dev/null; then
  exit 0
fi

ok=0
body=""
if body="$(curl -fsS -m "$CURL_MAX" "$HEALTH_URL" 2>/dev/null)"; then
  if echo "$body" | grep -q '"ok"[[:space:]]*:[[:space:]]*true'; then
    ok=1
  fi
fi

# Процесс умер, а curl ещё мог поймать старый ответ — смотрим active.
if [[ "$ok" -eq 1 ]]; then
  if ! systemctl is-active --quiet "$SERVICE" 2>/dev/null; then
    ok=0
  fi
fi

if [[ "$ok" -eq 1 ]]; then
  if [[ "$(read_fails)" != "0" ]]; then
    log "ok again (was failing)"
  fi
  write_fails 0
  exit 0
fi

fails=$(( $(read_fails) + 1 ))
write_fails "$fails"
log "health FAIL #$fails body=${body:0:120}"

if [[ "$fails" -lt "$FAIL_NEED" ]]; then
  exit 0
fi

log "restarting $SERVICE after $fails fails"
if systemctl restart "$SERVICE"; then
  sleep 3
  if curl -fsS -m "$CURL_MAX" "$HEALTH_URL" 2>/dev/null | grep -q '"ok"[[:space:]]*:[[:space:]]*true'; then
    log "restart OK — health green"
    write_fails 0
  else
    log "restart done but health still bad — will retry next minute"
  fi
else
  log "systemctl restart FAILED"
fi

exit 0
