import { FACTIONS } from "./heroes";
import type { Faction, ManaCost, ManaPool, PlayerState } from "./types";

export function canPay(pool: ManaPool, cost: ManaCost): boolean {
  for (const f of FACTIONS) {
    const need = cost[f] ?? 0;
    if (need > 0 && (pool[f] ?? 0) < need) return false;
  }
  return true;
}

export function payMana(pool: ManaPool, cost: ManaCost): void {
  for (const f of FACTIONS) {
    const need = cost[f] ?? 0;
    if (need <= 0) continue;
    // Не уходим в минус (баг ИИ / рассинхрон цены), даже если canPay промахнулся.
    pool[f] = Math.max(0, (pool[f] ?? 0) - need);
  }
}

/** Своя школа оракула; чужой ключ из эффекта — только если это реальная фракция. */
export function manaSchoolOf(
  p: PlayerState,
  faction?: Faction | string | null,
): Faction {
  if (faction && FACTIONS.includes(faction as Faction)) {
    return faction as Faction;
  }
  if (FACTIONS.includes(p.faction)) return p.faction;
  return FACTIONS[0]!;
}

/**
 * Старт боя (голоднее, чтобы была кривая):
 * — чужие школы с 0;
 * — своя = 1 + bonus (уровень / эпик / дар воды).
 * Раньше всем давали базу 1 и ещё +1 своей — маны хватало на всё сразу.
 */
export function startingManaPool(
  own: Faction,
  bonus = 0,
  cap = 10,
): ManaPool {
  const pool: ManaPool = {
    water: 0,
    hell: 0,
    death: 0,
    life: 0,
    nature: 0,
  };
  pool[own] = Math.min(cap, 1 + Math.max(0, Math.floor(bonus)));
  return pool;
}

/**
 * Рост маны в начале своего хода:
 * — своя школа +1 только если экипировано умение «Мана школы каждый ход»;
 * — чужие школы +1 через ход (чётные циклы);
 * — equalManaGrowth (искатель на тропах): все школы только через ход, без «своей».
 * — zoneSchool: чужакам на земле школы эта мана не капает.
 */
export function growMana(
  p: PlayerState,
  turn: number,
  cap = 10,
  zoneSchool?: Faction | null,
): void {
  const muted = (p.oracleSkillsMutedTurns ?? 0) > 0;
  const foreignTick = turn > 0 && turn % 2 === 0;
  const denyZone =
    zoneSchool && p.faction !== zoneSchool ? zoneSchool : null;
  if (p.equalManaGrowth) {
    // Наручники глушат и этот «равный» прирост — умения оракула молчат.
    if (muted) return;
    if (!foreignTick) return;
    for (const f of FACTIONS) {
      if (denyZone && f === denyZone) continue;
      const cur = Number(p.mana[f]) || 0;
      p.mana[f] = Math.min(cap, cur + 1);
    }
    return;
  }
  const load = p.oracleSkillLoadout ?? [];
  const hasSchoolMana =
    !muted &&
    (load.length === 0 ||
      load.includes(`${p.faction}_school_mana`) ||
      load.includes("school_mana"));
  for (const f of FACTIONS) {
    if (denyZone && f === denyZone) continue;
    if (f === p.faction) {
      // Пассив «мана школы» — тоже умение; под наручниками не растёт.
      if (!hasSchoolMana) continue;
    } else if (!foreignTick || muted) {
      // Под наручниками чужие школы тоже не качаем — полный сайленс.
      continue;
    }
    const cur = Number(p.mana[f]) || 0;
    p.mana[f] = Math.min(cap, cur + 1);
  }
}

export function addMana(
  pool: ManaPool,
  faction: Faction,
  amount: number,
  cap = 10,
): void {
  const have = Number(pool[faction]);
  const add = Number(amount);
  const cur = Number.isFinite(have) ? have : 0;
  const n = Number.isFinite(add) ? add : 0;
  pool[faction] = Math.min(cap, cur + n);
}
