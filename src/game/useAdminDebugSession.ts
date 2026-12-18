import { useEffect, useState } from "react";
import {
  ADMIN_DEBUG_EVENT,
  adminDebugRemainingMs,
  expireAdminDebugSessionIfNeeded,
  getAdminDebugUntil,
  isAdminDebugActive,
} from "./adminDebugSession";

/** Реактивный доступ к 5-минутной админ-отладке. */
export function useAdminDebugSession(): {
  active: boolean;
  remainingMs: number;
  until: number;
} {
  const [until, setUntil] = useState(() => getAdminDebugUntil());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const sync = () => {
      expireAdminDebugSessionIfNeeded();
      setUntil(getAdminDebugUntil());
      setNow(Date.now());
    };
    sync();
    window.addEventListener(ADMIN_DEBUG_EVENT, sync);
    window.addEventListener("storage", sync);
    const id = window.setInterval(sync, 1000);
    return () => {
      window.removeEventListener(ADMIN_DEBUG_EVENT, sync);
      window.removeEventListener("storage", sync);
      window.clearInterval(id);
    };
  }, []);

  const remainingMs = Math.max(0, until - now);
  return {
    active: remainingMs > 0 && isAdminDebugActive(now),
    remainingMs: adminDebugRemainingMs(now),
    until,
  };
}
