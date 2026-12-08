/**
 * Короткий круг дня: задания + тропа + арена.
 * Не заменяет награды режимов — только ритуал «сегодня 0/3».
 */

import { loadDailies } from "./dailies";

const KEY = "orakul-daily-missions-v1";

export type DailyMissionsState = {
  day: string;
  /** Забрал хотя бы одно задание дня. */
  quests: boolean;
  /** Сыграл бой тропы (победа/поражение/выход). */
  campaign: boolean;
  /** Сыграл бой арены. */
  arena: boolean;
  /** Мелкая награда за 3/3 уже выдана. */
  bonusClaimed: boolean;
};

function todayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fresh(day = todayKey()): DailyMissionsState {
  return {
    day,
    quests: false,
    campaign: false,
    arena: false,
    bonusClaimed: false,
  };
}

export function loadDailyMissions(): DailyMissionsState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return syncQuestsFromDailies(fresh());
    const parsed = JSON.parse(raw) as Partial<DailyMissionsState>;
    const today = todayKey();
    if (parsed.day !== today) {
      const next = fresh(today);
      saveDailyMissions(next);
      return syncQuestsFromDailies(next);
    }
    return syncQuestsFromDailies({
      day: today,
      quests: Boolean(parsed.quests),
      campaign: Boolean(parsed.campaign),
      arena: Boolean(parsed.arena),
      bonusClaimed: Boolean(parsed.bonusClaimed),
    });
  } catch {
    return syncQuestsFromDailies(fresh());
  }
}

export function saveDailyMissions(state: DailyMissionsState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private mode */
  }
}

/** Если уже забирал дейлик сегодня — плитка «задания» сразу зелёная. */
function syncQuestsFromDailies(state: DailyMissionsState): DailyMissionsState {
  if (state.quests) return state;
  try {
    const d = loadDailies();
    if (d.day === state.day && (d.claimed?.length ?? 0) > 0) {
      const next = { ...state, quests: true };
      saveDailyMissions(next);
      return next;
    }
  } catch {
    /* ignore */
  }
  return state;
}

export function markDailyMissionQuests(): DailyMissionsState {
  const s = loadDailyMissions();
  if (s.quests) return s;
  const next = { ...s, quests: true };
  saveDailyMissions(next);
  return next;
}

export function markDailyMissionCampaign(): DailyMissionsState {
  const s = loadDailyMissions();
  if (s.campaign) return s;
  const next = { ...s, campaign: true };
  saveDailyMissions(next);
  return next;
}

export function markDailyMissionArena(): DailyMissionsState {
  const s = loadDailyMissions();
  if (s.arena) return s;
  const next = { ...s, arena: true };
  saveDailyMissions(next);
  return next;
}

export function dailyMissionProgress(state: DailyMissionsState): {
  done: number;
  total: number;
  complete: boolean;
} {
  const done =
    (state.quests ? 1 : 0) + (state.campaign ? 1 : 0) + (state.arena ? 1 : 0);
  return { done, total: 3, complete: done >= 3 };
}

/** Мелкая доплата за закрытый круг (поверх наград режимов). */
export const DAILY_MISSION_BONUS_GOLD = 25;

export function claimDailyMissionBonus(): {
  ok: boolean;
  gold: number;
  state: DailyMissionsState;
  reason?: string;
} {
  const s = loadDailyMissions();
  const { complete } = dailyMissionProgress(s);
  if (!complete) {
    return { ok: false, gold: 0, state: s, reason: "Ещё не все шаги" };
  }
  if (s.bonusClaimed) {
    return { ok: false, gold: 0, state: s, reason: "Уже получено" };
  }
  const next = { ...s, bonusClaimed: true };
  saveDailyMissions(next);
  return { ok: true, gold: DAILY_MISSION_BONUS_GOLD, state: next };
}

export function msUntilDailyReset(): number {
  const now = new Date();
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return Math.max(0, next.getTime() - now.getTime());
}

export function formatResetLeft(ms: number): string {
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h <= 0) return `${m} мин`;
  return `${h} ч ${String(m).padStart(2, "0")} мин`;
}
