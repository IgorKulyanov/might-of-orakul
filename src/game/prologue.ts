/** Пролог после ника: один раз автоматически, пересмотр по желанию. */

import type { OwnedState } from "./types";

/** Лор-ролик перед входом (не фон меню). */
export const PROLOGUE_VIDEO = "/splash/splash-intro.mp4?v=2";

/** Fallback, если localStorage недоступен / setItem упал. */
const seenMemory = new Set<string>();

/** v2 — видео-лор; старый текстовый пролог не считается «уже видели». */
function prologueKey(login: string): string {
  return `orakul-prologue-seen:v2:${login.trim().toLowerCase()}`;
}

export function hasSeenPrologue(login: string): boolean {
  if (!login.trim()) return false;
  const key = prologueKey(login);
  if (seenMemory.has(key)) return true;
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return seenMemory.has(key);
  }
}

/** Есть ли хоть один локальный флаг «ролик видели» (без логина). */
export function anyLocalPrologueSeen(): boolean {
  try {
    for (const k of Object.keys(localStorage)) {
      if (
        /^orakul-prologue-seen:v2:/i.test(k) &&
        localStorage.getItem(k) === "1"
      ) {
        return true;
      }
    }
  } catch {
    /* ignore */
  }
  return seenMemory.size > 0;
}

/** Сейв аккаунта или локальный флаг по логину/нику — ролик уже был. */
export function playerHasSeenPrologue(
  login: string,
  owned?: OwnedState | null,
): boolean {
  if (owned?.prologueSeen) return true;
  return hasSeenPrologue(login);
}

export function markPrologueSeen(login: string): void {
  if (!login.trim()) return;
  const key = prologueKey(login);
  seenMemory.add(key);
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* private mode — память сессии уже отмечена */
  }
}

export function clearPrologueSeen(login: string): void {
  if (!login.trim()) return;
  const key = prologueKey(login);
  seenMemory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** Приветствие на тропах школ — один раз после вступительного ролика. */
export const TRAILS_WELCOME_ART = "/trails/prologue/welcome.jpg?v=1";

function trailsWelcomeKey(login: string): string {
  return `orakul-trails-welcome-seen:v1:${login.trim().toLowerCase()}`;
}

export function hasSeenTrailsWelcome(login: string): boolean {
  if (!login.trim()) return false;
  const key = trailsWelcomeKey(login);
  if (seenMemory.has(key)) return true;
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return seenMemory.has(key);
  }
}

export function markTrailsWelcomeSeen(login: string): void {
  if (!login.trim()) return;
  const key = trailsWelcomeKey(login);
  seenMemory.add(key);
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* private mode */
  }
}

export function clearTrailsWelcomeSeen(login: string): void {
  if (!login.trim()) return;
  const key = trailsWelcomeKey(login);
  seenMemory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function withPrologueSeen(owned: OwnedState): OwnedState {
  if (owned.prologueSeen) return owned;
  return { ...owned, prologueSeen: true };
}

/** Кадры пролога перед тропами школ. */
export type PrologueSlide = {
  title: string;
  body: string;
  /** Путь в /public, опционально. */
  art?: string;
};

export const PROLOGUE_SLIDES: PrologueSlide[] = [
  {
    title: "Врата оракула",
    body: "Мир держится на пяти школах. Ты ещё искатель — без знамени и без дома.",
    art: "/trails/prologue/slide-1.png",
  },
  {
    title: "Путь впереди",
    body: "Короткое обучение покажет вкус каждой силы. Потом выберешь школу — и откроется весь мир.",
    art: "/trails/prologue/slide-2.png",
  },
];
