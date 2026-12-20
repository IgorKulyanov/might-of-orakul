import type { Faction } from "./types";

/**
 * Старт новичка — 8 карт, по 1 копии.
 * Открытие берёт 4, в колоде остаются карты на добор.
 * Сыгранное и убитое в руку само не возвращается.
 */

export const STARTER_DECK_SIZE = 8;

/** До выбора школы: только 3 нейтрала (без «доп. маны» в руке). */
export const NEUTRAL_STARTER_IDS = [
  "neutral_fighter",
  "neutral_wall",
  "neutral_archer",
] as const;

export const NEUTRAL_CREATURE_IDS = [
  "neutral_fighter",
  "neutral_wall",
  "neutral_archer",
] as const;

/** @deprecated Нейтралы больше не конвертим в золото — остаются в колоде. */
export const NEUTRAL_CONVERT_GOLD = 15;

function build(parts: string[]): string[] {
  if (parts.length !== STARTER_DECK_SIZE) {
    throw new Error(
      `Стартовая колода должна быть ${STARTER_DECK_SIZE}, сейчас ${parts.length}`,
    );
  }
  return parts;
}

/** Старый старт из 4 карт — мигрируем колоду, если игрок его не менял. */
export const LEGACY_STARTER_DECK_BY_FACTION: Record<Faction, string[]> = {
  life: ["crossbowman", "tank", "hero_mana", "life_root"],
  death: ["skeleton", "zombie", "hero_mana", "poison"],
  water: ["aquilite", "water_spirit", "hero_mana", "ice_trap"],
  hell: ["fire_lizard", "fire_gopnik", "hero_mana", "strike"],
  nature: ["spider", "elf", "hero_mana", "slow_foe"],
};

export function isLegacyStarterDeck(
  deck: string[] | undefined,
  faction: Faction,
): boolean {
  const old = LEGACY_STARTER_DECK_BY_FACTION[faction];
  if (!deck || deck.length !== old.length) return false;
  const have = new Set(deck);
  return old.every((id) => have.has(id));
}

export const STARTER_DECK_BY_FACTION: Record<Faction, string[]> = {
  life: build([
    "crossbowman",
    "tank",
    "hero_mana",
    "life_root",
    "spearman",
    "courier",
    "antidote",
    "shield",
  ]),
  death: build([
    "skeleton",
    "zombie",
    "hero_mana",
    "poison",
    "vampire",
    "undead_strike",
    "gravedigger",
    "funeral_priest",
  ]),
  water: build([
    "aquilite",
    "water_spirit",
    "hero_mana",
    "ice_trap",
    "kelpie",
    "water_golem",
    "wave",
    "manta",
  ]),
  hell: build([
    "fire_lizard",
    "fire_gopnik",
    "hero_mana",
    "strike",
    "imp",
    "motardo",
    "hell_cuffs",
    "to_attack",
  ]),
  nature: build([
    "spider",
    "elf",
    "hero_mana",
    "slow_foe",
    "hornet_warrior",
    "arch_orc",
    "break_spell",
    "swamp",
  ]),
};

/** Сколько копий каждой карты выдаём в коллекцию при старте (из колоды). */
export function starterCollectionFromDeck(deck: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of deck) {
    out[id] = (out[id] ?? 0) + 1;
  }
  return out;
}

export function starterDeckForFaction(faction: Faction): string[] {
  return [...STARTER_DECK_BY_FACTION[faction]];
}

export function starterCollectionForFaction(
  faction: Faction,
): Record<string, number> {
  return starterCollectionFromDeck(STARTER_DECK_BY_FACTION[faction]);
}

export function neutralStarterDeck(): string[] {
  return [...NEUTRAL_STARTER_IDS];
}

export function neutralStarterCollection(): Record<string, number> {
  return starterCollectionFromDeck(neutralStarterDeck());
}

/** Id карт, которые когда-либо были бесплатным стартом (миграция). */
export function allStarterCardIds(): string[] {
  const set = new Set<string>();
  for (const deck of Object.values(STARTER_DECK_BY_FACTION)) {
    for (const id of deck) set.add(id);
  }
  // старые раздачи — чтобы миграция кейса не съела купленное зря
  for (const id of [
    "spearman",
    "crossbowman",
    "tank",
    "skeleton",
    "zombie",
    "water_spirit",
    "aquilite",
    "fire_lizard",
    "fire_gopnik",
    "elf",
    "spider",
    "hornet_warrior",
    "hero_mana",
    "life_root",
    "poison",
    "ice_trap",
    "strike",
    "slow_foe",
    "arch_orc",
    "vampire",
    "motardo",
    "extra_card",
    "break_spell",
    "antidote",
    "clear_sky",
    "hell_cuffs",
    "undead_bonus",
    "berserk",
    "mage",
    "angel",
    "gravedigger",
    "werewolf",
    "triton",
    "water_golem",
    "mermaid",
    "imp",
    "cerberus",
    "leprechaun",
    "swamp",
    "shield",
    ...NEUTRAL_STARTER_IDS,
  ]) {
    set.add(id);
  }
  return [...set];
}
