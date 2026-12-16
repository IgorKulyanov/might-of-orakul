import {
  CARDS,
  DECK_SIZE,
  getCard,
  manaCostTotal,
  maxCopiesForCard,
} from "./cards";
import { BASE_HEROES, FACTIONS, getHero } from "./heroes";
import {
  SKILLS_BY_FACTION,
  SKILL_LOADOUT_SIZE,
  SKILL_POOL_UNLOCK_LEVELS,
} from "./oracleSkills";
import { starterDeckForFaction } from "./starterDecks";
import type { Faction, School } from "./types";

/**
 * Стиль соперника: влияет на состав колоды и приоритеты ИИ.
 * Каждый бой — свой, чтобы не было «одного и того же бота».
 */
export type BotPersona =
  | "aggro"
  | "midrange"
  | "control"
  | "ramp"
  | "swarm";

export const BOT_PERSONAS: BotPersona[] = [
  "aggro",
  "midrange",
  "control",
  "ramp",
  "swarm",
];

export type BotDeckOpts = {
  /** Seed боя — без него колода детерминирована (QA). */
  seed?: number;
  persona?: BotPersona;
};

export type BotMatch = {
  seed: number;
  persona: BotPersona;
  heroId: string;
  deck: string[];
  level: number;
  /** Умения оракула бота (до 4 слотов). */
  skills: (string | null)[];
  /** Прокачка карт бота (L1/L2/L3) — иначе всегда L1. */
  cardUpgrades: Record<string, number>;
};

/** Подбор умений бота по уровню — как у игрока, без покупки. */
export function botSkillsFor(
  faction: Faction,
  level: number,
  rng: () => number,
): (string | null)[] {
  const pool = SKILLS_BY_FACTION[faction] ?? [];
  const unlocked = pool.filter(
    (_, i) => level >= (SKILL_POOL_UNLOCK_LEVELS[i] ?? 99),
  );
  const passives = unlocked.filter((s) => s.kind === "passive");
  const actives = unlocked.filter((s) => s.kind === "active");
  const out: (string | null)[] = Array.from(
    { length: SKILL_LOADOUT_SIZE },
    () => null,
  );
  let slot = 0;
  const schoolMana = passives.find((s) => s.id.endsWith("_school_mana"));
  if (schoolMana) out[slot++] = schoolMana.id;
  // Давление / хил / контроль — не только пассивы
  const prefer = [
    "fire_strike",
    "mana_strike",
    "burn_hero",
    "mana_heal_self",
    "mana_heal",
    "sleep",
    "buff",
    "execute",
    "plague",
    "bounce",
  ];
  const ranked = [...actives].sort((a, b) => {
    const ia = prefer.findIndex((p) => a.id.endsWith(`_${p}`));
    const ib = prefer.findIndex((p) => b.id.endsWith(`_${p}`));
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  for (const s of ranked) {
    if (slot >= SKILL_LOADOUT_SIZE) break;
    if (rng() < 0.85) out[slot++] = s.id;
  }
  for (const s of passives) {
    if (slot >= SKILL_LOADOUT_SIZE) break;
    if (s.id === schoolMana?.id) continue;
    if (rng() < 0.55) out[slot++] = s.id;
  }
  return out;
}

/** LCG: стабильный рандом от seed (один бой = одна колода). */
export function makeBotRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function freshBotSeed(): number {
  return (
    (Date.now() ^ Math.floor(Math.random() * 0xffffffff) ^ 0x9e3779b9) >>> 0
  );
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = t;
  }
  return arr;
}

export function pickBotPersona(rng: () => number): BotPersona {
  return BOT_PERSONAS[Math.floor(rng() * BOT_PERSONAS.length)]!;
}

/**
 * Макс. тир карт по уровню оракула (честный пул).
 * Чуть раньше тиры II–IV — иначе бот отстаёт от прокачанной колоды игрока.
 * 1–5 → I; 6–14 → II; 15–24 → III; 25–36 → IV; 37+ → V.
 */
export function maxTierForLevel(level: number): 1 | 2 | 3 | 4 | 5 {
  if (level >= 37) return 5;
  if (level >= 25) return 4;
  if (level >= 15) return 3;
  if (level >= 6) return 2;
  return 1;
}

function cardTier(cardId: string): number {
  try {
    return getCard(cardId).unitLevel ?? 1;
  } catch {
    return 99;
  }
}

function manaWeight(cardId: string, faction: Faction): number {
  try {
    const c = getCard(cardId);
    const cost = c.manaCost ?? {};
    let w = manaCostTotal(cost);
    for (const [f, n] of Object.entries(cost)) {
      if (f !== faction && (n ?? 0) > 0) w += (n ?? 0) * 1.5;
    }
    return w;
  } catch {
    return 99;
  }
}

/** Сила карты за ману — бот набирает «жирные» для стоимости, не мусор. */
function creatureValue(cardId: string, faction: Faction): number {
  try {
    const c = getCard(cardId);
    const power =
      (c.attack ?? 0) * 3.2 +
      (c.health ?? 0) * 2.1 +
      (c.unitLevel ?? 1) * 5 +
      (c.onPlayHealHero ?? 0) * 1.5;
    const cost = Math.max(1, manaWeight(cardId, faction));
    return power / cost + (c.unitLevel ?? 1) * 0.35;
  } catch {
    return 0;
  }
}

/** Карты, которыми бот не имеет права давить игрока. */
function botForbiddenCard(
  id: string,
  level: number,
  school?: School,
): boolean {
  // Камни маны — всё ещё не с низких уровней
  if (id === "mana_stones") return level < 22;
  // «Доп. карта» — раньше, чтобы бот не задыхался без добора
  if (id === "extra_card") return level < 10;
  // Некромант с «атакой нежити» убивает свою же армию — в колоду смерти не кладём.
  if (id === "undead_strike" && school === "death") return true;
  return false;
}

/**
 * Прокачка карт бота по уровню оракула.
 * С ~6 появляется L2, с ~14 — L3. На mid/high бот держит прокачку ближе к игроку.
 */
export function botCardUpgradesFor(
  level: number,
  deck: string[],
  rng: () => number,
): Record<string, number> {
  const lv = Math.max(1, level);
  const out: Record<string, number> = {};
  const uniq = [...new Set(deck)];
  for (const id of uniq) {
    let up = 1;
    if (lv >= 6 && rng() < Math.min(0.72, 0.28 + lv * 0.016)) up = 2;
    if (lv >= 14 && up >= 2 && rng() < Math.min(0.48, 0.14 + (lv - 14) * 0.018)) {
      up = 3;
    }
    if (up > 1) out[id] = up;
  }
  return out;
}

/**
 * Сколько колоды можно забить чужими школами (0…~0.32).
 * Растёт плавно — не ломает раннюю игру.
 */
export function offFactionMixRatio(level: number): number {
  const lv = Math.max(1, level);
  if (lv <= 4) return 0;
  if (lv <= 7) return 0.1;
  if (lv <= 11) return 0.18;
  if (lv <= 17) return 0.24;
  if (lv <= 27) return 0.3;
  return 0.32;
}

function isOwnOrNeutral(school: School, cardSchool: School): boolean {
  return cardSchool === school || cardSchool === "neutral";
}

/**
 * Пул карт, доступных оракулу данного уровня:
 * своя школа + нейтрал; с ур.5+ — постепенно чужие школы (тир ≤ maxTier).
 */
export function botPoolForLevel(level: number, school: School): string[] {
  const maxTier = maxTierForLevel(level);
  const allowOff = offFactionMixRatio(level) > 0;
  return CARDS.filter((c) => {
    if (c.kind !== "creature" && c.kind !== "spell") return false;
    if (botForbiddenCard(c.id, level, school)) return false;
    const t = c.unitLevel ?? 1;
    if (t < 1 || t > maxTier) return false;
    if (isOwnOrNeutral(school, c.school)) return true;
    // Чужие школы: только существа (без чужого спама спеллов) и не выше тира II рано
    if (!allowOff || c.kind !== "creature") return false;
    if (level < 12 && t > 2) return false;
    return true;
  }).map((c) => c.id);
}

/**
 * Размер колоды бота: рано коротко (можно и 4), дальше догоняет игрока.
 */
export function botDeckSizeForLevel(level: number): number {
  const lv = Math.max(1, level);
  if (lv <= 3) return 4;
  if (lv <= 5) return 8;
  if (lv <= 8) return 10;
  return DECK_SIZE;
}

/**
 * Ранняя колода: коротко (~4), но не вечный старт оракула.
 * Своя школа + нейтралы из тира I; с seed — разные наборы.
 */
function fillDeckEarlyVaried(
  faction: Faction,
  level: number,
  rng?: () => number,
): string[] {
  const target = botDeckSizeForLevel(level);
  const maxTier = maxTierForLevel(level);

  const tierOk = (id: string) => {
    try {
      const t = getCard(id).unitLevel ?? 1;
      return t >= 1 && t <= maxTier && !botForbiddenCard(id, level, faction);
    } catch {
      return false;
    }
  };

  let creatures = CARDS.filter((c) => {
    if (c.kind !== "creature") return false;
    if (!tierOk(c.id)) return false;
    return c.school === faction || c.school === "neutral";
  }).map((c) => c.id);

  let spells = CARDS.filter((c) => {
    if (c.kind !== "spell") return false;
    if (!tierOk(c.id)) return false;
    if (c.id === "mana_stones" || c.id === "extra_card") return false;
    return c.school === faction || c.school === "neutral";
  }).map((c) => c.id);

  // Без seed — стабильный старт школы (QA).
  if (!rng) {
    return starterDeckForFaction(faction).slice(0, target);
  }

  shuffleInPlace(creatures, rng);
  shuffleInPlace(spells, rng);

  // Иногда чуть больше нейтралов в тварях.
  if (rng() < 0.45) {
    const neutrals = creatures.filter((id) => {
      try {
        return getCard(id).school === "neutral";
      } catch {
        return false;
      }
    });
    const own = creatures.filter((id) => !neutrals.includes(id));
    creatures = [...shuffleInPlace(neutrals, rng), ...shuffleInPlace(own, rng)];
  }

  const out: string[] = [];
  const used = new Set<string>();
  const push = (id: string) => {
    if (out.length >= target || used.has(id)) return false;
    used.add(id);
    out.push(id);
    return true;
  };

  // 2–3 твари + 1–2 спелла, не забиваем руку.
  const creatureWant = Math.min(
    creatures.length,
    target <= 4 ? (rng() < 0.55 ? 2 : 3) : 3,
  );
  const spellWant = Math.max(1, target - creatureWant);

  for (const id of creatures) {
    if (out.filter((x) => {
      try {
        return getCard(x).kind === "creature";
      } catch {
        return false;
      }
    }).length >= creatureWant)
      break;
    push(id);
  }
  for (const id of spells) {
    if (out.filter((x) => {
      try {
        return getCard(x).kind === "spell";
      } catch {
        return false;
      }
    }).length >= spellWant)
      break;
    push(id);
  }
  // Добор, если пул тонкий
  for (const id of [...creatures, ...spells, ...starterDeckForFaction(faction)]) {
    if (out.length >= target) break;
    push(id);
  }

  shuffleInPlace(out, rng);
  return out.slice(0, target);
}

/**
 * Колода бота «равного» уровня: тир ≤ уровню, школа героя + нейтрал.
 * Ур. 1–3 — почти стартовая колода.
 * Без seed — как раньше (детерминированно, для QA).
 */
export function botDeckForLevel(
  level: number,
  school?: School,
  opts?: BotDeckOpts,
): string[] {
  const rng = opts?.seed != null ? makeBotRng(opts.seed ^ 0xdecafbad) : undefined;
  const persona = opts?.persona ?? (rng ? pickBotPersona(rng) : "midrange");

  const faction: Faction =
    school && school !== "neutral"
      ? school
      : FACTIONS[
          opts?.seed != null
            ? Math.floor(makeBotRng(opts.seed ^ 0x51)() * FACTIONS.length)
            : Math.abs(level) % FACTIONS.length
        ]!;

  // Ур.1–3: коротко (~4), но разные наборы (школа + нейтралы), не забитая рука.
  if (level <= 3) {
    return fillDeckEarlyVaried(faction, level, rng);
  }

  const pool = botPoolForLevel(level, faction);
  if (pool.length === 0) {
    const fallback = CARDS.filter(
      (c) =>
        (c.unitLevel ?? 1) === 1 &&
        (c.school === faction || c.school === "neutral") &&
        !botForbiddenCard(c.id, level, faction),
    ).map((c) => c.id);
    return fillDeckAggressive(
      fallback.length ? fallback : ["hero_mana"],
      level,
      faction,
      persona,
      rng,
    );
  }
  return fillDeckAggressive(pool, level, faction, persona, rng);
}

function rampIdsForLevel(level: number, maxTier: number): string[] {
  if (level <= 6) return ["hero_mana"];
  if (level <= 12 || maxTier < 2) return ["hero_mana", "hero_mana"];
  // extra_card отфильтруется forbidden < 10
  return ["hero_mana", "hero_mana", "extra_card"];
}

function maxSpellSlots(level: number, target: number, persona: BotPersona): number {
  // Больше снятия/давления — бот не играет «только твари»
  let base =
    level <= 5
      ? Math.min(3, Math.floor(target * 0.24))
      : level <= 12
        ? Math.min(4, Math.floor(target * 0.28))
        : level <= 22
          ? Math.min(6, Math.floor(target * 0.3))
          : Math.min(7, Math.floor(target * 0.32));
  if (persona === "control") base = Math.min(base + 2, Math.floor(target * 0.42));
  if (persona === "aggro" || persona === "swarm") base = Math.max(2, base - 1);
  if (persona === "ramp") base = Math.max(2, base - 1);
  return base;
}

/**
 * Меньше = раньше в колоду.
 * База — высокая value; персона крутит кривую, не заменяет силу на мусор.
 */
function personaCreatureBias(
  cardId: string,
  faction: Faction,
  persona: BotPersona,
): number {
  const w = manaWeight(cardId, faction);
  const val = creatureValue(cardId, faction);
  const t = cardTier(cardId);
  let atk = 0;
  let hp = 0;
  try {
    const c = getCard(cardId);
    atk = c.attack ?? 0;
    hp = c.health ?? 0;
  } catch {
    /* ignore */
  }
  // Чем выше value — тем раньше (меньше bias)
  const base = 12 - val * 2.2;
  switch (persona) {
    case "aggro":
      return base + w * 0.55 - atk * 0.9 + (w <= 3 ? -2 : 1);
    case "swarm":
      return base + w * 0.9 - (w <= 2 ? 5 : 0);
    case "control":
      return base + w * 0.25 - hp * 0.4 - t * 0.5;
    case "ramp":
      return base - t * 1.4 + (w <= 2 ? 2 : -w * 0.35);
    default:
      return base + w * 0.2 - t * 0.35;
  }
}

/**
 * Колода под персону: своя фракция + рамп + микс чужих школ.
 * С rng — шаффл кандидатов, иначе старый детерминированный порядок.
 */
function fillDeckAggressive(
  pool: string[],
  level: number,
  faction: Faction,
  persona: BotPersona = "midrange",
  rng?: () => number,
): string[] {
  const target = botDeckSizeForLevel(level);
  const maxTier = maxTierForLevel(level);
  let allCreatures = pool
    .filter((id) => {
      try {
        return getCard(id).kind === "creature";
      } catch {
        return false;
      }
    })
    .sort(
      (a, b) =>
        personaCreatureBias(a, faction, persona) -
          personaCreatureBias(b, faction, persona) ||
        manaWeight(a, faction) - manaWeight(b, faction) ||
        cardTier(a) - cardTier(b),
    );

  if (rng) {
    // Лёгкий шаффл внутри «похожих» по стоимости — не одна и та же пачка
    const jittered = allCreatures.map((id, i) => ({
      id,
      k: personaCreatureBias(id, faction, persona) + rng() * 2.8 + i * 0.001,
    }));
    jittered.sort((a, b) => a.k - b.k);
    allCreatures = jittered.map((x) => x.id);
  }

  const ownCreatures = allCreatures.filter((id) => {
    try {
      return isOwnOrNeutral(faction, getCard(id).school);
    } catch {
      return false;
    }
  });
  const offCreatures = allCreatures.filter((id) => {
    try {
      return !isOwnOrNeutral(faction, getCard(id).school);
    } catch {
      return false;
    }
  });
  const creatures = [...ownCreatures, ...offCreatures];

  const spellImpact = (id: string): number => {
    try {
      const effects = getCard(id).spellEffects ?? [];
      let s = 0;
      for (const e of effects) {
        if (e.type === "damage_unit") s += 6 + (e.amount ?? 0);
        else if (e.type === "damage_enemy") s += 7 + (e.amount ?? 0);
        else if (e.type === "damage_hero") s += 5 + (e.amount ?? 0);
        else if (e.type === "banish_unit" || e.type === "bounce_enemy_hand") s += 10;
        else if (e.type === "poison") s += 8;
        else if (e.type === "heal_hero") s += 3;
        else if (e.type === "draw") s += 4;
      }
      return s - manaWeight(id, faction) * 0.4;
    } catch {
      return -99;
    }
  };

  let spells = pool
    .filter((id) => {
      try {
        if (getCard(id).kind !== "spell") return false;
        if (botForbiddenCard(id, level, faction)) return false;
        if (id === "hero_mana" || id === "extra_card" || id === "mana_stones") {
          return false;
        }
        if (!isOwnOrNeutral(faction, getCard(id).school)) return false;
        return true;
      } catch {
        return false;
      }
    })
    .sort(
      (a, b) =>
        spellImpact(b) - spellImpact(a) ||
        manaWeight(a, faction) - manaWeight(b, faction),
    );
  if (rng && spells.length > 1) {
    const jittered = spells.map((id) => ({
      id,
      k: -spellImpact(id) + rng() * 2.5,
    }));
    jittered.sort((a, b) => a.k - b.k);
    spells = jittered.map((x) => x.id);
  }

  let ramp = rampIdsForLevel(level, maxTier).filter((id) => {
    try {
      getCard(id);
      if (botForbiddenCard(id, level, faction)) return false;
      return cardTier(id) <= maxTier;
    } catch {
      return false;
    }
  });
  if (persona === "ramp" && level >= 8) {
    ramp = [...ramp, "hero_mana"].filter(
      (id) => !botForbiddenCard(id, level, faction),
    );
  }
  if (persona === "aggro" || persona === "swarm") {
    ramp = ramp.slice(0, 1);
  }

  const out: string[] = [];
  const counts: Record<string, number> = {};
  const push = (id: string) => {
    if (out.length >= target) return false;
    if (botForbiddenCard(id, level, faction)) return false;
    if (cardTier(id) > maxTier) return false;
    const max = maxCopiesForCard(id);
    if ((counts[id] ?? 0) >= max) return false;
    out.push(id);
    counts[id] = (counts[id] ?? 0) + 1;
    return true;
  };

  const spellBudget = maxSpellSlots(level, target, persona);
  let rampBudget = Math.min(
    ramp.length,
    persona === "ramp" ? (level <= 10 ? 2 : 3) : level <= 10 ? 1 : 2,
  );
  if (persona === "aggro") rampBudget = Math.min(rampBudget, 1);

  const creatureSlots = Math.max(1, target - spellBudget - rampBudget);
  let offRatio = offFactionMixRatio(level);
  if (persona === "control") offRatio *= 0.7;
  if (persona === "swarm") offRatio *= 1.15;
  const offBudget = Math.min(
    offCreatures.length,
    Math.floor(creatureSlots * offRatio),
  );

  let offAdded = 0;
  let oi = 0;
  let guard = 0;
  while (
    offAdded < offBudget &&
    offCreatures.length > 0 &&
    out.length < creatureSlots &&
    guard < target * 40
  ) {
    if (push(offCreatures[oi % offCreatures.length]!)) offAdded++;
    oi++;
    guard++;
  }

  // Ядро колоды — лучшие ~65% своей школы, не весь слабый хвост пула
  const eliteOwn = ownCreatures.slice(
    0,
    Math.max(4, Math.ceil(ownCreatures.length * 0.65)),
  );
  let ci = 0;
  guard = 0;
  while (
    out.length < creatureSlots &&
    eliteOwn.length > 0 &&
    guard < target * 80
  ) {
    push(eliteOwn[ci % eliteOwn.length]!);
    ci++;
    guard++;
  }
  ci = 0;
  guard = 0;
  while (
    out.length < creatureSlots &&
    creatures.length > 0 &&
    guard < target * 80
  ) {
    push(creatures[ci % creatures.length]!);
    ci++;
    guard++;
  }

  let rampAdded = 0;
  for (const id of ramp) {
    if (rampAdded >= rampBudget) break;
    if (push(id)) rampAdded++;
  }

  let spellsAdded = 0;
  let si = 0;
  guard = 0;
  while (
    out.length < target &&
    spellsAdded < spellBudget &&
    spells.length > 0 &&
    guard < target * 80
  ) {
    if (push(spells[si % spells.length]!)) spellsAdded++;
    si++;
    guard++;
  }

  guard = 0;
  while (out.length < target && creatures.length > 0 && guard < target * 80) {
    push(creatures[guard % creatures.length]!);
    guard++;
  }

  if (out.length < target) {
    for (const id of starterDeckForFaction(faction)) {
      try {
        if (getCard(id).kind !== "creature") continue;
      } catch {
        continue;
      }
      if (!push(id)) continue;
      if (out.length >= target) break;
    }
  }

  if (rng) shuffleInPlace(out, rng);
  return out.slice(0, target);
}

/**
 * Уровень бота: с mid-game заметный зазор, чтобы ~1 из 5 тренировок
 * бот реально давил (без читов — только тир/колода/ИИ).
 */
export function botLevelNear(playerLevel: number): number {
  const lv = Math.max(1, Math.min(50, playerLevel));
  if (lv <= 3) return lv;
  if (lv <= 7) return Math.min(50, lv + 2);
  if (lv <= 14) return Math.min(50, lv + 3);
  if (lv <= 24) return Math.min(50, lv + 4);
  return Math.min(50, lv + 5);
}

/**
 * Герой бота: чаще чужая школа, но иногда тот же ад/жизнь/… что у игрока.
 * Без seed — детерминированно (QA).
 */
export function botHeroIdFor(
  playerHeroId: string,
  botLevel: number,
  seed?: number,
): string {
  const yours = getHero(playerHeroId).faction;
  const same = BASE_HEROES.filter((h) => h.faction === yours);
  const others = BASE_HEROES.filter((h) => h.faction !== yours);
  if (seed == null) {
    const list = others.length ? others : BASE_HEROES;
    return list[Math.abs(botLevel + playerHeroId.length) % list.length]!.id;
  }
  const rng = makeBotRng(seed ^ 0xb01dface);
  // ~35% — зеркало школы игрока (ад vs ад и т.п.)
  const pool =
    rng() < 0.35 && same.length
      ? same
      : others.length
        ? others
        : BASE_HEROES;
  return pool[Math.floor(rng() * pool.length)]!.id;
}

/**
 * Полный соперник на один бой: герой + персона + колода.
 * Новый seed → другой характер и набор карт.
 */
export function rollBotOpponent(
  playerHeroId: string,
  botLevel: number,
  seed = freshBotSeed(),
  opts?: { persona?: BotPersona },
): BotMatch {
  const rng = makeBotRng(seed);
  const persona = opts?.persona ?? pickBotPersona(rng);
  const heroId = botHeroIdFor(playerHeroId, botLevel, seed);
  const school = getHero(heroId).faction;
  const deck = botDeckForLevel(botLevel, school, { seed, persona });
  const skills = botSkillsFor(school, botLevel, rng);
  const cardUpgrades = botCardUpgradesFor(botLevel, deck, rng);
  return { seed, persona, heroId, deck, level: botLevel, skills, cardUpgrades };
}
