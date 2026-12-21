/**
 * Каталог цен магазина — та же идея, что src/game/cardEconomy.ts:
 * ценник = цена за 1 осколок; в оракул — только после осколков на ур.1.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TIER_BAND = {
  1: {
    gold: [60, 95],
    diamonds: [5, 10],
    unlock: [16, 28],
    to2: [60, 80],
    to3: [140, 200],
  },
  2: {
    gold: [100, 160],
    diamonds: [10, 20],
    unlock: [32, 48],
    to2: [70, 100],
    to3: [170, 250],
  },
  3: {
    gold: [190, 360],
    diamonds: [22, 42],
    unlock: [55, 85],
    to2: [100, 140],
    to3: [230, 320],
  },
  4: {
    gold: [420, 820],
    diamonds: [48, 85],
    unlock: [95, 140],
    to2: [150, 210],
    to3: [330, 460],
  },
  5: {
    gold: [950, 1650],
    diamonds: [95, 145],
    unlock: [150, 210],
    to2: [220, 300],
    to3: [500, 700],
  },
};

const ABILITY_WEIGHT = {
  arbiter_flex: 42,
  paladin_flex: 36,
  vampire_grow: 32,
  banshee_flex: 30,
  hornet_queen_flex: 26,
  gravedigger_flex: 28,
  necro_flex: 28,
  balthazar_flex: 28,
  unicorn_flex: 26,
  valkyrie_flex: 28,
  leshy_flex: 26,
  succubus_flex: 26,
  mage_flex: 24,
  triton_flex: 24,
  mermaid_flex: 24,
  inferno_flex: 24,
  angel_heal: 22,
  aquilite_swap: 20,
  school_mana_aura: 18,
  leprechaun_aura: 18,
  banner_aura: 24,
  courier_order: 16,
  water_tide: 16,
  lich_drain: 18,
  funeral_priest: 22,
  basilisk_gaze: 18,
  skeleton_pack: 14,
  hornet_pack: 12,
  spider_poison: 10,
  scorpion_poison: 12,
  flame_burn: 12,
  imp_burn: 12,
  mana_steal: 16,
  riposte: 14,
  rush: 12,
  berserk_decay: 6,
  immune_spells: 22,
  immune_hell_death: 18,
  immune_death: 12,
  kill_refresh: 16,
  water_ally_rush: 10,
  manta_cover: 26,
  angler_lure: 26,
  hippo_burn: 14,
  hippo_heal: 14,
  leviathan_flood: 40,
};

const SECONDARY_ABILITY_FACTOR = 0.5;

const POWER_SCORE_ADJ = {
  ent: 54,
  veles: 40,
  balthazar: 36,
  hornet_queen: -22,
  unicorn: -14,
  troll: 18,
  black_dragon: 20,
  ifrit: 14,
  bone_rex: 12,
  werewolf: 10,
  tank: 10,
  skeleton: 8,
};

const PATTERN_WEIGHT = {
  aoe_all: 32,
  cleave3: 18,
  lane_cleave3: 18,
  melee_lane3: 10,
  ranged: 9,
  melee: 0,
};

/** Устарело: эпик только за алмазы. */
export const EPIC_HERO_GOLD = 0;
export const EPIC_HERO_DIAMONDS = 5_000;
/** 1 копия: прокачка вместо стака. */
export const MAX_COPIES_DEFAULT = 1;

function shopTier(card) {
  const ul = Number(card.unitLevel);
  if (ul >= 1 && ul <= 5) return /** @type {1|2|3|4|5} */ (ul);
  switch (card.rarity) {
    case "legendary":
      return 5;
    case "epic":
      return 4;
    case "rare":
      return 3;
    default:
      return 1;
  }
}

function maxCopiesFor(_card) {
  return MAX_COPIES_DEFAULT;
}

function manaTotal(card) {
  return Object.values(card.manaCost || {}).reduce(
    (s, n) => s + (Number(n) || 0),
    0,
  );
}

function hashSalt(id) {
  let h = 2166136261;
  for (let i = 0; i < String(id).length; i++) {
    h ^= String(id).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000;
}

function spellEffectScore(e) {
  switch (e?.type) {
    case "damage_all_enemies":
      return 14 + (e.amount || 0) * 3;
    case "damage_hero":
      return 8 + (e.amount || 0) * 2;
    case "damage_enemy":
      return 10 + (e.amount || 0) * 2;
    case "damage_unit":
      return 7 + (e.amount || 0) * 2;
    case "damage_undead":
      return 6 + (e.amount || 0) * 2;
    case "buff_permanent":
      return 12 + (e.attack || 0) * 3 + (e.health || 0) * 2;
    case "poison":
      return 10 + (e.amount || 0) * 3;
    case "heal_hero":
    case "heal_unit":
      return 6 + (e.amount || 0) * 1.5;
    case "draw":
      return 8 + (e.amount || 0) * 4;
    case "gain_mana":
      return 9 + (e.amount || 0) * 4;
    case "shield_ally":
      return 10 + (e.turns || 0) * 2;
    case "skip_combat":
      return 16;
    case "shuffle_board":
      return 12;
    case "extra_draw_turns":
      return 11 + (e.turns || 0) * 3;
    case "mute_ranged":
      return 12 + (e.turns || 0) * 2;
    case "weaken_foe_damage":
      return 13 + (e.turns || 0) * 2;
    case "sniper_buff":
      return 15 + (e.attack || 0) * 2 + (e.turns || 0) * 2;
    case "wake_all_allies":
      return 14;
    case "wake_ally":
      return 8;
    case "slow_enemy":
      return 7 + (e.amount || 0);
    default:
      return 8;
  }
}

function abilityScore(card) {
  const primary = card.ability;
  const listed = [
    ...(primary ? [primary] : []),
    ...(Array.isArray(card.abilities) ? card.abilities : []),
  ];
  const unique = [...new Set(listed)];
  let sum = 0;
  for (const a of unique) {
    const w = ABILITY_WEIGHT[a] || 10;
    if (primary && a === primary) sum += w;
    else if (primary) sum += w * SECONDARY_ABILITY_FACTOR;
    else sum += w;
  }
  return sum;
}

function upgradeProgressBonus(card) {
  const text = String(card.text || "");
  const low = text.toLowerCase();
  let b = 0;
  if (/ур\.?\s*2/i.test(text)) b += 10;
  if (/ур\.?\s*3/i.test(text)) b += 14;
  if (/при (выходе|появлении|призыв)/i.test(low)) b += 8;
  if (/при смерти/i.test(low)) b += 10;
  if (/пока (стоит|жив)/i.test(low)) b += 8;
  if (/hp\s*=|сумм[ауе]\s+текущ/i.test(low)) b += 16;
  if (/кажд(ый|ом)\s+(свой\s+)?ход/i.test(low)) b += 6;
  if (/лечит|восстанавливает|\+?\d+\s*hp/i.test(low)) b += 6;
  return b;
}

function cardPowerScore(card) {
  const mana = Math.max(1, manaTotal(card));
  let score = 0;
  if (card.kind === "creature") {
    const atk = Number(card.attack) || 0;
    const hp = Number(card.health) || 0;
    const combat = atk * 2.5 + hp * 1.15;
    score += combat;
    score += Math.min(28, (combat / mana) * 2.2);
    score += Math.max(0, mana - 1) * 6;
    if (card.attackPattern) score += PATTERN_WEIGHT[card.attackPattern] || 0;
    score += abilityScore(card);
    if (card.onPlayHealHero) score += 4 + Number(card.onPlayHealHero);
  } else {
    const effects = Array.isArray(card.spellEffects) ? card.spellEffects : [];
    for (const e of effects) score += spellEffectScore(e);
    score += Math.min(24, (score / mana) * 2);
    score += Math.max(0, mana - 1) * 5;
    if (!effects.length) score += 8;
  }
  score += upgradeProgressBonus(card);
  const text = String(card.text || "").toLowerCase();
  if (text.includes(" или ")) score += 5;
  if (text.includes("щит")) score += 8;
  if (text.includes("всей арми") || text.includes("всем союз")) score += 12;
  if (text.includes("за убийство")) score += 8;
  if (text.includes("яд") || text.includes("оглуш")) score += 5;
  if (text.includes("стая") || text.includes("рой")) score += 5;
  switch (card.rarity) {
    case "legendary":
      score += 18;
      break;
    case "epic":
      score += 12;
      break;
    case "rare":
      score += 6;
      break;
    default:
      break;
  }
  score += POWER_SCORE_ADJ[card.id] || 0;
  score += (hashSalt(card.id) % 11) * 0.4;
  return Math.max(1, score);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function withinTierRanks(cards) {
  const byTier = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  for (const c of cards) byTier[shopTier(c)].push(c);
  const ranks = new Map();
  for (const tier of [1, 2, 3, 4, 5]) {
    const list = byTier[tier]
      .map((c) => ({ id: c.id, score: cardPowerScore(c) }))
      .sort((a, b) => a.score - b.score || String(a.id).localeCompare(String(b.id)));
    const n = list.length;
    if (!n) continue;
    if (n === 1) {
      ranks.set(list[0].id, 0.55);
      continue;
    }
    for (let i = 0; i < n; i++) {
      ranks.set(list[i].id, 0.06 + (0.88 * i) / (n - 1));
    }
  }
  return ranks;
}

function roundGold(n) {
  const x = Math.max(5, Math.round(n));
  if (x < 60) return x;
  if (x < 120) return Math.round(x / 5) * 5;
  if (x < 400) return Math.round(x / 10) * 10;
  if (x < 1000) return Math.round(x / 25) * 25;
  return Math.round(x / 50) * 50;
}

function roundDia(n) {
  const x = Math.max(1, Math.round(n));
  if (x < 25) return x;
  if (x < 60) return Math.round(x / 2) * 2;
  if (x < 150) return Math.round(x / 5) * 5;
  return Math.round(x / 10) * 10;
}

function roundShards(n) {
  return Math.max(10, Math.round(n / 2) * 2);
}

function shopPriceForCard(card, rank01) {
  if (card.id === "mana_stones") return { gold: 160, diamonds: 18 };
  const tier = shopTier(card);
  const band = TIER_BAND[tier];
  const t =
    rank01 != null && Number.isFinite(rank01)
      ? Math.max(0.02, Math.min(0.98, rank01))
      : 0.5;
  let gold = roundGold(lerp(band.gold[0], band.gold[1], t));
  let diamonds = roundDia(lerp(band.diamonds[0], band.diamonds[1], t));
  gold = Math.max(band.gold[0], Math.min(band.gold[1], gold));
  diamonds = Math.max(band.diamonds[0], Math.min(band.diamonds[1], diamonds));
  return { gold, diamonds };
}

function shardNeedForCard(card, rank01) {
  const tier = shopTier(card);
  const band = TIER_BAND[tier];
  const t =
    rank01 != null && Number.isFinite(rank01)
      ? Math.max(0.02, Math.min(0.98, rank01))
      : 0.5;
  return {
    unlock: roundShards(lerp(band.unlock[0], band.unlock[1], t)),
    to2: roundShards(lerp(band.to2[0], band.to2[1], t)),
    to3: roundShards(lerp(band.to3[0], band.to3[1], t)),
  };
}

/** Лок магазина по тиру цены (существа и магия). */
function minLevelForCard(card) {
  const tier = shopTier(card);
  if (tier === 5) return 30;
  if (tier === 4) return 25;
  if (tier === 3) return 15;
  if (tier === 2) return 10;
  return 1;
}

function loadCardsJson() {
  const candidates = [
    path.join(__dirname, "..", "КАРТЫ.json"),
    path.join(__dirname, "КАРТЫ.json"),
    path.resolve(process.cwd(), "КАРТЫ.json"),
    path.resolve(process.cwd(), "..", "КАРТЫ.json"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return JSON.parse(fs.readFileSync(p, "utf8"));
      }
    } catch {
      /* try next */
    }
  }
  console.warn("[orakul] shopCatalog: КАРТЫ.json не найден — цены недоступны");
  return { cards: [] };
}

const raw = loadCardsJson();
/** @type {Map<string, { gold: number, diamonds: number, maxCopies: number, name: string, minLevel: number, tier: number, needUnlock: number, needTo2: number, needTo3: number }>} */
const CATALOG = new Map();

const BASE_CARDS = [];
for (const c of raw.cards || []) {
  if (!c?.id) continue;
  const tier = shopTier(c);
  BASE_CARDS.push({
    ...c,
    unitLevel:
      c.unitLevel && c.unitLevel >= 1 && c.unitLevel <= 5
        ? c.unitLevel
        : c.kind === "spell"
          ? tier
          : c.unitLevel,
  });
}
const CARD_RANKS = withinTierRanks(BASE_CARDS);

for (const withTier of BASE_CARDS) {
  const tier = shopTier(withTier);
  const rank = CARD_RANKS.get(withTier.id);
  const price = shopPriceForCard(withTier, rank);
  const need = shardNeedForCard(withTier, rank);
  CATALOG.set(String(withTier.id), {
    gold: price.gold,
    diamonds: price.diamonds,
    maxCopies: maxCopiesFor(withTier),
    name: String(withTier.name || withTier.id),
    minLevel: minLevelForCard(withTier),
    tier,
    needUnlock: need.unlock,
    needTo2: need.to2,
    needTo3: need.to3,
  });
}

export function getShopCard(cardId) {
  return CATALOG.get(String(cardId)) || null;
}

export function knownShopCardIds() {
  return new Set(CATALOG.keys());
}

/** Нейтралы тропы и стартовые колоды школ — бесплатная выдача мира. */
const TRAIL_NEUTRAL_IDS = [
  "neutral_fighter",
  "neutral_wall",
  "neutral_archer",
];
const STARTER_IDS_BY_FACTION = {
  life: ["crossbowman", "tank", "hero_mana", "life_root"],
  death: ["skeleton", "zombie", "hero_mana", "poison"],
  water: ["aquilite", "water_spirit", "hero_mana", "ice_trap"],
  hell: ["fire_lizard", "fire_gopnik", "hero_mana", "strike"],
  nature: ["spider", "elf", "hero_mana", "slow_foe"],
};

function grantedWorldCardIds(prev, next) {
  const home = String(next?.homeFaction || prev?.homeFaction || "");
  const ids = new Set(TRAIL_NEUTRAL_IDS);
  for (const id of STARTER_IDS_BY_FACTION[home] ?? []) ids.add(id);
  const drafts = [
    prev?.schoolTrailDrafts?.[home],
    next?.schoolTrailDrafts?.[home],
  ];
  for (const list of drafts) {
    if (!Array.isArray(list)) continue;
    for (const id of list) {
      const cardId = String(id || "").slice(0, 64);
      if (cardId) ids.add(cardId);
    }
  }
  return ids;
}

/**
 * Запретить рост коллекции/purchased через PUT /api/me.
 * Первичный посев (пустая коллекция → стартовый набор) разрешён.
 * Покупки — только POST /api/shop/buy.
 * Стартовые карты школы и черновик тропы можно вернуть: иначе книга
 * показывает духа воды и акулита, а в колоду их уже не положить.
 */
export function clampOwnedShopGains(prev, next) {
  if (!next || typeof next !== "object") return next;
  const base = prev && typeof prev === "object" ? prev : {};
  const prevCol =
    base.collection && typeof base.collection === "object"
      ? base.collection
      : {};
  const prevTotal = Object.values(prevCol).reduce(
    (s, n) => s + (Math.floor(Number(n)) || 0),
    0,
  );

  // Первый сейв коллекции (онбординг) — не режем.
  if (prevTotal <= 0) return next;

  // Тропа уже записала 3 нейтрала. Выпуск со школы добавляет черновик —
  // это первая выдача мира, не покупка.
  const prevHome = base.homeFaction ? String(base.homeFaction) : "";
  const nextHome = next.homeFaction ? String(next.homeFaction) : "";
  if (!prevHome && nextHome && prevTotal <= 3) return next;

  const granted = grantedWorldCardIds(base, next);
  const nextCol =
    next.collection && typeof next.collection === "object"
      ? { ...next.collection }
      : {};
  let stripped = 0;
  for (const [id, rawN] of Object.entries(nextCol)) {
    const n = Math.floor(Number(rawN)) || 0;
    const prevN = Math.floor(Number(prevCol[id])) || 0;
    if (n > prevN) {
      if (granted.has(id)) {
        const kept = Math.min(n, Math.max(prevN, 1));
        stripped += n - kept;
        if (kept > 0) nextCol[id] = kept;
        else delete nextCol[id];
        continue;
      }
      stripped += n - prevN;
      if (prevN > 0) nextCol[id] = prevN;
      else delete nextCol[id];
    }
  }
  // Старый сейв не снимает карту, которую сервер уже открыл.
  for (const [id, rawN] of Object.entries(prevCol)) {
    const prevN = Math.min(20, Math.floor(Number(rawN)) || 0);
    if (prevN <= 0) continue;
    const key = String(id).slice(0, 64);
    const now = Math.floor(Number(nextCol[key])) || 0;
    if (now < prevN) nextCol[key] = prevN;
  }
  next.collection = nextCol;

  const prevPurchased = new Set(
    Array.isArray(base.purchased) ? base.purchased.map(String) : [],
  );
  next.purchased = [...prevPurchased].slice(0, 500);
  const prevUnlocked = Array.isArray(base.unlocked)
    ? base.unlocked.map(String)
    : [];
  const nextUnlocked = Array.isArray(next.unlocked)
    ? next.unlocked.map(String)
    : [];
  next.unlocked = [...new Set([...prevUnlocked, ...nextUnlocked])].slice(0, 500);

  const prevHeroes = new Set(
    Array.isArray(base.unlockedHeroes)
      ? base.unlockedHeroes.map(String)
      : [],
  );
  if (Array.isArray(next.unlockedHeroes)) {
    next.unlockedHeroes = next.unlockedHeroes
      .map(String)
      .filter((id) => {
        if (prevHeroes.has(id)) return true;
        if (/^hero_[a-z0-9_]+_epic$/i.test(id)) return false;
        return /^hero_[a-z0-9_]+$/i.test(id);
      })
      .slice(0, 50);
  }

  if (stripped > 0) {
    console.warn(
      `[orakul] shop clamp: снято ${stripped} неоплаченн. копий (клиентский сейв)`,
    );
  }
  return next;
}

/**
 * Если осколков хватает на ур.1 — карта в оракуле. Мутирует owned.
 * @returns {boolean} открыли ли карту
 */
export function applyShardUnlocks(owned) {
  if (!owned || typeof owned !== "object") return false;
  const shards =
    owned.cardShards && typeof owned.cardShards === "object"
      ? { ...owned.cardShards }
      : {};
  const col =
    owned.collection && typeof owned.collection === "object"
      ? { ...owned.collection }
      : {};
  let opened = false;
  for (const [rawId, rawN] of Object.entries(shards)) {
    const cardId = String(rawId);
    const card = getShopCard(cardId);
    if (!card) continue;
    const haveCopy = Math.floor(Number(col[cardId])) || 0;
    if (haveCopy > 0) continue;
    const need = Math.max(1, Math.floor(Number(card.needUnlock)) || 1);
    const have = Math.floor(Number(rawN)) || 0;
    if (have < need) continue;
    // Открытие — с нуля на ур.2, без остатка осколков.
    shards[cardId] = 0;
    col[cardId] = 1;
    const purchased = new Set(
      Array.isArray(owned.purchased) ? owned.purchased.map(String) : [],
    );
    purchased.add(cardId);
    owned.purchased = [...purchased].slice(0, 500);
    const unlocked = new Set(
      Array.isArray(owned.unlocked) ? owned.unlocked.map(String) : [],
    );
    unlocked.add(cardId);
    owned.unlocked = [...unlocked].slice(0, 500);
    const upgrades =
      owned.cardUpgrades && typeof owned.cardUpgrades === "object"
        ? { ...owned.cardUpgrades }
        : {};
    if (upgrades[cardId] == null) upgrades[cardId] = 1;
    owned.cardUpgrades = upgrades;
    opened = true;
  }
  owned.cardShards = shards;
  owned.collection = col;
  return opened;
}

/**
 * Купить 1 осколок со списанием. В оракул — только после порога ур.1.
 * Мутирует owned.
 * @returns {{ ok: true, kind: string, shardsAdded?: number, unlocked?: boolean } | { ok: false, error: string }}
 */
export function applyShopBuy(owned, cardId, currency) {
  const card = getShopCard(cardId);
  if (!card) return { ok: false, error: "Нет такой карты" };
  if (!owned || typeof owned !== "object") {
    return { ok: false, error: "Нет сейва" };
  }
  const playerLv = Math.max(1, Math.floor(Number(owned.level)) || 1);
  if (playerLv < card.minLevel) {
    return {
      ok: false,
      error: `«${card.name}» с ${card.minLevel} уровня (у тебя ${playerLv})`,
    };
  }
  const col =
    owned.collection && typeof owned.collection === "object"
      ? { ...owned.collection }
      : {};
  const have = Math.floor(Number(col[cardId])) || 0;
  if (have >= card.maxCopies) {
    const upgrades =
      owned.cardUpgrades && typeof owned.cardUpgrades === "object"
        ? owned.cardUpgrades
        : {};
    const lv = Math.min(
      3,
      Math.max(1, Math.floor(Number(upgrades[cardId])) || 1),
    );
    if (lv >= 3) {
      return { ok: false, error: `«${card.name}» уже максимальный уровень` };
    }
  }

  const pay = currency === "diamonds" ? "diamonds" : "gold";
  if (pay === "gold") {
    const gold = Math.floor(Number(owned.gold)) || 0;
    if (gold < card.gold) {
      return {
        ok: false,
        error: `Нужно ${card.gold} золота (есть ${gold})`,
      };
    }
    owned.gold = gold - card.gold;
  } else {
    const dia = Math.floor(Number(owned.diamonds)) || 0;
    if (dia < card.diamonds) {
      return {
        ok: false,
        error: `Нужно ${card.diamonds} алмазов (есть ${dia})`,
      };
    }
    owned.diamonds = dia - card.diamonds;
  }

  const add = 1;
  const shards =
    owned.cardShards && typeof owned.cardShards === "object"
      ? { ...owned.cardShards }
      : {};
  const beforeSh = Math.floor(Number(shards[cardId])) || 0;
  shards[cardId] = beforeSh + add;
  if (shards[cardId] !== beforeSh + 1) {
    return { ok: false, error: "Покупка не записала осколок" };
  }
  owned.cardShards = shards;

  /* В оракул — POST /api/shop/unlock, не автоматом при покупке осколка. */
  const inOracle =
    Math.floor(Number((owned.collection || {})[cardId])) > 0;
  const haveSh = Math.floor(Number(shards[cardId])) || 0;
  const ready =
    !inOracle && haveSh >= Math.max(1, Math.floor(Number(card.needUnlock)) || 1);

  return {
    ok: true,
    kind: "shards",
    shardsAdded: add,
    unlocked: false,
    readyToUnlock: ready,
    needUnlock: card.needUnlock,
    needTo2: card.needTo2,
    needTo3: card.needTo3,
  };
}

/**
 * Открыть одну карту в оракуле за осколки (кнопка в магазине).
 * Мутирует owned.
 */
export function applyShardUnlockCard(owned, cardId) {
  if (!owned || typeof owned !== "object") {
    return { ok: false, error: "Нет сейва" };
  }
  const id = String(cardId || "");
  const card = getShopCard(id);
  if (!card) return { ok: false, error: "Нет такой карты" };
  const col =
    owned.collection && typeof owned.collection === "object"
      ? { ...owned.collection }
      : {};
  if ((Math.floor(Number(col[id])) || 0) > 0) {
    return { ok: false, error: "Уже в оракуле" };
  }
  const shards =
    owned.cardShards && typeof owned.cardShards === "object"
      ? { ...owned.cardShards }
      : {};
  const need = Math.max(1, Math.floor(Number(card.needUnlock)) || 1);
  const have = Math.floor(Number(shards[id])) || 0;
  if (have < need) {
    return { ok: false, error: `Нужно ${need} осколков (есть ${have})` };
  }
  shards[id] = 0;
  col[id] = 1;
  owned.cardShards = shards;
  owned.collection = col;
  const purchased = new Set(
    Array.isArray(owned.purchased) ? owned.purchased.map(String) : [],
  );
  purchased.add(id);
  owned.purchased = [...purchased].slice(0, 500);
  const unlocked = new Set(
    Array.isArray(owned.unlocked) ? owned.unlocked.map(String) : [],
  );
  unlocked.add(id);
  owned.unlocked = [...unlocked].slice(0, 500);
  const upgrades =
    owned.cardUpgrades && typeof owned.cardUpgrades === "object"
      ? { ...owned.cardUpgrades }
      : {};
  if (upgrades[id] == null) upgrades[id] = 1;
  owned.cardUpgrades = upgrades;
  return { ok: true };
}

/**
 * Прокачать карту в оракуле за осколки (L1→L2 / L2→L3).
 * Мутирует owned. Списание осколков только здесь — PUT /api/me их не трогает.
 */
export function applyShardUpgradeCard(owned, cardId) {
  if (!owned || typeof owned !== "object") {
    return { ok: false, error: "Нет сейва" };
  }
  const id = String(cardId || "");
  const card = getShopCard(id);
  if (!card) return { ok: false, error: "Нет такой карты" };
  const col =
    owned.collection && typeof owned.collection === "object"
      ? owned.collection
      : {};
  if ((Math.floor(Number(col[id])) || 0) <= 0) {
    return { ok: false, error: "Сначала открой карту в оракуле" };
  }
  const upgrades =
    owned.cardUpgrades && typeof owned.cardUpgrades === "object"
      ? { ...owned.cardUpgrades }
      : {};
  const lv = Math.min(
    3,
    Math.max(1, Math.floor(Number(upgrades[id])) || 1),
  );
  if (lv >= 3) {
    return { ok: false, error: `«${card.name}» уже максимальный уровень` };
  }
  const need =
    lv <= 1
      ? Math.max(1, Math.floor(Number(card.needTo2)) || 1)
      : Math.max(1, Math.floor(Number(card.needTo3)) || 1);
  const shards =
    owned.cardShards && typeof owned.cardShards === "object"
      ? { ...owned.cardShards }
      : {};
  const have = Math.floor(Number(shards[id])) || 0;
  if (have < need) {
    return { ok: false, error: `Нужно ${need} осколков (есть ${have})` };
  }
  shards[id] = have - need;
  if (shards[id] <= 0) delete shards[id];
  upgrades[id] = lv + 1;
  owned.cardShards = shards;
  owned.cardUpgrades = upgrades;
  return { ok: true, level: lv + 1 };
}

/**
 * Покупка эпического облика. Мутирует owned.
 */
export function applyHeroBuy(owned, heroId, currency) {
  const id = String(heroId || "");
  if (!/^hero_[a-z0-9_]+_epic$/i.test(id)) {
    return { ok: false, error: "Только эпический облик" };
  }
  if (!owned || typeof owned !== "object") {
    return { ok: false, error: "Нет сейва" };
  }
  const have = new Set(
    Array.isArray(owned.unlockedHeroes)
      ? owned.unlockedHeroes.map(String)
      : [],
  );
  if (have.has(id)) return { ok: false, error: "Уже куплено" };

  if (currency !== "diamonds") {
    return { ok: false, error: "Эпик только за алмазы" };
  }
  const dia = Math.floor(Number(owned.diamonds)) || 0;
  if (dia < EPIC_HERO_DIAMONDS) {
    return { ok: false, error: `Нужно ${EPIC_HERO_DIAMONDS} алмазов` };
  }
  owned.diamonds = dia - EPIC_HERO_DIAMONDS;
  have.add(id);
  owned.unlockedHeroes = [...have].slice(0, 50);
  owned.heroId = id;
  return { ok: true };
}
