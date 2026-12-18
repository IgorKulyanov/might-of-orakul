/**
 * Временная сессия отладки клиента (надписи, тест оракулов, owner-boost UI…).
 * Включается только из админки и сама гаснет через TTL — чтобы не светить
 * служебные регуляторы обычным игрокам.
 */

const KEY = "orakul-admin-debug-until";
/** Тот же флаг, что в devMode.ts — без циклического импорта. */
const DEV_FLAG = "orakul_dev_tools";
export const ADMIN_DEBUG_EVENT = "orakul-admin-debug";
export const ADMIN_DEBUG_TTL_MS = 5 * 60 * 1000;

export function getAdminDebugUntil(): number {
  try {
    return Math.max(0, Math.floor(Number(localStorage.getItem(KEY)) || 0));
  } catch {
    return 0;
  }
}

export function adminDebugRemainingMs(now = Date.now()): number {
  return Math.max(0, getAdminDebugUntil() - now);
}

export function isAdminDebugActive(now = Date.now()): boolean {
  return adminDebugRemainingMs(now) > 0;
}

function emit(): void {
  try {
    window.dispatchEvent(new Event(ADMIN_DEBUG_EVENT));
  } catch {
    /* ignore */
  }
}

/** Старт / продление сессии. Возвращает unix-ms конца. */
export function startAdminDebugSession(
  ttlMs: number = ADMIN_DEBUG_TTL_MS,
): number {
  const until = Date.now() + Math.max(30_000, Math.floor(ttlMs));
  try {
    localStorage.setItem(KEY, String(until));
    localStorage.setItem(DEV_FLAG, "1");
  } catch {
    /* private mode */
  }
  emit();
  return until;
}

export function clearAdminDebugSession(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(DEV_FLAG);
  } catch {
    /* ignore */
  }
  emit();
}

/** Если срок вышел — гасим флаги (идемпотентно). */
export function expireAdminDebugSessionIfNeeded(now = Date.now()): boolean {
  const until = getAdminDebugUntil();
  if (until <= 0) return false;
  if (until > now) return false;
  clearAdminDebugSession();
  return true;
}

export function formatAdminDebugRemaining(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
