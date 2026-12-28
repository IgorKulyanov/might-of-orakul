/**
 * Прокачка карт.
 * Существа всех школ + заклинания: осколки, L1–L3.
 * В оракул — только после набора осколков на ур.1; L2/L3 — дальше за осколки
 * (бой или ценник в магазине).
 */
import {
  shardNeedForCard,
  shardsPerShopBuyAlways,
  TIER_SHARD_NEED,
} from "./cardEconomy";
import { CARD_TIER_RANK, getCard } from "./cards";
import {
  currentShopUnlockGate,
  isCardAvailableInShop,
  minPlayerLevelForShopCard,
} from "./progression";
import type {
  AttackPattern,
  CreatureAbility,
  ManaCost,
  OwnedState,
  School,
  SpellEffect,
} from "./types";
import { upgradePlanLine } from "./cardUpgradePlan";

export type CardUpgradeLevel = 1 | 2 | 3;

/** База по тиру (фактический кач — через shardNeedForCard по силе карты). */
export const SHARD_COST_BY_TIER = TIER_SHARD_NEED;

/** Одна покупка ценника = 1 осколок (для любой карты). */
export const SHARDS_PER_SHOP_BUY: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 1,
  2: 1,
  3: 1,
  4: 1,
  5: 1,
};

/** Ориентир тир-1 (фактическое — shardNeedForCard). */
export const SHARD_COST_COMMON = {
  unlock: SHARD_COST_BY_TIER[1].unlock,
  to2: SHARD_COST_BY_TIER[1].to2,
  to3: SHARD_COST_BY_TIER[1].to3,
} as const;

export function shardTierForCard(cardId: string): 1 | 2 | 3 | 4 | 5 {
  try {
    const c = getCard(cardId);
    const ul = Number(c.unitLevel);
    if (ul >= 1 && ul <= 5) return ul as 1 | 2 | 3 | 4 | 5;
    switch (c.rarity) {
      case "legendary":
        return 5;
      case "epic":
        return 4;
      case "rare":
        return 3;
      default:
        return 1;
    }
  } catch {
    return 1;
  }
}

export type CardUpgradeDef = {
  /** Бонус ATK/HP к базе из каталога (JSON ≈ ур.2 для жизни; скелет JSON = ур.1). */
  bonusAtk: [number, number, number];
  bonusHp: [number, number, number];
  /** Стая скелетов с этого уровня. */
  packFrom?: CardUpgradeLevel;
  /** −50% урона от стрел. */
  arrowWardFrom?: CardUpgradeLevel;
  /** Мин. уровень для ability / abilities. */
  abilityFrom?: Partial<Record<CreatureAbility, CardUpgradeLevel>>;
  /** Паттерн удара по уровню (иначе из КАРТЫ.json). */
  patternByLevel?: Partial<Record<CardUpgradeLevel, AttackPattern>>;
  /**
   * Стартовый уровень без записи в сейве.
   * Жизнь/скелет = 2, чтобы не ломать текущие колоды.
   */
  defaultLevel?: CardUpgradeLevel;
  /**
   * Заклинания: абсолютные числа по уровням.
   * Ключ = `поле` (amount/turns/attack/health) или `тип.поле` (poison.amount).
   */
  spellNums?: Record<string, [number, number, number]>;
  /** Доп. эффекты, которые появляются с указанного уровня. */
  spellExtraFrom?: Partial<Record<CardUpgradeLevel, SpellEffect[]>>;
};

const SPELL_STAT_ZERO: Pick<CardUpgradeDef, "bonusAtk" | "bonusHp" | "defaultLevel"> = {
  bonusAtk: [0, 0, 0],
  bonusHp: [0, 0, 0],
  defaultLevel: 1,
};

export const LIFE_UPGRADE_IDS = [
  "spearman",
  "crossbowman",
  "tank",
  "berserk",
  "mage",
  "valkyrie",
  "angel",
  "paladin",
  "courier",
  "banner_bearer",
  "colossus",
  "mech_guardian",
  "flamethrower",
] as const;

export const DEATH_UPGRADE_IDS = [
  "skeleton",
  "vampire",
  "gravedigger",
  "funeral_priest",
  "zombie",
  "hell_rider",
  "banshee",
  "bone_rex",
  "necro_mage",
  "lich",
] as const;

export const WATER_UPGRADE_IDS = [
  "water_golem",
  "water_spirit",
  "water_elemental",
  "triton",
  "aquilite",
  "clawfiend",
  "kraken",
  "mermaid",
  "kelpie",
  "manta",
  "angler",
  "hippocampus",
  "leviathan",
] as const;

export const HELL_UPGRADE_IDS = [
  "fire_lizard",
  "fire_gopnik",
  "fire_golem",
  "fire_dragon",
  "cerberus",
  "imp",
  "inferno",
  "motardo",
  "succubus",
  "balthazar",
  "ifrit",
] as const;

export const NATURE_UPGRADE_IDS = [
  "werewolf",
  "elf",
  "spider",
  "hornet_warrior",
  "leprechaun",
  "ent",
  "basilisk",
  "hornet_queen",
  "arch_orc",
  "leshy",
  "veles",
  "unicorn",
] as const;

export const NEUTRAL_UPGRADE_IDS = [
  "orc",
  "troll",
  "goblin",
  "black_dragon",
  "mercenary",
  "recruit",
  "scorpicora",
  "wanderer",
  "rogue",
  "arbiter",
  "archer",
] as const;

/** Все заклинания каталога — те же осколки / L1–L3. */
export const SPELL_UPGRADE_IDS = [
  "poison",
  "strike",
  "undead_strike",
  "undead_bonus",
  "swamp",
  "hero_mana",
  "hell_cuffs",
  "fire_aura",
  "slow_foe",
  "mind_grab",
  "life_root",
  "ice_trap",
  "wave",
  "arrow_cloud",
  "shield",
  "calm",
  "hurricane",
  "extra_card",
  "to_attack",
  "banish",
  "antidote",
  "mass_antidote",
  "return_hand",
  "reveal_hand",
  "freeze",
  "discard_hand",
  "guardian_bond",
  "break_spell",
  "break_all_spells",
  "traitor",
  "fear",
  "marionette",
  "nothingness",
  "mana_stones",
  "mass_poison",
  "betrayer",
  "last_stand",
  "bunker",
  "clear_sky",
  "dust_eyes",
  "sniper",
  "change_hand",
  "awakening",
  "mass_reveille",
  "first_aid",
] as const;

export const CARD_UPGRADE_DEFS: Record<string, CardUpgradeDef> = {
  skeleton: {
    bonusAtk: [0, 1, 2],
    bonusHp: [0, 2, 4],
    packFrom: 2,
    arrowWardFrom: 3,
    defaultLevel: 1,
  },
  vampire: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { vampire_grow: 1 },
    defaultLevel: 1,
  },
  gravedigger: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { gravedigger_flex: 2 },
    defaultLevel: 1,
  },
  funeral_priest: {
    // JSON ≈ ур.2 (4/13); L1 3/11, L3 5/15
    bonusAtk: [-1, 0, 1],
    bonusHp: [-2, 0, 2],
    abilityFrom: { funeral_priest: 2 },
    defaultLevel: 1,
  },
  zombie: {
    bonusAtk: [0, 0, 0],
    bonusHp: [-4, 0, 4],
    defaultLevel: 1,
  },
  hell_rider: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [2, 0, 0],
    abilityFrom: { rush: 3 },
    defaultLevel: 1,
  },
  banshee: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 1, 1],
    abilityFrom: { banshee_flex: 2 },
    defaultLevel: 1,
  },
  bone_rex: {
    bonusAtk: [0, 0, 0],
    bonusHp: [-4, 0, 0],
    abilityFrom: { immune_death: 2, immune_spells: 3 },
    defaultLevel: 1,
  },
  necro_mage: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { necro_flex: 2 },
    defaultLevel: 1,
  },
  lich: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { lich_drain: 2 },
    defaultLevel: 1,
  },
  water_golem: {
    bonusAtk: [-1, 0, 0],
    bonusHp: [-4, 0, 2],
    defaultLevel: 1,
  },
  water_spirit: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-2, 0, 0],
    defaultLevel: 1,
  },
  water_elemental: {
    // JSON = L3 (8/22)
    bonusAtk: [-3, -1, 0],
    bonusHp: [-2, 0, 0],
    defaultLevel: 1,
  },
  triton: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { triton_flex: 2 },
    defaultLevel: 1,
  },
  aquilite: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { rush: 1, aquilite_swap: 2 },
    defaultLevel: 1,
  },
  clawfiend: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { water_tide: 2 },
    defaultLevel: 1,
  },
  kraken: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-8, 0, 0],
    defaultLevel: 1,
  },
  mermaid: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { mermaid_flex: 2 },
    defaultLevel: 1,
  },
  kelpie: {
    // JSON = 4/8 на всех уровнях; растёт только умениями.
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { kill_refresh: 2, water_ally_rush: 3 },
    defaultLevel: 1,
  },
  manta: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { manta_cover: 1 },
    defaultLevel: 1,
  },
  angler: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { angler_lure: 2 },
    defaultLevel: 1,
  },
  hippocampus: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { hippo_burn: 2, hippo_heal: 3 },
    defaultLevel: 1,
  },
  leviathan: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { leviathan_flood: 1 },
    defaultLevel: 1,
  },
  spearman: {
    // JSON = L2 (lane3). L1 только напротив.
    bonusAtk: [0, 0, 1],
    bonusHp: [0, 0, 0],
    patternByLevel: { 1: "melee", 2: "melee_lane3", 3: "melee_lane3" },
    defaultLevel: 1,
  },
  crossbowman: {
    // +1 ATK — жизнь давит мягко (5 ATK ломало природу)
    bonusAtk: [1, 1, 1],
    bonusHp: [0, 0, 0],
    abilityFrom: { riposte: 2 },
    defaultLevel: 1,
  },
  tank: {
    // +1 ATK на всех уровнях — жизнь не только стена на старте
    bonusAtk: [1, 1, 1],
    bonusHp: [-4, 0, 4],
    defaultLevel: 1,
  },
  berserk: {
    // L1 тоньше (−3/ход), L2 толще (−2/ход)
    bonusAtk: [0, 0, 0],
    bonusHp: [-4, 0, 0],
    abilityFrom: { berserk_decay: 1 },
    defaultLevel: 1,
  },
  mage: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { mage_flex: 2 },
    defaultLevel: 1,
  },
  valkyrie: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { valkyrie_flex: 2 },
    defaultLevel: 1,
  },
  angel: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { angel_heal: 2 },
    defaultLevel: 1,
  },
  paladin: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { paladin_flex: 2 },
    defaultLevel: 1,
  },
  courier: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { rush: 1, courier_order: 2 },
    defaultLevel: 1,
  },
  banner_bearer: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { banner_aura: 1 },
    defaultLevel: 1,
  },
  colossus: {
    // Иммун убран с плана; L2 мана, L3 щит армии
    bonusAtk: [0, 0, 0],
    bonusHp: [-8, 0, 0],
    defaultLevel: 1,
  },
  mech_guardian: {
    bonusAtk: [0, 0, 0],
    bonusHp: [-6, 0, 0],
    abilityFrom: { immune_spells: 2 },
    defaultLevel: 1,
  },
  flamethrower: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { flame_burn: 3 },
    patternByLevel: { 1: "melee", 2: "cleave3", 3: "cleave3" },
    defaultLevel: 1,
  },
  fire_lizard: {
    // JSON = L1 (3/15). Раньше L1 был 3/10 — первый бой ада не тянул.
    bonusAtk: [0, 2, 3],
    bonusHp: [0, 3, 3],
    abilityFrom: { rush: 3 },
    defaultLevel: 1,
  },
  fire_gopnik: {
    // JSON = 8/8 как L2-база. L1 режем до 6/8 — иначе ад ломает стартовые колоды.
    bonusAtk: [-2, 2, 3],
    bonusHp: [0, 2, 3],
    abilityFrom: { flame_burn: 3 },
    defaultLevel: 1,
  },
  fire_golem: {
    // JSON = L3 (7/24)
    bonusAtk: [-2, 0, 0],
    bonusHp: [-8, -2, 0],
    defaultLevel: 1,
  },
  fire_dragon: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-4, 0, 0],
    abilityFrom: { flame_burn: 3 },
    patternByLevel: { 1: "melee", 2: "cleave3", 3: "cleave3" },
    defaultLevel: 1,
  },
  cerberus: {
    bonusAtk: [-1, 0, 1],
    bonusHp: [-6, 0, 0],
    patternByLevel: { 1: "melee", 2: "lane_cleave3", 3: "lane_cleave3" },
    defaultLevel: 1,
  },
  imp: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { imp_burn: 2 },
    defaultLevel: 1,
  },
  inferno: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { immune_hell_death: 2, inferno_flex: 3 },
    defaultLevel: 1,
  },
  motardo: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 2, 4],
    abilityFrom: { rush: 2 },
    defaultLevel: 1,
  },
  succubus: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { succubus_flex: 2 },
    defaultLevel: 1,
  },
  balthazar: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    defaultLevel: 1,
  },
  ifrit: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-4, 0, 0],
    abilityFrom: { imp_burn: 2, school_mana_aura: 2 },
    defaultLevel: 1,
  },
  werewolf: {
    bonusAtk: [-3, 0, 0],
    bonusHp: [4, 0, 0],
    defaultLevel: 1,
  },
  elf: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-2, 0, 0],
    abilityFrom: { riposte: 3 },
    defaultLevel: 1,
  },
  spider: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 2, 5],
    abilityFrom: { spider_poison: 2 },
    defaultLevel: 1,
  },
  hornet_warrior: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { hornet_pack: 2 },
    defaultLevel: 1,
  },
  leprechaun: {
    bonusAtk: [0, 0, 0],
    bonusHp: [-2, 0, 0],
    abilityFrom: { leprechaun_aura: 1 },
    defaultLevel: 1,
  },
  ent: {
    // JSON = L1 (2/10); L2=4/10, L3=5/10; HP = 10 + природа на столе
    bonusAtk: [0, 2, 3],
    bonusHp: [0, 0, 0],
    defaultLevel: 1,
  },
  basilisk: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { basilisk_gaze: 2 },
    defaultLevel: 1,
  },
  hornet_queen: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: {
      hornet_queen_flex: 2,
      hornet_pack: 1,
      spider_poison: 1,
      school_mana_aura: 3,
    },
    defaultLevel: 1,
  },
  arch_orc: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-2, 0, 0],
    defaultLevel: 1,
  },
  leshy: {
    bonusAtk: [0, 0, 0],
    bonusHp: [-6, -1, 4],
    abilityFrom: { leshy_flex: 2 },
    defaultLevel: 1,
  },
  veles: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    defaultLevel: 1,
  },
  unicorn: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: {
      unicorn_flex: 3,
      immune_spells: 2,
      school_mana_aura: 2,
    },
    defaultLevel: 1,
  },
  orc: {
    // JSON = L3 (8/14)
    bonusAtk: [-3, -1, 0],
    bonusHp: [-2, 0, 0],
    defaultLevel: 1,
  },
  troll: {
    bonusAtk: [0, 0, 0],
    bonusHp: [-8, 0, 4],
    defaultLevel: 1,
  },
  goblin: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { rush: 2 },
    defaultLevel: 1,
  },
  black_dragon: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-4, 0, 0],
    patternByLevel: { 1: "melee", 2: "cleave3", 3: "cleave3" },
    defaultLevel: 1,
  },
  mercenary: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-2, 0, 0],
    abilityFrom: { riposte: 3 },
    defaultLevel: 1,
  },
  recruit: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-2, 0, 0],
    defaultLevel: 1,
  },
  scorpicora: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { scorpion_poison: 2 },
    defaultLevel: 1,
  },
  wanderer: {
    bonusAtk: [-2, 0, 0],
    bonusHp: [-2, 0, 4],
    abilityFrom: { aquilite_swap: 2 },
    defaultLevel: 1,
  },
  rogue: {
    bonusAtk: [0, 0, 1],
    bonusHp: [0, 3, 6],
    abilityFrom: { mana_steal: 2 },
    defaultLevel: 1,
  },
  arbiter: {
    bonusAtk: [0, 0, 0],
    bonusHp: [0, 0, 0],
    abilityFrom: { arbiter_flex: 2 },
    defaultLevel: 1,
  },
  archer: {
    // JSON = L2 (4/10); L1 3/8, L3 5/15
    bonusAtk: [-1, 0, 1],
    bonusHp: [-2, 0, 5],
    abilityFrom: { riposte: 3 },
    defaultLevel: 1,
  },

  // —— Заклинания (JSON = ур.2) ——
  poison: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [1, 2, 3] },
  },
  strike: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [4, 6, 9] },
  },
  undead_strike: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [7, 10, 14] },
  },
  undead_bonus: {
    ...SPELL_STAT_ZERO,
    spellNums: { attack: [2, 3, 4], health: [2, 3, 4] },
  },
  swamp: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [4, 6, 9] },
  },
  hero_mana: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [1, 1, 1] },
  },
  hell_cuffs: {
    ...SPELL_STAT_ZERO,
  },
  fire_aura: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [4, 6, 9] },
  },
  slow_foe: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [3, 3, 3], turns: [1, 2, 3] },
  },
  mind_grab: {
    ...SPELL_STAT_ZERO,
    spellNums: {
      "damage_hero.amount": [5, 8, 11],
      "draw.amount": [1, 1, 2],
    },
  },
  life_root: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [8, 12, 18] },
  },
  first_aid: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [5, 10, 15] },
  },
  ice_trap: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [7, 10, 14] },
  },
  wave: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [4, 6, 9] },
  },
  arrow_cloud: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [4, 6, 9] },
  },
  shield: {
    ...SPELL_STAT_ZERO,
    spellNums: { turns: [2, 3, 4] },
  },
  calm: {
    ...SPELL_STAT_ZERO,
  },
  hurricane: {
    ...SPELL_STAT_ZERO,
  },
  extra_card: {
    ...SPELL_STAT_ZERO,
    // Эффект один; апгрейд даёт число применений за бой (см. resourceSpellMaxUses).
    spellNums: { turns: [2, 2, 2] },
  },
  to_attack: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [2, 3, 4] },
  },
  banish: {
    ...SPELL_STAT_ZERO,
  },
  antidote: {
    ...SPELL_STAT_ZERO,
  },
  mass_antidote: {
    ...SPELL_STAT_ZERO,
  },
  return_hand: {
    ...SPELL_STAT_ZERO,
  },
  reveal_hand: {
    ...SPELL_STAT_ZERO,
    spellNums: { turns: [1, 2, 3] },
  },
  freeze: {
    ...SPELL_STAT_ZERO,
  },
  discard_hand: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [1, 2, 3] },
  },
  guardian_bond: {
    ...SPELL_STAT_ZERO,
  },
  break_spell: {
    ...SPELL_STAT_ZERO,
  },
  break_all_spells: {
    ...SPELL_STAT_ZERO,
    spellExtraFrom: { 3: [{ type: "heal_hero", amount: 5 }] },
  },
  traitor: {
    ...SPELL_STAT_ZERO,
  },
  fear: {
    ...SPELL_STAT_ZERO,
    spellNums: { turns: [1, 2, 3] },
  },
  marionette: {
    ...SPELL_STAT_ZERO,
  },
  nothingness: {
    ...SPELL_STAT_ZERO,
  },
  mana_stones: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [1, 1, 2] },
  },
  mass_poison: {
    ...SPELL_STAT_ZERO,
    spellNums: { amount: [1, 2, 3] },
  },
  betrayer: {
    ...SPELL_STAT_ZERO,
  },
  last_stand: {
    ...SPELL_STAT_ZERO,
  },
  bunker: {
    ...SPELL_STAT_ZERO,
    spellNums: { turns: [2, 3, 4] },
  },
  clear_sky: {
    ...SPELL_STAT_ZERO,
    spellNums: { turns: [1, 2, 3] },
  },
  dust_eyes: {
    ...SPELL_STAT_ZERO,
    spellNums: { turns: [1, 2, 3] },
  },
  sniper: {
    ...SPELL_STAT_ZERO,
    spellNums: { attack: [1, 2, 3], turns: [99, 99, 99] },
  },
  change_hand: {
    ...SPELL_STAT_ZERO,
  },
  awakening: {
    ...SPELL_STAT_ZERO,
  },
  mass_reveille: {
    ...SPELL_STAT_ZERO,
    spellExtraFrom: { 3: [{ type: "heal_hero", amount: 8 }] },
  },
};

export function isUpgradeableCard(cardId: string): boolean {
  return cardId in CARD_UPGRADE_DEFS;
}

function spellNumAt(
  nums: Record<string, [number, number, number]> | undefined,
  effectType: string,
  field: string,
  level: CardUpgradeLevel,
): number | null {
  if (!nums) return null;
  const typed = nums[`${effectType}.${field}`];
  if (typed) return typed[level - 1] ?? null;
  const plain = nums[field];
  if (plain) return plain[level - 1] ?? null;
  return null;
}

/** Карты, у которых апгрейд меняет структуру эффектов, а не только числа. */
function spellEffectsForLevel(
  cardId: string,
  lv: CardUpgradeLevel,
): SpellEffect[] | null {
  switch (cardId) {
    case "antidote":
      if (lv <= 1) return [{ type: "cure_poison" }];
      return lv >= 3
        ? [
            { type: "cure_poison_all" },
            { type: "heal_all_allies", amount: 5 },
          ]
        : [{ type: "cure_poison_all" }];
    case "mass_antidote": {
      const out: SpellEffect[] = [{ type: "cure_poison_all" }];
      if (lv >= 2) out.push({ type: "heal_all_allies", amount: 3 });
      if (lv >= 3) out.push({ type: "heal_hero", amount: 6 });
      return out;
    }
    case "hell_cuffs":
      return [{ type: "mute_oracle_skills", turns: lv }];
    case "calm":
      return [
        {
          type: "skip_combat",
          denyEnemyMana: lv >= 2,
          muteEnemySkillsTurns: lv >= 3 ? 1 : 0,
        },
      ];
    case "break_spell":
      if (lv >= 3) return [{ type: "break_all_enemy_spells" }];
      return [{ type: "break_enemy_spell", amount: lv }];
    case "hurricane": {
      const out: SpellEffect[] = [{ type: "shuffle_enemy_board" }];
      if (lv >= 2) out.push({ type: "damage_all_enemies", amount: 3 });
      if (lv >= 3) out.push({ type: "schedule_enemy_sleep" });
      return out;
    }
    case "return_hand":
      return [
        {
          type: "bounce_enemy_hand",
          amount: lv >= 3 ? 99 : lv,
        },
      ];
    case "last_stand":
      // L1=1 / L2=2 / L3=3 своих хода до смерти.
      return [{ type: "last_stand", dieAfterTurns: lv }];
    case "nothingness":
      return [
        {
          type: "strip_ability",
          turns: lv >= 3 ? null : lv,
        },
      ];
    case "banish":
      return [
        {
          type: "banish_unit",
          mode: lv === 1 ? "grave" : lv === 2 ? "purge" : "hand_ban",
        },
      ];
    case "traitor":
      return [
        {
          type: "traitor",
          ratio: lv === 1 ? 0.5 : lv === 2 ? 0.75 : 1,
        },
      ];
    case "marionette":
      return [
        {
          type: "marionette",
          selfDamage: lv === 1 ? 5 : lv === 2 ? 7 : 10,
        },
      ];
    case "guardian_bond":
      return [
        {
          type: "guardian_bond",
          share: lv === 1 ? 0.5 : 1,
          allowOracle: lv >= 3,
        },
      ];
    case "awakening": {
      const out: SpellEffect[] = [{ type: "wake_ally" }];
      if (lv === 2) out.push({ type: "buff_permanent", attack: 1, health: 1 });
      if (lv >= 3) out.push({ type: "buff_permanent", attack: 3, health: 3 });
      return out;
    }
    case "freeze":
      return [
        {
          type: "freeze_enemy",
          turns: lv,
          sleepBurn: lv >= 3 ? 2 : 0,
        },
      ];
    case "change_hand":
      return [{ type: "refresh_hand", draw: lv + 2 }];
    case "sniper":
      return [{ type: "sniper_buff", attack: lv, turns: 99 }];
    case "clear_sky":
      return [{ type: "mute_ranged", turns: lv }];
    case "reveal_hand":
      return [{ type: "blind_enemy_hand", turns: lv }];
    default:
      return null;
  }
}

/** Базовые spellEffects из JSON → с учётом уровня прокачки. */
export function resolveSpellEffects(
  cardId: string,
  base: SpellEffect[],
  level: CardUpgradeLevel,
): SpellEffect[] {
  const def = CARD_UPGRADE_DEFS[cardId];
  const lv = clampUpgradeLevel(level);
  const shaped = spellEffectsForLevel(cardId, lv);
  if (shaped) return shaped;

  const effects: SpellEffect[] = base.map((eff) => {
    const next = { ...eff } as SpellEffect & Record<string, unknown>;
    for (const field of ["amount", "turns", "attack", "health"] as const) {
      if (typeof next[field] !== "number") continue;
      const scaled = spellNumAt(def?.spellNums, String(next.type), field, lv);
      if (scaled != null) next[field] = scaled;
    }
    return next as SpellEffect;
  });
  if (!def?.spellExtraFrom) return effects;
  for (const need of [1, 2, 3] as const) {
    if (lv < need) continue;
    const extra = def.spellExtraFrom[need];
    if (extra?.length) effects.push(...extra.map((e) => ({ ...e })));
  }
  return effects;
}

export function defaultUpgradeLevel(cardId: string): CardUpgradeLevel {
  return CARD_UPGRADE_DEFS[cardId]?.defaultLevel ?? 1;
}

export function clampUpgradeLevel(n: unknown): CardUpgradeLevel {
  const v = Math.floor(Number(n) || 1);
  if (v >= 3) return 3;
  if (v <= 1) return 1;
  return 2;
}

export function getCardUpgradeLevel(
  owned: OwnedState | null | undefined,
  cardId: string,
): CardUpgradeLevel {
  const raw = owned?.cardUpgrades?.[cardId];
  if (raw == null) return defaultUpgradeLevel(cardId);
  return clampUpgradeLevel(raw);
}

export function getCardShards(
  owned: OwnedState | null | undefined,
  cardId: string,
): number {
  return Math.max(0, Math.floor(owned?.cardShards?.[cardId] ?? 0));
}

export function shardsNeededForNext(
  cardId: string,
  level: CardUpgradeLevel,
): number | null {
  if (!isUpgradeableCard(cardId)) return null;
  if (level >= 3) return null;
  try {
    const cost = shardNeedForCard(
      getCard(cardId),
      CARD_TIER_RANK.get(cardId),
    );
    if (level <= 1) return cost.to2;
    return cost.to3;
  } catch {
    const cost = SHARD_COST_BY_TIER[shardTierForCard(cardId)];
    if (level <= 1) return cost.to2;
    return cost.to3;
  }
}

/** Осколки, чтобы открыть карту в оракуле на ур.1. */
export function shardsNeededForUnlock(cardId: string): number | null {
  if (!isUpgradeableCard(cardId)) return null;
  try {
    return shardNeedForCard(getCard(cardId), CARD_TIER_RANK.get(cardId))
      .unlock;
  } catch {
    return SHARD_COST_BY_TIER[shardTierForCard(cardId)].unlock;
  }
}

/**
 * Если осколков хватает на ур.1 — карта появляется в оракуле, осколки списываются.
 */
export function tryUnlockCardFromShards(
  owned: OwnedState,
  cardId: string,
): { owned: OwnedState; ok: boolean; reason?: string } {
  if (!isUpgradeableCard(cardId)) {
    return { owned, ok: false, reason: "Эту карту нельзя открыть осколками" };
  }
  const copies = Math.floor(Number(owned.collection?.[cardId])) || 0;
  const unlockedList = Array.isArray(owned.unlocked) ? owned.unlocked : [];
  if (copies > 0 || unlockedList.includes(cardId)) {
    return { owned, ok: false, reason: "Уже в оракуле" };
  }
  const need = shardsNeededForUnlock(cardId);
  if (need == null || need <= 0) {
    return { owned, ok: false, reason: "Нет порога открытия" };
  }
  const have = getCardShards(owned, cardId);
  if (have < need) {
    return {
      owned,
      ok: false,
      reason: `Нужно ${need} осколков (есть ${have})`,
    };
  }
  const shards = { ...(owned.cardShards ?? {}) };
  // Открытие сбрасывает счётчик: кач ур.2 копим с нуля (без «повисших» остатков).
  shards[cardId] = 0;
  const collection = { ...(owned.collection ?? {}), [cardId]: 1 };
  const unlocked = unlockedList.includes(cardId)
    ? unlockedList
    : [...unlockedList, cardId];
  const purchased = [...new Set([...(owned.purchased ?? []), cardId])];
  const cardUpgrades = { ...(owned.cardUpgrades ?? {}) };
  if (cardUpgrades[cardId] == null) cardUpgrades[cardId] = 1;
  return {
    owned: {
      ...owned,
      cardShards: shards,
      collection,
      unlocked,
      purchased,
      cardUpgrades,
    },
    ok: true,
  };
}

/** Осколки за одну оплату ценника: всегда 1. */
export function shardsPerShopBuy(_cardId: string): number {
  return shardsPerShopBuyAlways();
}

export function skeletonHasPack(level: CardUpgradeLevel): boolean {
  const def = CARD_UPGRADE_DEFS.skeleton;
  if (!def?.packFrom) return false;
  return level >= def.packFrom;
}

export function skeletonHasArrowWard(level: CardUpgradeLevel): boolean {
  const def = CARD_UPGRADE_DEFS.skeleton;
  if (!def?.arrowWardFrom) return false;
  return level >= def.arrowWardFrom;
}

/** Умение доступно с этого уровня? */
export function abilityUnlockedAt(
  cardId: string,
  ability: CreatureAbility,
  level: CardUpgradeLevel,
): boolean {
  const from = CARD_UPGRADE_DEFS[cardId]?.abilityFrom?.[ability];
  if (from == null) return true;
  return level >= from;
}

/** Паттерн удара с учётом уровня. */
export function upgradeAttackPattern(
  cardId: string,
  level: CardUpgradeLevel,
  fallback: AttackPattern,
): AttackPattern {
  return CARD_UPGRADE_DEFS[cardId]?.patternByLevel?.[level] ?? fallback;
}

/** Копейщик ур.3: удар проходит сквозь щит целиком. */
export function spearmanIgnoresShield(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Доля прокола щита (0…1). Копейщик L3 = 1. */
export function spearmanShieldPierce(level: CardUpgradeLevel): number {
  return spearmanIgnoresShield(level) ? 1 : 0;
}

/** Берсерк: урон тика самоурона. */
export function berserkDecayAmount(level: CardUpgradeLevel): number {
  return level <= 1 ? 3 : 2;
}

/** Берсерк ур.3: ярость при низком HP. */
export function berserkRageBonus(
  cardId: string,
  level: CardUpgradeLevel,
  health: number,
  maxHp: number,
): number {
  if (cardId !== "berserk") return 0;
  if (level < 3) return 0;
  if (maxHp <= 0) return 0;
  return health * 2 <= maxHp ? 3 : 0;
}

/** Маг: сила лечения по уровню (на всех уровнях лечения — 5). */
export function mageHealAmount(level: CardUpgradeLevel): number {
  return level >= 2 ? 5 : 0;
}

/** Ангел: сила бафа (+1/+1 с ур.2). */
export function angelBuffAmount(level: CardUpgradeLevel): {
  atk: number;
  hp: number;
} {
  return level >= 2 ? { atk: 1, hp: 1 } : { atk: 0, hp: 0 };
}

/** Паладин: длительность щита одному / армии. */
export function paladinShieldTurns(level: CardUpgradeLevel): number {
  return level >= 3 ? 1 : 2;
}

export function paladinShieldsArmy(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Танк ур.3: щит себе при призыве. */
export function tankSelfShieldOnPlay(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Колосс: +мана жизни / щит армии. */
/** Гонец ур.2+: призыв даёт приказ одному союзнику. */
export function courierOrderOnPlay(level: CardUpgradeLevel): boolean {
  return level >= 2;
}

/** Гонец ур.3: +1 карта при призыве. */
export function courierDrawOnPlay(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Знаменосец: +ATK всей армии. */
export function bannerArmyAttack(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 1;
}

/** Знаменосец ур.2+: хил армии в конце своего хода. */
export function bannerEndHeal(level: CardUpgradeLevel): number {
  return level >= 2 ? 1 : 0;
}

export function colossusManaOnPlay(level: CardUpgradeLevel): boolean {
  return level >= 2;
}

export function colossusArmyShieldOnPlay(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Механический страж ур.3: возврат маны при смерти. */
export function mechRefundManaOnDeath(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Валькирия ур.3: перемещение не тратит удар. */
export function valkyrieFreeMove(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Арбалетчик ур.3: 30% ответки по герою. */
export function crossbowRiposteHeroChance(level: CardUpgradeLevel): number {
  return level >= 3 ? 0.3 : 0;
}

/** Вампир: хил за укус. */
export function vampireHealAmount(level: CardUpgradeLevel): number {
  if (level <= 1) return 3;
  if (level === 2) return 5;
  return 7;
}

export function vampireCanOverheal(level: CardUpgradeLevel): boolean {
  return level >= 2;
}

export function vampireGainsAtkOnBite(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Могильщик: лимит подъёмов за бой (null = без лимита). */
export function gravediggerReviveLimit(
  level: CardUpgradeLevel,
): number | null {
  if (level <= 1) return 0;
  if (level === 2) return 1;
  return null;
}

export function gravediggerReviveBuff(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Жрец тризны: потолок бонуса атаки от кладбища (0 = умение закрыто). */
export function funeralPriestGraveAtkCap(level: CardUpgradeLevel): number {
  if (level <= 1) return 0;
  if (level === 2) return 4;
  return 5;
}

/** Жрец тризны ур.3: подпитка от неизрасходованной маны смерти. */
export function funeralPriestManaHeal(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Зомби ур.3: труп / яд убийце. */
export function zombieDeathTrick(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Адский гонщик. */
export function hellRiderKillMana(level: CardUpgradeLevel): "death" | "school" {
  return level <= 1 ? "death" : "school";
}

export function hellRiderRangedWardChance(level: CardUpgradeLevel): number {
  return level >= 2 ? 0.5 : 0;
}

/** Банши: длительность оглушения. */
export function bansheeStunTurns(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 1;
}

/** Костяной рекс ур.3: −50% от дальних. */
export function boneRexRangedWard(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Некромант ур.3: два скелета. */
export function necroSummonCount(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 1;
}

/** Лич: drain / урон герою. */
export function lichDrainAmount(level: CardUpgradeLevel): number {
  if (level <= 1) return 0;
  if (level === 2) return 5;
  return 8;
}

export function lichHeroPoke(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 0;
}

/** Водяной голем ур.3: хил себе при ударе. */
export function waterGolemLifesteal(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 0;
}

/** Дух воды ур.3: добор за убийство. */
export function waterSpiritDrawOnKill(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Элементаль ур.3: splash соседу. */
export function waterElementalSplash(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Тритон ур.3: аура акулитам. */
export function tritonAquiliteAura(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Сила ауры тритона на акулитов (+ATK/+HP). */
export function tritonAquiliteAuraAmount(level: CardUpgradeLevel): number {
  return tritonAquiliteAura(level) ? 2 : 0;
}

/** Акулит ур.3: бесплатный свап. */
export function aquiliteFreeMove(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/**
 * Водяной (clawfiend): L2 — прилив только если ещё не бил;
 * L3 — прилив всегда.
 */
export function clawfiendTideAlways(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Кракен ур.3: +HP за каждое водное на поле. */
export function krakenWaterHpBonus(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Русалка: длительность сна. */
export function mermaidSleepTurns(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 1;
}

/** Мант: доля урона, которую гасит соседям слева/справа (0.25 / 0.5 / 0.5). */
export function mantaCoverReduction(level: CardUpgradeLevel): number {
  if (level <= 1) return 0.25;
  return 0.5;
}

/** Мант ур.3: лечит соседей в конце своего хода. */
export function mantaNeighborHeal(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 0;
}

/** Удильщик ур.3: приманенный враг после удара навсегда −1 к удару. */
export function anglerLureCurses(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Гиппокамп ур.2+: горение при ударе по существу (мягче огнемёта: 3 урона × 2 хода). */
export function hippoBurnAmount(level: CardUpgradeLevel): number {
  return level >= 2 ? 3 : 0;
}

export const HIPPO_BURN_TURNS = 2;

/** Гиппокамп ур.3: лечение за каждое своё водное существо на столе. */
export function hippoHealPerWater(level: CardUpgradeLevel): number {
  return level >= 3 ? 1 : 0;
}

/** Левиафан: сколько раз за бой можно Затопить. */
export function leviathanFloodMax(level: CardUpgradeLevel): number {
  return level === 2 ? 2 : 1;
}

/** Левиафан: на сколько ATK режет Затопление. */
export const LEVIATHAN_FLOOD_ATK = 2;

/** Левиафан ур.1–2: сколько ходов держится Затопление. */
export const LEVIATHAN_FLOOD_TURNS = 2;

/** Левиафан ур.3: Затопление держится, пока левиафан жив. */
export function leviathanFloodPersistent(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Имп / ифрит: доп. урон герою при атаке. */
export function impHeroBurn(
  cardId: string,
  level: CardUpgradeLevel,
): number {
  if (level <= 1) return 0;
  if (cardId === "ifrit") return 3;
  if (level === 2) return 3;
  return 5;
}

/** Огненный голем ур.3: сосед цели тоже горит. */
export function fireGolemSplashBurn(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Цербер ур.3: множитель урона по центру. */
export function cerberusCenterMul(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 1;
}

/** Мотардо ур.3: доп. урон герою. */
export function motardoHeroBonus(level: CardUpgradeLevel): number {
  return level >= 3 ? 3 : 0;
}

/** Суккуб: длительность сна. */
export function succubusSleepTurns(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 1;
}

/** Бальтазар ур.2+: при выходе −N всем вражеским существам (сохраняется на ур.3). */
export function balthazarEnterBurn(level: CardUpgradeLevel): number {
  return level >= 2 ? 2 : 0;
}

/** Бальтазар ур.3: при смерти −N всем врагам и оракулу (добавляется к входному жару). */
export function balthazarDeathBurn(level: CardUpgradeLevel): number {
  return level >= 3 ? 3 : 0;
}

/** @deprecated свап убран из плана. */
export function balthazarSwapAtkLoss(_level: CardUpgradeLevel): number {
  return 0;
}

/** Ифрит ур.3: ответный огонь рукопашному. */
export function ifritMeleeRetaliate(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Оборотень / архи-орк ур.3: +атака за убийство. */
export function killGrowAtk(cardId: string, level: CardUpgradeLevel): number {
  if (level < 3) return 0;
  if (cardId === "werewolf" || cardId === "arch_orc") return 1;
  return 0;
}

/** Эльф ур.3: вторая стрела за ход. */
export function elfDoubleShot(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Паук ур.3: сила яда / щит призывом. */
export function spiderPoisonAmount(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 1;
}

export function spiderShieldOnPlay(_level: CardUpgradeLevel): boolean {
  return false;
}

/** Шершень-воин ур.3: лёгкий яд на 2 хода. */
export function hornetTempPoison(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Леприкон: хил героя / союзников. */
export function leprechaunHeroHeal(level: CardUpgradeLevel): number {
  if (level <= 1) return 1;
  return 3;
}

export function leprechaunAllyHeal(level: CardUpgradeLevel): number {
  return level >= 3 ? 1 : 0;
}

/** Доп. мана / доп. карта: сколько раз можно сыграть за бой (= уровень). */
export function resourceSpellMaxUses(
  cardId: string,
  level: CardUpgradeLevel,
): number | null {
  if (cardId === "hero_mana" || cardId === "extra_card") {
    return level;
  }
  // Раз за бой: нагадить, изгнание, сброс руки, камни маны, предатель.
  if (
    cardId === "reveal_hand" ||
    cardId === "banish" ||
    cardId === "discard_hand" ||
    cardId === "mana_stones" ||
    cardId === "betrayer"
  ) {
    return 1;
  }
  return null;
}

export function isResourceLimitedSpell(cardId: string): boolean {
  return (
    cardId === "hero_mana" ||
    cardId === "extra_card" ||
    cardId === "reveal_hand" ||
    cardId === "banish" ||
    cardId === "discard_hand" ||
    cardId === "mana_stones" ||
    cardId === "betrayer"
  );
}

/** Энт: больше не суммирует всех / только природу без базы. */
export function entUsesBoardHp(_level: CardUpgradeLevel): boolean {
  return false;
}

/** Энт: на всех уровнях HP = 10 + природа (ветка own+sum). */
export function entUsesNatureBoardHp(_level: CardUpgradeLevel): boolean {
  return false;
}

/** Василиск: длительность окаменения. */
export function basiliskGazeTurns(level: CardUpgradeLevel): number {
  return level >= 3 ? 2 : 1;
}

/** Леший ур.3: можно менять статы врагу. */
export function leshyCanTargetEnemy(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Велес: хил героя призывом / аура природы. */
export function velesHealOnPlay(level: CardUpgradeLevel): number {
  if (level <= 1) return 0;
  if (level === 2) return 2;
  return 4;
}

export function velesNatureAuraHeal(level: CardUpgradeLevel): number {
  return level >= 3 ? 1 : 0;
}

/** Единорог ур.3: после разбития заклинания ещё можно ударить. */
export function unicornKeepAttackAfterBreak(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Единорог ур.1: +1 мана природы при призыве. */
export function unicornManaOnPlay(level: CardUpgradeLevel): boolean {
  return level <= 1;
}

/** Орк ур.3: при убийстве сразу ещё один удар. */
export function orcKillExtraTurn(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** @deprecated используй orcKillExtraTurn */
export function orcKillStun(level: CardUpgradeLevel): boolean {
  return orcKillExtraTurn(level);
}

/** Тролль ур.3: реген. */
export function trollRegen(level: CardUpgradeLevel): number {
  return level >= 3 ? 3 : 0;
}

/** Гоблин ур.3: кража маны при призыве. */
export function goblinStealOnPlay(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Чёрный дракон ур.3: горение всей линии cleave. */
export function blackDragonLineBurn(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Наёмник ур.3: splash соседу атакующего при ответке. */
export function mercenaryRiposteSplash(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Новобранец ур.3: герой +HP при смерти. */
export function recruitDeathHeal(level: CardUpgradeLevel): number {
  return level >= 3 ? 5 : 0;
}

/** Скорпикора ур.3: яд растёт быстрее. */
export function scorpicoraFastPoison(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Странник ур.3: смена слота без траты удара. */
export function wandererFreeMove(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Разбойник: кража маны каждый N-й свой ход. */
export function rogueStealEvery(level: CardUpgradeLevel): number | null {
  if (level <= 1) return null;
  if (level === 2) return 5;
  return 3;
}

/** Арбитр: вердикт раз за бой / щадит легенд / баф себе. */
export function arbiterVerdictOnce(level: CardUpgradeLevel): boolean {
  return level >= 2;
}

export function arbiterSparesAllyLegend(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

export function arbiterSelfBuff(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

/** Лучница ур.3: ответка в половину атаки. */
export function archerHalfRiposte(level: CardUpgradeLevel): boolean {
  return level >= 3;
}

export function upgradeStatBonus(
  cardId: string,
  level: CardUpgradeLevel,
): { atk: number; hp: number } {
  const def = CARD_UPGRADE_DEFS[cardId];
  if (!def) return { atk: 0, hp: 0 };
  const i = level - 1;
  return { atk: def.bonusAtk[i] ?? 0, hp: def.bonusHp[i] ?? 0 };
}

/** ATK/HP как на лице карты для данного уровня прокачки. */
export function creatureFaceStats(
  cardId: string,
  level: CardUpgradeLevel,
): { atk: number; hp: number } {
  const c = getCard(cardId);
  const b = upgradeStatBonus(cardId, level);
  return {
    atk: (c.attack ?? 0) + b.atk,
    hp: (c.health ?? 0) + b.hp,
  };
}

export function cardUpgradeBlurb(
  cardId: string,
  level: CardUpgradeLevel,
): string {
  return upgradePlanLine(cardId, level);
}

export function grantCardShards(
  owned: OwnedState,
  cardId: string,
  amount: number,
): OwnedState {
  if (amount <= 0 || !isUpgradeableCard(cardId)) return owned;
  const shards = { ...(owned.cardShards ?? {}) };
  shards[cardId] = Math.max(0, (shards[cardId] ?? 0) + amount);
  /* В оракул — только по кнопке осколков (tryUnlockCardFromShards). */
  return { ...owned, cardShards: shards };
}

export function tryUpgradeCard(
  owned: OwnedState,
  cardId: string,
): { owned: OwnedState; ok: boolean; reason?: string } {
  if (!isUpgradeableCard(cardId)) {
    return { owned, ok: false, reason: "Эту карту пока нельзя качать" };
  }
  const copies = owned.collection?.[cardId] ?? 0;
  if (copies <= 0 && !owned.unlocked.includes(cardId)) {
    return { owned, ok: false, reason: "Сначала открой карту" };
  }
  const level = getCardUpgradeLevel(owned, cardId);
  const need = shardsNeededForNext(cardId, level);
  if (need == null) {
    return { owned, ok: false, reason: "Уже максимальный уровень" };
  }
  const have = getCardShards(owned, cardId);
  if (have < need) {
    return {
      owned,
      ok: false,
      reason: `Нужно ${need} осколков (есть ${have})`,
    };
  }
  const shards = { ...(owned.cardShards ?? {}) };
  shards[cardId] = have - need;
  const upgrades = { ...(owned.cardUpgrades ?? {}) };
  upgrades[cardId] = clampUpgradeLevel(level + 1);
  return {
    owned: { ...owned, cardShards: shards, cardUpgrades: upgrades },
    ok: true,
  };
}

/** Миграция: старт с ур.1; осколки сохраняем. */
export function migrateCardUpgrades(owned: OwnedState): OwnedState {
  const upgrades = { ...(owned.cardUpgrades ?? {}) };
  let changed = false;

  // Epoch 1: убираем бесплатный «ур.2 по умолчанию» — кач с нуля (0/30).
  if ((owned.upgradeEpoch ?? 0) < 1) {
    for (const cardId of Object.keys(CARD_UPGRADE_DEFS)) {
      const has =
        (owned.collection?.[cardId] ?? 0) > 0 ||
        owned.unlocked.includes(cardId);
      if (!has) continue;
      upgrades[cardId] = 1;
      changed = true;
    }
    return {
      ...owned,
      cardUpgrades: upgrades,
      upgradeEpoch: 1,
    };
  }

  for (const cardId of Object.keys(CARD_UPGRADE_DEFS)) {
    const has =
      (owned.collection?.[cardId] ?? 0) > 0 ||
      owned.unlocked.includes(cardId);
    if (!has) continue;
    if (upgrades[cardId] != null) continue;
    upgrades[cardId] = defaultUpgradeLevel(cardId);
    changed = true;
  }
  return changed ? { ...owned, cardUpgrades: upgrades } : owned;
}

/** Пул дропа: все прокачиваемые карты, уже открытые тиром игрока (магазин). */
export function shardDropPoolForLevel(playerLevel: number): string[] {
  const lv = Math.max(1, Math.floor(Number(playerLevel) || 1));
  return Object.keys(CARD_UPGRADE_DEFS).filter((id) => {
    try {
      return isCardAvailableInShop(getCard(id), lv);
    } catch {
      return false;
    }
  });
}

function shuffleIds(ids: string[]): string[] {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = t;
  }
  return arr;
}

function playerHasCard(owned: OwnedState, cardId: string): boolean {
  if ((Math.floor(Number(owned.collection?.[cardId])) || 0) > 0) return true;
  return Array.isArray(owned.unlocked) && owned.unlocked.includes(cardId);
}

type ShardDropCand = {
  id: string;
  w: number;
  kind: "unlock" | "upgrade";
};

function homeFactionOfOwned(owned: OwnedState): string | null {
  return owned.homeFaction ? String(owned.homeFaction) : null;
}

function shardDropCandidates(owned: OwnedState, pool: string[]): ShardDropCand[] {
  const home = homeFactionOfOwned(owned);
  const playerLv = Math.max(1, Math.floor(Number(owned.level) || 1));
  const gate = currentShopUnlockGate(playerLv);
  const out: ShardDropCand[] = [];
  for (const id of pool) {
    if (!isUpgradeableCard(id)) continue;
    let card;
    try {
      card = getCard(id);
    } catch {
      continue;
    }
    const school = card.school;
    const homeBoost = home && school === home ? 1.35 : 1;
    if (!playerHasCard(owned, id)) {
      const need = shardsNeededForUnlock(id);
      if (need == null || need <= 0) continue;
      const have = getCardShards(owned, id);
      if (have >= need) continue;
      // Неоткрытые тоже падают — иначе вечно одни и те же из книги.
      let w = 2.6 * homeBoost;
      if (have > 0) w += 1.8; // добить начатый прогресс
      const missingRatio = (need - have) / need;
      w += missingRatio * 0.6;
      // Только что открытый тир магазина (напр. III с ур.15) — иначе тонет
      // в куче старых некупленных T1/T2 и осколки «как будто не падают».
      const cardGate = minPlayerLevelForShopCard(card);
      if (cardGate === gate) w *= 3.4;
      else if (cardGate < gate) w *= 0.45;
      out.push({ id, w, kind: "unlock" });
      continue;
    }
    const lv = getCardUpgradeLevel(owned, id);
    const need = shardsNeededForNext(id, lv);
    if (need == null) continue; // макс
    const have = getCardShards(owned, id);
    let w = 2.1 * homeBoost;
    const missing = Math.max(0, need - have);
    w += (missing / need) * 1.7;
    if (have > 0 && have >= need * 0.55) w += 0.9; // почти кач
    // Чуть приглушить кач старых, пока новый тир ещё не открыт осколками.
    const cardGate = minPlayerLevelForShopCard(card);
    if (cardGate < gate) w *= 0.72;
    out.push({ id, w, kind: "upgrade" });
  }
  return out;
}

function pickWeightedId(
  cands: ShardDropCand[],
  rng: () => number,
): ShardDropCand | null {
  if (!cands.length) return null;
  let sum = 0;
  for (const c of cands) sum += Math.max(0.01, c.w);
  let r = rng() * sum;
  for (const c of cands) {
    r -= Math.max(0.01, c.w);
    if (r <= 0) return c;
  }
  return cands[cands.length - 1] ?? null;
}

const SHOP_TIER_GATES = [10, 15, 25, 30] as const;
/** Сколько осколков на карту при апе через рубеж магазина. */
const SHARDS_ON_NEW_SHOP_TIER = 4;
/** Сколько карт своей школы подсветить при апе рубежа. */
const CARDS_ON_NEW_SHOP_TIER = 3;

/**
 * Разовый догон: уже на рубеже магазина, но по новым картам 0 осколков
 * (старый дроп всё лил в прокачку старых). Не повторяется.
 */
export function catchUpShopTierShardsIfNeeded(owned: OwnedState): {
  owned: OwnedState;
  gains: Array<{ cardId: string; amount: number; name: string }>;
} {
  const lv = Math.max(1, Math.floor(Number(owned.level) || 1));
  const gate = currentShopUnlockGate(lv);
  if (gate <= 1) return { owned, gains: [] };
  const done = Math.max(0, Math.floor(Number(owned.shopTierShardCatchUp) || 0));
  if (done >= gate) return { owned, gains: [] };

  const home = homeFactionOfOwned(owned);
  let anyProgress = false;
  for (const id of Object.keys(CARD_UPGRADE_DEFS)) {
    try {
      const c = getCard(id);
      if (minPlayerLevelForShopCard(c) !== gate) continue;
      if (home && c.school !== home && c.school !== "neutral") continue;
      if (getCardShards(owned, id) > 0) {
        anyProgress = true;
        break;
      }
    } catch {
      /* */
    }
  }
  if (anyProgress) {
    return {
      owned: { ...owned, shopTierShardCatchUp: gate },
      gains: [],
    };
  }
  const boosted = grantShardsForNewShopTier(owned, gate - 1, gate);
  return {
    owned: { ...boosted.owned, shopTierShardCatchUp: gate },
    gains: boosted.gains,
  };
}

/**
 * При апе через 10/15/25/30 — пачка осколков на новые карты рубежа (своя школа).
 * Иначе игрок видит тир в магазине, а дроп ещё месяцами качает старые.
 */
export function grantShardsForNewShopTier(
  owned: OwnedState,
  fromLevel: number,
  toLevel: number,
): {
  owned: OwnedState;
  gains: Array<{ cardId: string; amount: number; name: string }>;
} {
  const from = Math.max(1, Math.floor(fromLevel));
  const to = Math.max(from, Math.floor(toLevel));
  const home = homeFactionOfOwned(owned);
  const gains: Array<{ cardId: string; amount: number; name: string }> = [];
  let next = owned;
  for (const gate of SHOP_TIER_GATES) {
    if (!(from < gate && to >= gate)) continue;
    const pool = Object.keys(CARD_UPGRADE_DEFS)
      .map((id) => {
        try {
          const c = getCard(id);
          if (minPlayerLevelForShopCard(c) !== gate) return null;
          if (home && c.school !== home && c.school !== "neutral") return null;
          if (playerHasCard(next, id)) return null;
          const need = shardsNeededForUnlock(id);
          if (need == null || need <= 0) return null;
          return { id, name: c.name, school: c.school };
        } catch {
          return null;
        }
      })
      .filter(
        (x): x is { id: string; name: string; school: School } => x != null,
      )
      .sort((a, b) => {
        const ah = home && a.school === home ? 0 : 1;
        const bh = home && b.school === home ? 0 : 1;
        let ak = 1;
        let bk = 1;
        try {
          ak = getCard(a.id).kind === "creature" ? 0 : 1;
          bk = getCard(b.id).kind === "creature" ? 0 : 1;
        } catch {
          /* */
        }
        return ah - bh || ak - bk || a.name.localeCompare(b.name, "ru");
      });
    const pick = pool.slice(0, CARDS_ON_NEW_SHOP_TIER);
    for (const p of pick) {
      next = grantCardShards(next, p.id, SHARDS_ON_NEW_SHOP_TIER);
      gains.push({
        cardId: p.id,
        amount: SHARDS_ON_NEW_SHOP_TIER,
        name: p.name,
      });
    }
  }
  return { owned: next, gains };
}

/**
 * Победа: N осколков из пула по уровню.
 * Микс: прокачка своих + прогресс к открытию новых (без «всегда одни и те же»).
 * Без повторов в одном дропе, пока пул позволяет.
 * Бот/тропа/арена: 1–3 · PvP (живые): 2–4. Поражение — не вызывать.
 */
export function rollBattleWinShards(
  owned: OwnedState,
  opts: { min: number; max: number },
): {
  owned: OwnedState;
  gains: Array<{ cardId: string; amount: number; name: string }>;
} {
  const lo = Math.max(1, Math.floor(opts.min));
  const hi = Math.max(lo, Math.floor(opts.max));
  const total = lo + Math.floor(Math.random() * (hi - lo + 1));
  const level = Math.max(1, Math.floor(Number(owned.level) || 1));
  const pool = shardDropPoolForLevel(level);
  if (!pool.length || total <= 0) return { owned, gains: [] };

  let cands = shardDropCandidates(owned, pool);
  if (!cands.length) {
    // Все прокачаны — лёгкий добор по пулу (на будущее / косметика прогресса).
    cands = shuffleIds(pool).map((id) => ({
      id,
      w: 1,
      kind: "upgrade" as const,
    }));
  }

  const rng = () => Math.random();
  const picked: string[] = [];
  const unlocks = cands.filter((c) => c.kind === "unlock");
  const upgrades = cands.filter((c) => c.kind === "upgrade");

  // Квота разнообразия: при 2+ осколках стараемся взять и свою, и новую.
  if (total >= 2 && unlocks.length && upgrades.length) {
    const u = pickWeightedId(unlocks, rng);
    const g = pickWeightedId(upgrades, rng);
    if (u) picked.push(u.id);
    if (g && g.id !== u?.id) picked.push(g.id);
  }

  let guard = 0;
  while (picked.length < total && guard < total * 40) {
    guard++;
    const left = cands.filter((c) => !picked.includes(c.id));
    const bag = left.length ? left : cands;
    const hit = pickWeightedId(bag, rng);
    if (!hit) break;
    if (left.length && picked.includes(hit.id)) continue;
    picked.push(hit.id);
  }
  while (picked.length < total && cands.length) {
    picked.push(cands[Math.floor(rng() * cands.length)]!.id);
  }

  const amounts: Record<string, number> = {};
  for (const id of picked.slice(0, total)) {
    amounts[id] = (amounts[id] ?? 0) + 1;
  }

  let next = owned;
  const gains: Array<{ cardId: string; amount: number; name: string }> = [];
  for (const [cardId, amount] of Object.entries(amounts)) {
    next = grantCardShards(next, cardId, amount);
    let name = cardId;
    try {
      name = getCard(cardId).name;
    } catch {
      /* ignore */
    }
    gains.push({ cardId, amount, name });
  }
  gains.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  return { owned: next, gains };
}

/** @deprecated используй rollBattleWinShards */
export function rollBotWinShards(owned: OwnedState): {
  owned: OwnedState;
  gains: Array<{ cardId: string; amount: number; name: string }>;
} {
  return rollBattleWinShards(owned, { min: 1, max: 3 });
}

/** Сумма маны в стоимости (для лога возврата). */
export function manaCostSum(cost: ManaCost | undefined): number {
  if (!cost) return 0;
  return Object.values(cost).reduce<number>((s, n) => s + (n ?? 0), 0);
}
