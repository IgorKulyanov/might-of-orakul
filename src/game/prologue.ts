/** Пролог после ника: один раз автоматически, пересмотр по желанию. */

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
