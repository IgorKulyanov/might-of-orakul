/**
 * Баланс «Войны фракций» — цифры отдельно от UI/сервера.
 */
import type { Faction } from "./types";

/** Макс. зарядов действия (атака жрёт 1). */
export const WAR_ACTION_MAX = 3;

/** Реген 1 заряда, мс. */
export const WAR_ACTION_REGEN_MS = 25 * 60 * 1000;

/** Цена докупки 1 заряда алмазами. */
export const WAR_ACTION_DIAMOND_COST = 5;

/** Лимит игроков в гарнизоне обычной точки. */
export const WAR_GARRISON_CAP = 12;

/** Цитадель / центр — без лимита (маркер для UI). */
export const WAR_GARRISON_CAP_CITADEL = Number.POSITIVE_INFINITY;

/** Суточное золото за удержанную точку (фракции). */
export const WAR_DAILY_GOLD_PER_NODE = 8;

/** Бонус фракции за полный сектор (все 9 точек). */
export const WAR_DAILY_GOLD_FULL_SECTOR = 40;

/** Бонус за удержанную точку центра. */
export const WAR_DAILY_GOLD_CENTER_NODE = 14;

/** Личная надбавка, если стоишь в гарнизоне в момент тика. */
export const WAR_DAILY_GOLD_GARRISON_BONUS = 12;

/** Интервал суточной выплаты, мс. */
export const WAR_DAILY_CYCLE_MS = 24 * 60 * 60 * 1000;

/** Фон карты. */
export const WAR_MAP_BG = "/maps/map-bg.png";

/** Иконки точек войны (PNG с прозрачностью). */
export const WAR_NODE_ICON = {
  citadel: "/maps/war/citadel.png",
  outpost: "/maps/war/outpost.png",
  center: "/maps/war/center.png",
} as const;

/** Пиксельный размер арта карты (для contain-плоскости). */
export const WAR_MAP_W = 941;
export const WAR_MAP_H = 1672;
export const WAR_MAP_ASPECT = WAR_MAP_W / WAR_MAP_H;

/** LOD: дальше этого scale — только маркеры. */
export const WAR_LOD_FAR = 1.15;

/** LOD: ближе — полные иконки и названия. */
export const WAR_LOD_NEAR = 1.85;

/** Мин/макс зум камеры. */
export const WAR_ZOOM_MIN = 1;
export const WAR_ZOOM_MAX = 3.2;
/** В режиме расстановки можно чуть отдалить. */
export const WAR_ZOOM_MIN_PLACE = 0.72;

/**
 * Биом на арте → школа.
 * Север снег=death, запад лес=nature, восток вулкан=hell,
 * ЮЗ болото=water, ЮВ пустыня=life (жёлтый), центр=спорный.
 */
export const WAR_SECTOR_FACTION: Record<
  Exclude<WarSectorId, "center">,
  Faction
> = {
  north: "death",
  west: "nature",
  east: "hell",
  southwest: "water",
  southeast: "life",
};

export type WarSectorId =
  | "north"
  | "west"
  | "east"
  | "southwest"
  | "southeast"
  | "center";

export const WAR_SECTOR_LABEL: Record<WarSectorId, string> = {
  north: "Север · Смерть",
  west: "Запад · Природа",
  east: "Восток · Ад",
  southwest: "Юго-запад · Вода",
  southeast: "Юго-восток · Жизнь",
  center: "Центр · Спорный",
};

/** Цвета маркеров на войне (жизнь — жёлто-золотой, как SCHOOL_COLOR). */
export const WAR_FACTION_COLOR: Record<Faction | "neutral", string> = {
  water: "#0077b6",
  hell: "#e85d04",
  death: "#5a189a",
  life: "#e9c46a",
  nature: "#40916c",
  neutral: "#8d99ae",
};

export function warGarrisonCap(kind: "outpost" | "citadel" | "center"): number {
  return kind === "outpost" ? WAR_GARRISON_CAP : Number.POSITIVE_INFINITY;
}
