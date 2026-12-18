/**
 * Обычным игрокам не светим консольные хелперы и горячие клавиши DevTools.
 * После «Отладка клиента · 5 мин» в админке — снова можно.
 * Это не криптозащита (исходник в браузере), но закрывает случайный F12.
 */
import {
  ADMIN_DEBUG_EVENT,
  expireAdminDebugSessionIfNeeded,
  isAdminDebugActive,
} from "./adminDebugSession";
import {
  installActionLogGlobals,
  uninstallActionLogGlobals,
} from "./actionLog";

function isInspectHotkey(e: KeyboardEvent): boolean {
  const key = e.key;
  if (key === "F12") return true;
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (e.ctrlKey && e.shiftKey && (k === "i" || k === "j" || k === "c")) {
    return true;
  }
  if (e.metaKey && e.altKey && (k === "i" || k === "j" || k === "c")) {
    return true;
  }
  if ((e.ctrlKey || e.metaKey) && k === "u") return true;
  return false;
}

function syncLogGlobals(): void {
  expireAdminDebugSessionIfNeeded();
  if (isAdminDebugActive()) installActionLogGlobals();
  else uninstallActionLogGlobals();
}

export function installClientDebugGuard(): void {
  if (typeof window === "undefined") return;

  syncLogGlobals();
  window.addEventListener(ADMIN_DEBUG_EVENT, syncLogGlobals);
  window.addEventListener("storage", syncLogGlobals);

  window.addEventListener(
    "keydown",
    (e) => {
      if (isAdminDebugActive()) return;
      if (!isInspectHotkey(e)) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );

  window.addEventListener(
    "contextmenu",
    (e) => {
      if (isAdminDebugActive()) return;
      const t = e.target;
      if (t instanceof HTMLElement) {
        const tag = t.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || t.isContentEditable) {
          return;
        }
      }
      e.preventDefault();
    },
    true,
  );
}
