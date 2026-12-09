/**
 * Тропа / арена: незавершённый бой после закрытия приложения = поражение.
 * Сворачивание само по себе не карает — только если бой не довели до конца
 * и зашли снова (или перезагрузили страницу).
 */

import { applyArenaLoss, loadArena } from "./arena";
import { applyCampaignLoss, loadCampaign } from "./campaign";

const KEY = "orakul-daily-fight-v1";

export type OpenDailyFight = {
  mode: "campaign" | "arena";
  day: string;
  at: number;
};

function todayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function markOpenDailyFight(mode: "campaign" | "arena"): void {
  const payload: OpenDailyFight = {
    mode,
    day: todayKey(),
    at: Date.now(),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(payload));
  } catch {
    /* private mode */
  }
}

export function clearOpenDailyFight(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function peekOpenDailyFight(): OpenDailyFight | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OpenDailyFight>;
    if (parsed.mode !== "campaign" && parsed.mode !== "arena") return null;
    if (typeof parsed.day !== "string") return null;
    return {
      mode: parsed.mode,
      day: parsed.day,
      at: Number(parsed.at) || 0,
    };
  } catch {
    return null;
  }
}

/**
 * Если вчерашний/битый флаг — просто стереть.
 * Если сегодняшний незакрытый бой — засчитать поражение и вернуть режим.
 */
export function resolveAbandonedDailyFight(): "campaign" | "arena" | null {
  const open = peekOpenDailyFight();
  if (!open) return null;
  const today = todayKey();
  if (open.day !== today) {
    clearOpenDailyFight();
    return null;
  }
  if (open.mode === "campaign") applyCampaignLoss(loadCampaign());
  else applyArenaLoss(loadArena());
  clearOpenDailyFight();
  return open.mode;
}
