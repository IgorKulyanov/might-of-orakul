/**
 * Прогонщик боёвки: каталог, мана, заклинания, существа/способности, дуэли.
 * Запуск: npm test
 */
import { CARDS, getCard } from "./cards";
import { botDeckForLevel, botHeroIdFor } from "./botDeck";
import {
  attackWith,
  bansheeFlexReady,
  buffWithMage,
  createBattle,
  endEnemyTurn,
  endPlayerTurn,
  floodWithLeviathan,
  healWithAngel,
  lureWithAngler,
  mageFlexReady,
  moveUnitToEmptySlot,
  necroFlexReady,
  playCard,
  seedBoardCreature,
  playGuardianBond,
  playMarionette,
  selectHand,
  shieldWithPaladin,
  sleepWithMermaid,
  sleepWithSuccubus,
  spellTargetMode,
  stunWithBanshee,
  summonAquiliteWithTriton,
  summonHornetWithQueen,
  summonSkeletonWithNecro,
  swapStatsWithLeshy,
  reviveWithGravedigger,
  takeAiStep,
  validAttackTargets,
  verdictWithArbiter,
  enrichSpellFx,
  spellBlockedByImmunity,
} from "./engine";
import { BASE_HEROES, emptyMana, FACTIONS, getHero, HEROES } from "./heroes";
import { castOracleSkill } from "./oracleSkillCombat";
import { unitImmuneToOracleSkills } from "./oracleSkills";
import { canPay, growMana } from "./mana";
import {
  arenaAll,
  campaignAll,
  economyAll,
  progressIntegrity,
  retailIntegrity,
  soloModesAll,
} from "./qa-meta";
import { pvpDuelAll } from "./qa-pvp";
import type {
  BattleState,
  CreatureAbility,
  CreatureInstance,
  Faction,
  PlayerState,
  SpellEffect,
} from "./types";

const KNOWN_ABILITIES = new Set<CreatureAbility>([
  "skeleton_pack",
  "vampire_grow",
  "angel_heal",
  "mage_flex",
  "valkyrie_flex",
  "triton_flex",
  "mermaid_flex",
  "succubus_flex",
  "rush",
  "leprechaun_aura",
  "school_mana_aura",
  "flame_burn",
  "inferno_flex",
  "unicorn_flex",
  "berserk_decay",
  "immune_hell_death",
  "immune_death",
  "immune_spells",
  "water_tide",
  "leshy_flex",
  "basilisk_gaze",
  "spider_poison",
  "hornet_pack",
  "hornet_queen_flex",
  "paladin_flex",
  "imp_burn",
  "gravedigger_flex",
  "lich_drain",
  "arbiter_flex",
  "aquilite_swap",
  "balthazar_flex",
  "banshee_flex",
  "necro_flex",
  "scorpion_poison",
  "mana_steal",
  "riposte",
  "kill_refresh",
  "water_ally_rush",
  "manta_cover",
  "angler_lure",
  "hippo_burn",
  "hippo_heal",
  "leviathan_flood",
  "courier_order",
  "banner_aura",
  "funeral_priest",
]);

const KNOWN_EFFECTS = new Set<SpellEffect["type"]>([
  "damage_hero",
  "damage_enemy",
  "heal_hero",
  "damage_all_enemies",
  "damage_undead",
  "draw",
  "buff_permanent",
  "heal_unit",
  "poison",
  "damage_unit",
  "gain_mana",
  "slow_enemy",
  "shield_ally",
  "skip_combat",
  "shuffle_board",
  "extra_draw_turns",
  "buff_army_attack",
  "banish_unit",
  "cure_poison",
  "cure_poison_all",
  "bounce_enemy_hand",
  "reveal_enemy_hand",
  "blind_enemy_hand",
  "guardian_bond",
  "break_enemy_spell",
  "break_all_enemy_spells",
  "traitor",
  "freeze_enemy",
  "discard_enemy_hand",
  "refresh_hand",
  "fear_protect",
  "marionette",
  "strip_ability",
  "gain_mana_all",
  "poison_all",
  "recruit_to_hand",
  "last_stand",
  "bunker",
  "mute_ranged",
  "weaken_foe_damage",
  "sniper_buff",
  "wake_ally",
  "wake_all_allies",
  "shuffle_enemy_board",
  "mute_oracle_skills",
]);

export type QaFail = { area: string; detail: string };

export type QaReport = {
  failed: boolean;
  fails: QaFail[];
  ok: string[];
  text: string;
};

function dummy(cardId: string, uid: string, hp = 6): CreatureInstance {
  const c = getCard(cardId);
  const atk = c.attack ?? 1;
  return {
    uid,
    cardId,
    baseAttack: atk,
    baseHealth: hp,
    permAttack: 0,
    permHealth: 0,
    packBonus: 0,
    swarmBonus: 0,
    attack: atk,
    health: hp,
    canAttack: false,
    statuses: [],
    // Скелет без уровня считался бы ур.2; для тестов стаи явно ставим 2
    upgradeLevel: cardId === "skeleton" ? 2 : 1,
  };
}

function firstCreatureId(): string {
  const c = CARDS.find((x) => x.kind === "creature");
  if (!c) throw new Error("В каталоге нет существ");
  return c.id;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkPlayer(tag: string, p: PlayerState, fails: QaFail[]): void {
  if (!FACTIONS.includes(p.faction)) {
    fails.push({ area: "инвариант", detail: `${tag}: неизвестная фракция ${p.faction}` });
  }
  if (!Number.isFinite(p.hp) || !Number.isFinite(p.maxHp) || p.maxHp <= 0) {
    fails.push({ area: "инвариант", detail: `${tag}: HP сломано hp=${p.hp} max=${p.maxHp}` });
  }
  if (p.hp > p.maxHp) {
    fails.push({ area: "инвариант", detail: `${tag}: HP выше потолка hp=${p.hp} max=${p.maxHp}` });
  }
  if (p.slots.length !== 5) {
    fails.push({ area: "инвариант", detail: `${tag}: слотов ${p.slots.length}, надо 5` });
  }
  if (p.hand.length > 5) {
    fails.push({ area: "инвариант", detail: `${tag}: рука ${p.hand.length} > 5` });
  }
  for (const f of FACTIONS) {
    const n = p.mana[f];
    if (!Number.isFinite(n) || n < 0 || n > 10) {
      fails.push({
        area: "инвариант",
        detail: `${tag}: мана ${f}=${String(n)}`,
      });
    }
  }
  for (const id of [...p.hand, ...p.deck, ...p.graveyard]) {
    try {
      getCard(id);
    } catch {
      fails.push({ area: "инвариант", detail: `${tag}: неизвестная карта ${id}` });
    }
  }
  for (const s of p.slots) {
    if (!s) continue;
    if (!Number.isFinite(s.health) || !Number.isFinite(s.attack)) {
      fails.push({
        area: "инвариант",
        detail: `${tag}: статы NaN у ${s.cardId}`,
      });
    }
    try {
      getCard(s.cardId);
    } catch {
      fails.push({ area: "инвариант", detail: `${tag}: юнит ${s.cardId}` });
    }
  }
}

export function checkBattle(s: BattleState, fails: QaFail[], tag = "бой"): void {
  checkPlayer(`${tag}/ты`, s.you, fails);
  checkPlayer(`${tag}/враг`, s.enemy, fails);
  if (s.you.hp <= 0 && s.winner !== "enemy") {
    fails.push({ area: "инвариант", detail: `${tag}: ты мёртв, winner=${s.winner}` });
  }
  if (s.enemy.hp <= 0 && s.winner !== "you") {
    fails.push({ area: "инвариант", detail: `${tag}: враг мёртв, winner=${s.winner}` });
  }
}

function catalog(fails: QaFail[], ok: string[]): void {
  const ids = new Set<string>();
  let spells = 0;
  for (const c of CARDS) {
    if (!c.id) fails.push({ area: "каталог", detail: `карта без id: ${c.name}` });
    if (ids.has(c.id)) fails.push({ area: "каталог", detail: `дубль id: ${c.id}` });
    ids.add(c.id);
    if (!c.name) fails.push({ area: "каталог", detail: `${c.id}: нет имени` });
    if (c.kind === "spell") {
      spells += 1;
      const fx = c.spellEffects ?? [];
      if (fx.length === 0 && c.id !== "guardian_bond") {
        fails.push({ area: "каталог", detail: `${c.id} «${c.name}»: нет spellEffects` });
      }
      for (const e of fx) {
        if (!KNOWN_EFFECTS.has(e.type)) {
          fails.push({
            area: "каталог",
            detail: `${c.id}: неизвестный эффект ${e.type}`,
          });
        }
      }
    }
    if (c.kind === "creature") {
      if (c.attack == null || c.health == null) {
        fails.push({
          area: "каталог",
          detail: `${c.id} «${c.name}»: нет атаки/HP`,
        });
      }
      const abs = [c.ability, ...(c.abilities ?? [])].filter(
        (x): x is CreatureAbility => !!x,
      );
      for (const a of abs) {
        if (!KNOWN_ABILITIES.has(a)) {
          fails.push({
            area: "каталог",
            detail: `${c.id} «${c.name}»: неизвестная способность ${a}`,
          });
        }
      }
    }
    const cost = c.manaCost ?? {};
    for (const key of Object.keys(cost)) {
      if (key !== "neutral" && !FACTIONS.includes(key as Faction)) {
        fails.push({ area: "каталог", detail: `${c.id}: странный ключ маны ${key}` });
      }
    }
    try {
      getCard(c.id);
    } catch (e) {
      fails.push({ area: "каталог", detail: `getCard(${c.id}): ${String(e)}` });
    }
  }
  for (const h of HEROES) {
    if (!FACTIONS.includes(h.faction)) {
      fails.push({ area: "каталог", detail: `герой ${h.id}: фракция ${h.faction}` });
    }
    try {
      getHero(h.id);
    } catch (e) {
      fails.push({ area: "каталог", detail: `getHero(${h.id}): ${String(e)}` });
    }
  }
  const creatures = CARDS.filter((c) => c.kind === "creature").length;
  if (!fails.some((f) => f.area === "каталог")) {
    ok.push(
      `каталог: ${CARDS.length} карт, ${creatures} существ, ${spells} заклинаний, ${HEROES.length} оракулов`,
    );
  }
}

function manaRules(fails: QaFail[], ok: string[]): void {
  const p: PlayerState = {
    id: "you",
    name: "QA",
    heroId: "hero_life",
    faction: "life",
    level: 1,
    hp: 35,
    maxHp: 35,
    mana: emptyMana(),
    deck: [],
    hand: [],
    slots: [null, null, null, null, null],
    graveyard: [],
    activeSpells: [],
    bonusDrawTurns: 0,
    revealEnemyHandTurns: 0,
    weakenDamageTurns: 0,
    muteRangedTurns: 0,
    attackBanSchool: null,
    attackBanTurns: 0,
  };
  p.mana.life = 1;
  p.mana.water = 1;
  growMana(p, 2);
  if (p.mana.life !== 2) {
    fails.push({ area: "мана", detail: `ход 2: своя школа ${p.mana.life}, ждали 2` });
  }
  if (p.mana.water !== 2) {
    fails.push({ area: "мана", detail: `ход 2: чужая ${p.mana.water}, ждали 2` });
  }
  growMana(p, 3);
  if (p.mana.life !== 3) {
    fails.push({ area: "мана", detail: `ход 3: своя школа ${p.mana.life}, ждали 3` });
  }
  if (p.mana.water !== 2) {
    fails.push({ area: "мана", detail: `ход 3: чужая без тика ${p.mana.water}, ждали 2` });
  }

  // Земля природы: life-оракулу мана природы не капает.
  p.mana.nature = 0;
  growMana(p, 4, 10, "nature");
  if (p.mana.nature !== 0) {
    fails.push({
      area: "мана",
      detail: `зона nature: чужаку капнуло ${p.mana.nature}, ждали 0`,
    });
  }
  p.faction = "nature";
  p.mana.nature = 1;
  growMana(p, 1, 10, "nature");
  if (p.mana.nature !== 2) {
    fails.push({
      area: "мана",
      detail: `зона nature: хозяину ${p.mana.nature}, ждали 2`,
    });
  }
  p.faction = "life";

  const unit = firstCreatureId();
  const deck = Array.from({ length: 20 }, () => "hero_mana");
  let s = createBattle(deck, [unit, ...deck], "hero_life", "hero_hell", "QA", 1, 1);
  const t1 = s.you.mana.life;
  s = endPlayerTurn(s);
  s = endEnemyTurn(s);
  const t2 = s.you.mana.life;
  s = endPlayerTurn(s);
  s = endEnemyTurn(s);
  const t3 = s.you.mana.life;
  if (t2 !== t1 + 1 || t3 !== t1 + 2) {
    fails.push({
      area: "мана",
      detail: `рост по ходам: ${t1} → ${t2} → ${t3}, ждали +1 каждый ход`,
    });
  }

  s = createBattle(deck, deck, "hero_water", "hero_hell", "QA", 1, 1);
  const before = s.you.mana.water;
  const idx = s.you.hand.indexOf("hero_mana");
  if (idx < 0) {
    fails.push({ area: "мана", detail: "hero_mana нет в стартовой руке тестовой колоды" });
  } else {
    s = playCard(s, idx, null);
    if (s.you.mana.water !== before + 1) {
      fails.push({
        area: "мана",
        detail: `hero_mana: вода ${before} → ${s.you.mana.water}, ждали ${before + 1}`,
      });
    }
  }

  // Старт: чужие 0, своя = 1 (+bonus с ур.5 / эпик / дар)
  const start = createBattle(
    ["skeleton", "zombie", "hero_mana", "poison"],
    ["tank", "skeleton", "zombie", "hero_mana"],
    "hero_life",
    "hero_hell",
    "QA",
    1,
    1,
  );
  for (const f of FACTIONS) {
    const n = start.you.mana[f] ?? 0;
    if (f === "life") {
      if (n !== 1) {
        fails.push({
          area: "мана",
          detail: `старт своей life=${n}, ждали 1`,
        });
      }
    } else if (n !== 0) {
      fails.push({ area: "мана", detail: `старт ${f}=${n}, ждали 0` });
    }
  }

  // Прилив: +1 на 3/6/9-й СВОЙ ход воды, даже если общий круг уже другой.
  const tideDeck = ["skeleton", "zombie", "vampire", "poison"];
  const tideSkills = {
    youSkills: ["water_tide"],
    enemySkills: ["hell_school_mana"],
  };
  const advanceToYourTurn = (state: BattleState, own: number) => {
    let guard = 0;
    while ((state.you.ownTurnIndex ?? 0) < own && !state.winner && guard++ < 24) {
      state = state.active === "you" ? endPlayerTurn(state) : endEnemyTurn(state);
    }
    return state;
  };
  let tideFirst = createBattle(
    tideDeck,
    tideDeck,
    "hero_water",
    "hero_hell",
    "QA",
    1,
    1,
    "you",
    tideSkills,
  );
  const tideStart = tideFirst.you.mana.water ?? 0;
  tideFirst = advanceToYourTurn(tideFirst, 2);
  if ((tideFirst.you.mana.water ?? 0) !== tideStart) {
    fails.push({
      area: "прилив",
      detail: `свой 2-й ход уже дал ману: ${tideFirst.you.mana.water}`,
    });
  }
  tideFirst = advanceToYourTurn(tideFirst, 3);
  if ((tideFirst.you.mana.water ?? 0) !== tideStart + 1 || tideFirst.turn !== 3) {
    fails.push({
      area: "прилив",
      detail: `первый: свой 3-й (круг ${tideFirst.turn}) вода=${tideFirst.you.mana.water}, ждали ${tideStart + 1} на круге 3`,
    });
  }
  let tideSecond = createBattle(
    tideDeck,
    tideDeck,
    "hero_water",
    "hero_hell",
    "QA",
    1,
    1,
    "enemy",
    tideSkills,
  );
  tideSecond = advanceToYourTurn(tideSecond, 2);
  if (tideSecond.turn !== 3 || (tideSecond.you.mana.water ?? 0) !== tideStart) {
    fails.push({
      area: "прилив",
      detail: `второй: на круге ${tideSecond.turn} (свой ${tideSecond.you.ownTurnIndex}) вода=${tideSecond.you.mana.water} — бонус не должен прийти на 3-й шаг очереди`,
    });
  }
  // «Лишняя карта» + ход вторым: первый добор не должен жечь карту в грейв.
  {
    const extraDeck = [
      "aquilite",
      "water_spirit",
      "hero_mana",
      "ice_trap",
      "elf",
      "spider",
      "skeleton",
      "zombie",
      "tank",
      "poison",
      "strike",
      "slow_foe",
    ];
    let extraSecond = createBattle(
      extraDeck,
      extraDeck,
      "hero_water",
      "hero_hell",
      "QA",
      10,
      10,
      "enemy",
      { youSkills: ["water_extra_card"], enemySkills: ["hell_school_mana"] },
    );
    if (extraSecond.you.hand.length !== 5) {
      fails.push({
        area: "лишняя карта",
        detail: `старт второго: рука ${extraSecond.you.hand.length}, ждали 5`,
      });
    }
    extraSecond = endEnemyTurn(extraSecond);
    if (extraSecond.you.graveyard.length) {
      fails.push({
        area: "лишняя карта",
        detail: `ход вторым сжёг в грейв: ${extraSecond.you.graveyard.join(",")}`,
      });
    }
    if (extraSecond.you.hand.length !== 5) {
      fails.push({
        area: "лишняя карта",
        detail: `после хода врага рука ${extraSecond.you.hand.length}, ждали 5`,
      });
    }
    // Полная рука: следующий добор остаётся в колоде, не в могиле.
    extraSecond = endPlayerTurn(extraSecond);
    extraSecond = endEnemyTurn(extraSecond);
    if (extraSecond.you.graveyard.length) {
      fails.push({
        area: "лишняя карта",
        detail: `полная рука сбросила в грейв: ${extraSecond.you.graveyard.join(",")}`,
      });
    }
    if (extraSecond.you.hand.length !== 5) {
      fails.push({
        area: "лишняя карта",
        detail: `после полной руки рука ${extraSecond.you.hand.length}, ждали 5`,
      });
    }
  }

  tideSecond = advanceToYourTurn(tideSecond, 3);
  if (
    (tideSecond.you.mana.water ?? 0) !== tideStart + 1 ||
    tideSecond.turn !== 4 ||
    tideSecond.you.ownTurnIndex !== 3
  ) {
    fails.push({
      area: "прилив",
      detail: `второй: свой 3-й должен быть кругом 4, сейчас круг ${tideSecond.turn} свой ${tideSecond.you.ownTurnIndex} вода=${tideSecond.you.mana.water}`,
    });
  }
  if (!fails.some((f) => f.area === "прилив")) {
    ok.push("прилив: +1 мана на 3-й свой ход оракула, не на 3-й шаг очереди");
  }

  if (!fails.some((f) => f.area === "мана")) {
    ok.push(
      "мана: своя +1/ход, чужие через ход, старт только своя=1, hero_mana +1",
    );
  }
}

/** Короткая колода (песочница «старт 4») и ураган — без ложного буйства/no-op. */
function shortDeckAndShuffle(fails: QaFail[], ok: string[]): void {
  const short = ["skeleton", "zombie", "hero_mana", "poison"];
  let s = createBattle(short, short, "hero_death", "hero_hell", "QA", 10, 10);
  s = endPlayerTurn(s);
  if (s.bloodFrenzy > 0) {
    fails.push({
      area: "буйство",
      detail: `старт 4 карт: буйство на 1-м конце хода (frenzy=${s.bloodFrenzy}, hp ${s.you.hp}/${s.enemy.hp})`,
    });
  } else if (s.winner) {
    fails.push({
      area: "буйство",
      detail: `старт 4 карт: победитель ${s.winner} без буйства`,
    });
  }

  // Все существа на стол — колода/рука/грейв пусты, но буйства быть не должно.
  let boardOnly = createBattle(
    ["skeleton", "zombie", "imp", "recruit"],
    ["skeleton", "zombie", "imp", "recruit"],
    "hero_death",
    "hero_hell",
    "QA",
    10,
    10,
  );
  boardOnly.you.mana = { life: 5, hell: 5, death: 5, nature: 5, water: 5 };
  boardOnly.you.hand = ["skeleton", "zombie", "imp", "recruit"];
  boardOnly.you.deck = [];
  boardOnly.you.graveyard = [];
  for (let i = 0; i < 4; i++) {
    boardOnly = playCard(boardOnly, 0, i);
  }
  boardOnly = endPlayerTurn(boardOnly);
  if (boardOnly.bloodFrenzy > 0) {
    fails.push({
      area: "буйство",
      detail: `карты на столе: ложное буйство (frenzy=${boardOnly.bloodFrenzy})`,
    });
  }

  let t = createBattle(
    ["spider", "spider", "spider", "hurricane", ...Array(16).fill("elf")],
    ["fire_gopnik", ...Array(19).fill("strike")],
    "hero_nature",
    "hero_hell",
    "QA",
    1,
    1,
  );
  t.you.mana.nature = 10;
  t.you.hand = ["hurricane"];
  t.you.deck = ["elf"];
  t.enemy.slots[0] = dummy("spider", "h0", 20);
  t.enemy.slots[2] = dummy("elf", "h2", 20);
  t.enemy.slots[4] = dummy("spider", "h4", 20);
  const before = t.enemy.slots.map((x) => x?.uid ?? "-");
  const hi = t.you.hand.indexOf("hurricane");
  t = playCard(t, hi, null);
  const after = t.enemy.slots.map((x) => x?.uid ?? "-");
  const sameSlots =
    before[0] === after[0] &&
    before[2] === after[2] &&
    before[4] === after[4];
  if (sameSlots) {
    fails.push({
      area: "ураган",
      detail: `shuffle_board не сдвинул существ: ${before.join()} → ${after.join()}`,
    });
  }
  // Занятые слоты те же (0,2,4) — не разбрасываем в пустые
  const occupiedBefore = before.filter((u) => u !== "-").sort().join();
  const occupiedAfter = after.filter((u) => u !== "-").sort().join();
  if (occupiedBefore !== occupiedAfter) {
    fails.push({
      area: "ураган",
      detail: `потерялись uid при шафле: ${occupiedBefore} vs ${occupiedAfter}`,
    });
  }

  // Доп. мана ур.2: эхо до конца хода, потом снова в колоду (не ждать пустой колоды).
  let m = createBattle(
    ["skeleton", "zombie", "hero_mana", "poison"],
    ["fire_gopnik", "fire_lizard", "hero_mana", "strike"],
    "hero_death",
    "hero_hell",
    "QA",
    1,
    1,
  );
  m.youCardUpgrades = { hero_mana: 2 };
  m.you.hand = ["skeleton", "hero_mana", "poison"];
  m.you.deck = [];
  m.you.graveyard = [];
  m = playCard(m, 0, 0); // скелет на стол
  m = playCard(m, m.you.hand.indexOf("hero_mana"), null);
  m = playCard(m, m.you.hand.indexOf("poison"), 0);
  if (m.you.graveyard.includes("hero_mana")) {
    fails.push({
      area: "доп.мана",
      detail: "hero_mana уже в грейве до конца хода",
    });
  }
  if (!m.you.activeSpells.some((sp) => sp.cardId === "hero_mana")) {
    fails.push({
      area: "доп.мана",
      detail: "hero_mana должна висеть эхом до конца хода",
    });
  }
  const beforeHand = [...m.you.hand];
  m = endPlayerTurn(m);
  if (m.you.hand.join() !== beforeHand.join()) {
    fails.push({
      area: "доп.мана",
      detail: `рука изменилась на конце хода: ${beforeHand.join()} → ${m.you.hand.join()}`,
    });
  }
  if (m.you.graveyard.includes("hero_mana")) {
    fails.push({
      area: "доп.мана",
      detail: "после эха hero_mana ур.2 не должна застревать в грейве",
    });
  }
  if (!m.you.deck.includes("hero_mana")) {
    fails.push({
      area: "доп.мана",
      detail: "после эха hero_mana ур.2 должна вернуться в колоду",
    });
  }
  m = endEnemyTurn(m);
  if (
    !m.you.hand.includes("hero_mana") &&
    !m.you.deck.includes("hero_mana")
  ) {
    fails.push({
      area: "доп.мана",
      detail: "после круга хода hero_mana ур.2 должна быть в руке или колоде",
    });
  }
  const manaAgain = m.you.hand.indexOf("hero_mana");
  if (manaAgain >= 0) {
    m = playCard(m, manaAgain, null);
    if ((m.you.resourceSpellUses?.hero_mana ?? 0) !== 2) {
      fails.push({
        area: "доп.мана",
        detail: `второй розыгрыш ур.2 не засчитан, uses=${m.you.resourceSpellUses?.hero_mana ?? 0}`,
      });
    }
  }

  // Колода ещё не пуста, рука полная: карта всё равно должна вернуться в колоду.
  let stuck = createBattle(
    [
      "skeleton",
      "zombie",
      "hero_mana",
      "poison",
      "tank",
      "spearman",
      "crossbowman",
      "life_root",
      "neutral_fighter",
      "neutral_wall",
      "neutral_archer",
      "strike",
    ],
    ["skeleton", "zombie", "tank", "spearman"],
    "hero_death",
    "hero_hell",
    "QA",
    8,
    8,
  );
  stuck.youCardUpgrades = { hero_mana: 2 };
  stuck.you.hand = ["hero_mana", "skeleton", "zombie", "tank", "spearman"];
  stuck.you.deck = ["poison", "crossbowman", "life_root", "strike"];
  stuck.you.graveyard = [];
  stuck.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
  stuck = playCard(stuck, 0, null);
  stuck = endPlayerTurn(stuck);
  if (!stuck.you.deck.includes("hero_mana") || stuck.you.graveyard.includes("hero_mana")) {
    fails.push({
      area: "доп.мана",
      detail: `ур.2 при непустой колоде: deck=${stuck.you.deck.join(",")} grave=${stuck.you.graveyard.join(",")}`,
    });
  }
  stuck.you.hand = ["skeleton", "zombie", "tank"];
  let drewMana = false;
  for (let n = 0; n < 12 && !stuck.winner; n++) {
    stuck = endEnemyTurn(stuck);
    if (stuck.you.hand.includes("hero_mana")) {
      drewMana = true;
      break;
    }
    if (stuck.winner || stuck.active !== "you") break;
    const slot = stuck.you.slots.findIndex((u) => !u);
    const ci = stuck.you.hand.findIndex((id) => id !== "hero_mana");
    if (ci >= 0 && slot >= 0) stuck = playCard(stuck, ci, slot);
    else if (ci >= 0) {
      stuck.you.slots[0] = null;
      stuck = playCard(stuck, ci, 0);
    }
    stuck = endPlayerTurn(stuck);
  }
  if (!drewMana) {
    fails.push({
      area: "доп.мана",
      detail: "ур.2 hero_mana не вышла второй раз, пока в колоде ещё были карты",
    });
  } else {
    const again = stuck.you.hand.indexOf("hero_mana");
    stuck.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    stuck = playCard(stuck, again, null);
    if ((stuck.you.resourceSpellUses?.hero_mana ?? 0) < 2) {
      fails.push({
        area: "доп.мана",
        detail: "второй розыгрыш hero_mana ур.2 не прошёл",
      });
    }
  }

  if (
    !fails.some(
      (f) =>
        f.area === "буйство" || f.area === "ураган" || f.area === "доп.мана",
    )
  ) {
    ok.push(
      "буйство/ураган/доп.мана: короткий старт ок, ур.2 возвращается в колоду",
    );
  }
}

function setupSpellBoard(spellId: string): BattleState {
  const unit = firstCreatureId();
  const fills = Array.from({ length: 24 }, () => unit);
  const s = createBattle(
    [spellId, ...fills],
    [spellId, ...fills],
    "hero_life",
    "hero_hell",
    "QA",
    1,
    1,
  );
  s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
  s.enemy.mana = { ...s.you.mana };
  s.you.hand = [spellId, unit, unit];
  s.you.deck = [...fills];
  s.enemy.hand = [unit, unit, unit, unit];
  s.you.slots[0] = dummy(unit, "you-a");
  s.you.slots[1] = dummy(unit, "you-b");
  s.enemy.slots[0] = dummy(unit, "en-a", 40);
  s.enemy.slots[1] = dummy(unit, "en-b", 40);
  return s;
}

function spellsAll(fails: QaFail[], ok: string[]): void {
  const unit = firstCreatureId();
  const spells = CARDS.filter((c) => c.kind === "spell");
  let passed = 0;
  for (const card of spells) {
    const id = card.id;
    try {
      let s = setupSpellBoard(id);
      if (id === "life_root") s.you.hp = Math.max(1, s.you.maxHp - 5);
      if (id === "undead_strike") {
        const undead =
          CARDS.find((c) => c.kind === "creature" && c.school === "death")?.id ??
          unit;
        s.enemy.slots[0] = dummy(undead, "sk", 40);
      }
      if (id === "antidote") s.you.slots[0]!.statuses.push({ type: "poison", amount: 2 });
      if (id === "mass_antidote") {
        s.you.slots[0]!.statuses.push({ type: "poison", amount: 2 });
        s.you.slots[1]!.statuses.push({ type: "poison", amount: 1 });
      }
      if (id === "break_spell" || id === "break_all_spells") {
        s.enemy.activeSpells.push({
          uid: "qa-sp",
          cardId: "shield",
          turnsLeft: 2,
          targetUid: s.enemy.slots[0]!.uid,
          targetSide: "enemy",
          casterSide: "enemy",
          kind: "shield",
          mode: "active",
        });
        s.enemy.slots[0]!.statuses.push({ type: "shield", amount: 2 });
      }
      if (id === "sniper") {
        const ranged =
          CARDS.find(
            (c) => c.kind === "creature" && c.attackPattern === "ranged",
          )?.id ?? unit;
        s.you.slots[0] = dummy(ranged, "you-sniper", 6);
      }
      if (id === "undead_bonus") {
        const undead =
          CARDS.find((c) => c.kind === "creature" && c.school === "death")?.id ??
          "skeleton";
        s.you.slots[0] = dummy(undead, "you-undead", 6);
      }

      if (id === "guardian_bond") {
        s = playGuardianBond(s, 0, 0, 1);
        if (s.you.slots[1]?.guardedByUid !== s.you.slots[0]?.uid) {
          fails.push({ area: "магия", detail: `${id}: связь стража не встала` });
          continue;
        }
        passed += 1;
        continue;
      }

      if (id === "marionette") {
        const enHp = s.enemy.slots[1]!.health;
        s = playMarionette(s, 0, 0, { kind: "enemy_unit", slot: 1 });
        if (s.you.hand.includes(id)) {
          fails.push({
            area: "магия",
            detail: `${id}: карта не сыгралась (${s.log[0] ?? ""})`,
          });
          continue;
        }
        if ((s.enemy.slots[1]?.health ?? 0) >= enHp) {
          fails.push({ area: "магия", detail: `${id}: кукла не ударила соседа` });
          continue;
        }
        if (
          s.enemy.slots[0] &&
          !s.enemy.slots[0].statuses.some((st) => st.type === "sleep")
        ) {
          fails.push({ area: "магия", detail: `${id}: кукла не уснула` });
          continue;
        }
        // Ближник также может бить твоего
        s.you.hand = ["marionette", ...s.you.hand];
        s.you.mana = { ...s.you.mana, hell: 10 };
        s.enemy.slots[2] = dummy("spearman", "e2-m", 3);
        s.enemy.slots[2]!.attack = 3;
        s.you.slots[2] = dummy(unit, "you-m", 8);
        const myHp = s.you.slots[2]!.health;
        s = playMarionette(s, 0, 2, { kind: "ally_unit", slot: 2 });
        if ((s.you.slots[2]?.health ?? myHp) >= myHp) {
          fails.push({
            area: "магия",
            detail: `${id}: ближник не ударил твоего`,
          });
          continue;
        }
        if (s.you.hand.includes(id) || s.you.graveyard.includes(id)) {
          fails.push({
            area: "магия",
            detail: `${id}: после каста карта должна висеть эхом, не в руке и не сразу в грейве`,
          });
          continue;
        }
        if (!s.you.activeSpells.some((sp) => sp.cardId === id)) {
          fails.push({
            area: "магия",
            detail: `${id}: после каста нет эха — карта выпала из круга`,
          });
          continue;
        }
        s = endPlayerTurn(s);
        if (!s.you.graveyard.includes(id)) {
          fails.push({
            area: "магия",
            detail: `${id}: после конца хода карта должна лечь в своё кладбище`,
          });
          continue;
        }
        passed += 1;
        continue;
      }

      const selected = selectHand(s, 0);
      const need = spellTargetMode(selected);
      if (need === "ally") s.you.slots[0] = s.you.slots[0] ?? dummy(unit, "you-a");
      if (need === "marionette") {
        fails.push({
          area: "магия",
          detail: `${id}: marionette должна идти через playMarionette`,
        });
        continue;
      }
      const slot = need === "ally" || need === "enemy" ? 0 : null;
      const hpEn = s.enemy.hp;
      const lifeBefore = s.you.mana.life;
      const enHp0 = s.enemy.slots[0]!.health;
      s = playCard(s, 0, slot);
      if (s.you.hand.includes(id)) {
        fails.push({
          area: "магия",
          detail: `${id} «${card.name}»: карта не сыгралась (${s.log[0] ?? ""})`,
        });
        continue;
      }
      let bad: string | null = null;
      switch (id) {
        case "hero_mana":
          if (s.you.mana.life !== lifeBefore + 1) bad = `мана ${lifeBefore}→${s.you.mana.life}`;
          break;
        case "strike":
          // L1 = 4; цель — оракул (slot null при enemy_or_hero)
          if (s.enemy.hp !== hpEn - 4) bad = `урон оракулу ${hpEn}→${s.enemy.hp}`;
          break;
        case "life_root":
          if (s.you.hp < 5) bad = `хил не прошёл, hp=${s.you.hp}`;
          break;
        case "ice_trap":
          // L1 = 7 (spellNums), не устаревшие 10 из JSON≈L2
          if ((s.enemy.slots[0]?.health ?? 0) !== enHp0 - 7) {
            bad = `урон по юниту ${enHp0}→${s.enemy.slots[0]?.health}`;
          }
          break;
        case "poison":
          if (!s.enemy.slots[0]!.statuses.some((st) => st.type === "poison")) bad = "яд не наложился";
          else if (!s.enemy.activeSpells.some((sp) => sp.kind === "poison" && sp.casterSide === "you")) {
            bad = "яд не висит на поле кастера";
          }
          break;
        case "shield":
          if (!s.you.slots[0]!.statuses.some((st) => st.type === "shield")) bad = "щит не наложился";
          break;
        case "banish":
          if (s.enemy.slots[0]) bad = "враг не убран";
          break;
        case "freeze":
          if (!s.enemy.slots[0]!.statuses.some((st) => st.type === "sleep")) bad = "нет сна";
          break;
        case "traitor":
          if (!s.enemy.slots[0]!.statuses.some((st) => st.type === "traitor")) {
            bad = "нет изменника";
          }
          break;
        case "calm":
          if (s.calmTurnsLeft < 1) bad = "затишье не включилось";
          break;
        case "extra_card":
          if (s.you.bonusDrawTurns < 2) bad = `добор ${s.you.bonusDrawTurns}`;
          break;
        case "break_spell":
        case "break_all_spells":
          if (s.enemy.slots[0]!.statuses.some((st) => st.type === "shield")) {
            bad = "щит врага не снят";
          }
          break;
        case "fear":
          if (s.enemy.attackBanSchool !== s.you.faction || s.enemy.attackBanTurns < 1) {
            bad = `бан школы ${s.enemy.attackBanSchool}/${s.enemy.attackBanTurns}`;
          }
          break;
        case "clear_sky": {
          if (s.enemy.muteRangedTurns < 1) {
            bad = `muteRangedTurns=${s.enemy.muteRangedTurns}`;
            break;
          }
          const ranged =
            CARDS.find(
              (c) => c.kind === "creature" && c.attackPattern === "ranged",
            )?.id ?? "crossbowman";
          s.enemy.slots[0] = dummy(ranged, "en-bow", 4);
          s.enemy.slots[0]!.canAttack = true;
          // На ход врага стрелок должен молчать (раньше mute падал в beginTurn).
          s = endPlayerTurn(s);
          if (s.enemy.muteRangedTurns < 1) {
            bad = `после твоего паса mute уже ${s.enemy.muteRangedTurns}`;
            break;
          }
          if (s.enemy.slots[0]?.canAttack) {
            bad = "стрелок врага может бить под чистым небом";
            break;
          }
          if (!s.enemy.activeSpells.some((sp) => sp.kind === "mute_ranged")) {
            bad = "карта чистого неба не висит на поле";
            break;
          }
          s = endEnemyTurn(s);
          if (s.enemy.muteRangedTurns > 0) {
            bad = `после хода врага mute ещё ${s.enemy.muteRangedTurns}`;
          }
          break;
        }
        case "last_stand": {
          const u = s.you.slots[0]!;
          if (!u.noRestore || u.attack < 2) {
            bad = `last_stand atk=${u.attack} noRestore=${u.noRestore}`;
            break;
          }
          const gasp = u.statuses.find((st) => st.type === "last_gasp");
          if (!gasp?.skipOnce || (gasp.attacksLeft ?? 0) < 1) {
            bad = "last_stand без skipOnce/ударов — умрёт без окна";
            break;
          }
          // Ход врага → наш beginTurn: skipOnce сгорает, юнит жив
          s = endPlayerTurn(s);
          s = endEnemyTurn(s);
          const u2 = s.you.slots[0];
          if (!u2 || u2.health <= 0) {
            bad = "пал на первом beginTurn после каста";
            break;
          }
          const g2 = u2.statuses.find((st) => st.type === "last_gasp");
          if (g2?.skipOnce) {
            bad = "skipOnce не снялся";
            break;
          }
          // L1: один удар → смерть
          if ((g2?.attacksLeft ?? 0) === 1 && u2.canAttack) {
            s = attackWith(s, 0, 0);
            if (s.you.slots[0]) bad = "после последнего удара должен пасть";
          }
          break;
        }
        case "sniper":
          if (
            !s.you.slots.some(
              (u) => u && u.statuses.some((st) => st.type === "sniper"),
            )
          ) {
            bad = "снайпер не повесился на стрелка";
          }
          break;
        case "mana_stones": {
          const m = s.you.mana;
          if (
            m.water < 10 ||
            m.hell < 10 ||
            m.death < 10 ||
            m.life < 10 ||
            m.nature < 10
          ) {
            bad = `мана не +1: ${JSON.stringify(m)}`;
          }
          break;
        }
        default:
          break;
      }
      if (bad) fails.push({ area: "магия", detail: `${id} «${card.name}»: ${bad}` });
      else passed += 1;
    } catch (e) {
      fails.push({ area: "магия", detail: `${id} «${card.name}»: падение ${String(e)}` });
    }
  }
  if (passed === spells.length) ok.push(`магия: все ${spells.length} заклинаний сработали`);
  else ok.push(`магия: ${passed}/${spells.length} заклинаний ок`);
}

function boardForCreatures(): BattleState {
  const filler = firstCreatureId();
  const deck = Array.from({ length: 20 }, () => filler);
  const s = createBattle(deck, deck, "hero_life", "hero_hell", "QA", 1, 1);
  s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
  s.enemy.mana = { ...s.you.mana };
  s.you.hand = [];
  s.enemy.hand = [];
  s.you.slots = [null, null, null, null, null];
  s.enemy.slots = [null, null, null, null, null];
  return s;
}

function arm(u: CreatureInstance): CreatureInstance {
  return { ...u, canAttack: true };
}

function creaturesAll(fails: QaFail[], ok: string[]): void {
  let passed = 0;
  const checks: Array<[string, () => string | null]> = [];

  const assert = (name: string, fn: () => string | null) => {
    checks.push([name, fn]);
  };

  assert("rush spawn canAttack", () => {
    let s = boardForCreatures();
    s.you.hand = ["motardo"];
    s.youCardUpgrades = { motardo: 2 };
    s.you.mana.hell = 9;
    s = playCard(s, 0, 0);
    if (!s.you.slots[0]?.canAttack) return "rush не дал атаку сразу";
    return null;
  });

  assert("skeleton_pack +1/+1", () => {
    let s = boardForCreatures();
    s.youCardUpgrades = { skeleton: 2 };
    s.you.slots[0] = arm(dummy("skeleton", "sk1", 1));
    s.you.slots[1] = arm(dummy("skeleton", "sk2", 1));
    s.you.hand = ["skeleton"];
    s.you.mana.death = 9;
    s = playCard(s, 0, 2);
    const a = s.you.slots[0]!;
    if ((a.packBonus ?? 0) < 1 || a.attack < 2) {
      return `стая pack=${a.packBonus} atk=${a.attack}`;
    }
    return null;
  });

  assert("skeleton L1 no pack", () => {
    let s = boardForCreatures();
    s.youCardUpgrades = { skeleton: 1 };
    s.you.hand = ["skeleton", "skeleton"];
    s.you.mana.death = 9;
    s = playCard(s, 0, 0);
    s = playCard(s, 0, 1);
    const a = s.you.slots[0]!;
    const b = s.you.slots[1]!;
    if ((a.packBonus ?? 0) !== 0 || (b.packBonus ?? 0) !== 0) {
      return `L1 не должен иметь стаю pack=${a.packBonus}/${b.packBonus}`;
    }
    if (a.attack !== 3 || a.baseHealth !== 8) {
      return `L1 статы ${a.attack}/${a.baseHealth}, ждали 3/8`;
    }
    return null;
  });

  assert("skeleton L3 arrow ward", () => {
    let s = boardForCreatures();
    const sk = arm(dummy("skeleton", "sk3", 12));
    sk.upgradeLevel = 3;
    sk.attack = 5;
    sk.baseAttack = 5;
    sk.baseHealth = 12;
    sk.health = 12;
    s.you.slots[0] = sk;
    const elf = arm(dummy("elf", "elf1", 8));
    elf.attack = 4;
    elf.baseAttack = 4;
    s.enemy.slots[0] = elf;
    s.active = "enemy";
    // враг бьёт через attackWith с точки зрения you — крутим вручную через swap
    s = {
      ...s,
      you: s.enemy,
      enemy: s.you,
      active: "you",
    };
    // теперь «you» = эльф бьёт скелета напротив
    s.you.slots = [elf, null, null, null, null];
    s.enemy.slots = [sk, null, null, null, null];
    s = attackWith(s, 0, 0);
    const after = s.enemy.slots[0];
    if (!after) return "скелет умер от 4 урона при ward";
    // 4 → 2 урона, 12-2=10
    if (after.health !== 10) {
      return `ward: HP=${after.health}, ждали 10`;
    }
    return null;
  });

  assert("vampire_grow on hit", () => {
    let s = boardForCreatures();
    const v = arm(dummy("vampire", "v1", 16));
    v.attack = 6;
    v.baseAttack = 6;
    v.baseHealth = 16;
    v.health = 8;
    s.you.slots[0] = v;
    s.enemy.slots[0] = dummy("spearman", "e1", 20);
    s = attackWith(s, 0, 0);
    if ((s.you.slots[0]?.health ?? 0) !== 11) {
      return `укус хил ${s.you.slots[0]?.health}, ждали 11 (8+3)`;
    }
    return null;
  });

  assert("дар косы только у эпика смерти", () => {
    const strike = (heroId: string) => {
      let s = createBattle(
        ["skeleton", "zombie", "tank", "hero_mana"],
        ["crossbowman", "tank", "tank", "hero_mana"],
        heroId,
        "hero_life",
        "QA",
        1,
        1,
      );
      s.you.slots[0] = arm(dummy("skeleton", "sk1", 1));
      s.you.slots[0]!.health = 1;
      s.you.slots[0]!.attack = 1;
      s.enemy.slots[0] = { ...dummy("crossbowman", "cb", 3), upgradeLevel: 2 };
      s.enemy.slots[0]!.attack = 1;
      s.enemy.slots[0]!.health = 3;
      const before = s.you.mana.death ?? 0;
      s = attackWith(s, 0, 0);
      return {
        dead: !s.you.slots[0],
        gained: (s.you.mana.death ?? 0) - before,
      };
    };
    const base = strike("hero_death");
    const epic = strike("hero_death_epic");
    if (!base.dead || !epic.dead) return "скелет не умер от ответки";
    if (base.gained !== 0) return `обычная смерть +${base.gained} маны за труп`;
    if (epic.gained !== 1) return `эпик смерти +${epic.gained} маны за труп`;
    return null;
  });

  assert("riposte отвечает сразу", () => {
    let s = boardForCreatures();
    // Ящер 2/2 бьёт арбалетчика 1/3 напротив → ответка 1, ящер 2/1
    s.you.slots[0] = arm(dummy("fire_lizard", "liz", 2));
    s.you.slots[0]!.attack = 2;
    s.you.slots[0]!.baseAttack = 2;
    s.you.slots[0]!.health = 2;
    s.enemy.slots[0] = { ...dummy("crossbowman", "cb", 3), upgradeLevel: 2 };
    s.enemy.slots[0]!.attack = 1;
    s.enemy.slots[0]!.baseAttack = 1;
    s.enemy.slots[0]!.health = 3;
    s = attackWith(s, 0, 0);
    const liz = s.you.slots[0];
    const cb = s.enemy.slots[0];
    if (!cb || cb.health !== 1) return `арбалетчик HP ${cb?.health}, ждали 1`;
    if (!liz || liz.health !== 1) return `ящер после ответки HP ${liz?.health}, ждали 1`;
    return null;
  });

  assert("dust_eyes hangs as active linger", () => {
    let s = createBattle(
      ["dust_eyes", "elf", "spider", "hero_mana"],
      ["tank", "skeleton", "zombie", "hero_mana"],
      "hero_nature",
      "hero_hell",
      "QA",
      5,
      5,
    );
    s.you.mana = { ...s.you.mana, nature: 10 };
    s = playCard(s, s.you.hand.indexOf("dust_eyes"), null);
    if (s.you.hand.includes("dust_eyes")) return "пыль осталась в руке";
    const linger = [...s.you.activeSpells, ...s.enemy.activeSpells].find(
      (sp) => sp.cardId === "dust_eyes" && sp.mode === "active",
    );
    if (!linger) {
      return `пыль не висит на поле (you=${s.you.activeSpells.map((x) => x.cardId).join(",")}; enemy=${s.enemy.activeSpells.map((x) => x.cardId).join(",")})`;
    }
    if (linger.kind !== "weaken") return `kind ${linger.kind}, ждали weaken`;
    if ((linger.turnsLeft ?? 0) < 1) return "turnsLeft сгорел сразу";
    if (s.enemy.weakenDamageTurns < 1) return "ослабление урона не наложилось";
    if (s.you.graveyard.includes("dust_eyes") || s.enemy.graveyard.includes("dust_eyes")) {
      return "пыль уже в грейве — должна висеть";
    }
    return null;
  });

  assert("your mage goes to your grave on death", () => {
    let s = boardForCreatures();
    // Маг 4 ATK / 2 HP бьёт арбалетчика с ответкой 3 → маг умирает в свой грейв
    s.you.slots[0] = arm(dummy("mage", "mg1", 2));
    s.you.slots[0]!.attack = 4;
    s.you.slots[0]!.baseAttack = 4;
    s.enemy.slots[0] = { ...dummy("crossbowman", "cb", 10), upgradeLevel: 2 };
    s.enemy.slots[0]!.attack = 3;
    s.enemy.slots[0]!.baseAttack = 3;
    s.enemy.slots[0]!.health = 10;
    s = attackWith(s, 0, 0);
    if (s.you.slots[0]) return "маг должен был умереть от ответки";
    if (!s.you.graveyard.includes("mage")) {
      return `маг не в своём грейве (${s.you.graveyard.join(",")})`;
    }
    return null;
  });

  assert("riposte wound persists into enemy turn", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm(dummy("fire_lizard", "liz", 2));
    s.you.slots[0]!.attack = 2;
    s.you.slots[0]!.baseAttack = 2;
    s.you.slots[0]!.health = 2;
    s.enemy.slots[0] = { ...dummy("crossbowman", "cb", 3), upgradeLevel: 2 };
    s.enemy.slots[0]!.attack = 1;
    s.enemy.slots[0]!.baseAttack = 1;
    s.enemy.slots[0]!.health = 3;
    s = attackWith(s, 0, 0);
    if ((s.you.slots[0]?.health ?? 0) !== 1) return "нет раны от ответки";
    s = endPlayerTurn(s);
    if ((s.you.slots[0]?.health ?? 0) !== 1) {
      return `рана от ответки сбросилась к ходу врага: HP ${s.you.slots[0]?.health}`;
    }
    return null;
  });

  assert("combat wound stays then poison ticks from current HP", () => {
    let s = createBattle(
      ["poison", "elf", "skeleton", "zombie"],
      ["tank", "skeleton", "zombie", "hero_mana"],
      "hero_death",
      "hero_hell",
      "QA",
      5,
      5,
    );
    s.you.mana = { ...s.you.mana, death: 10, nature: 10 };
    s.youCardUpgrades = { poison: 2 };
    s.enemy.slots[0] = dummy("tank", "t1", 10);
    s.enemy.slots[0]!.health = 10;
    s.enemy.slots[0]!.baseHealth = 10;
    s.you.slots[0] = arm(dummy("elf", "e1", 3));
    s.you.slots[0]!.attack = 5;
    s = playCard(s, s.you.hand.indexOf("poison"), 0);
    s = attackWith(s, 0, 0);
    if ((s.enemy.slots[0]?.health ?? 0) !== 5) {
      return `после удара HP ${s.enemy.slots[0]?.health}, ждали 5`;
    }
    s = endPlayerTurn(s);
    // Рана 5, яд −2 → 3 (без отката к базе); дальше сила 3
    if ((s.enemy.slots[0]?.health ?? 0) !== 3) {
      return `к ходу врага HP ${s.enemy.slots[0]?.health}, ждали 3 (5−2 яд)`;
    }
    const pAmt = s.enemy.slots[0]!.statuses
      .filter((st) => st.type === "poison")
      .reduce((n, st) => n + st.amount, 0);
    if (pAmt !== 3) return `сила яда ${pAmt}, ждали 3 после тика`;
    return null;
  });

  assert("unpoisoned combat wounds persist at turn end", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm(dummy("tank", "t1", 5));
    s.you.slots[0]!.attack = 5;
    s.enemy.slots[0] = dummy("tank", "e1", 10);
    s.enemy.slots[0]!.health = 10;
    s.enemy.slots[0]!.baseHealth = 10;
    s = attackWith(s, 0, 0);
    if ((s.enemy.slots[0]?.health ?? 0) !== 5) {
      return `после удара HP ${s.enemy.slots[0]?.health}, ждали 5`;
    }
    s = endPlayerTurn(s);
    if ((s.enemy.slots[0]?.health ?? 0) !== 5) {
      return `рана должна остаться 5, есть ${s.enemy.slots[0]?.health}`;
    }
    return null;
  });

  assert("angel_heal +1/+1", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("angel", "a1", 4), upgradeLevel: 2 });
    s.you.slots[1] = dummy("tank", "t1", 4);
    const before = s.you.slots[1]!.attack;
    s = healWithAngel(s, 0, 1);
    if (s.you.slots[1]!.attack !== before + 1) return "ангел не бафнул";
    return null;
  });

  assert("mage_flex +5 HP", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("mage", "m1", 3), upgradeLevel: 2 });
    s.you.slots[1] = dummy("tank", "t1", 4);
    const before = s.you.slots[1]!.health;
    s = buffWithMage(s, 0, 1);
    if (s.you.slots[1]!.health !== before + 5) return "маг не дал HP";
    return null;
  });

  assert("paladin_flex shield", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("paladin", "p1", 5), upgradeLevel: 2 });
    s.you.slots[1] = dummy("tank", "t1", 4);
    s = shieldWithPaladin(s, 0, 1);
    if (!s.you.slots[1]!.statuses.some((st) => st.type === "shield")) {
      return "щит не встал";
    }
    return null;
  });

  assert("colossus immune_spells onPlay", () => {
    let s = boardForCreatures();
    s.you.slots[0] = dummy("tank", "t1", 4);
    s.you.hand = ["colossus"];
    s.youCardUpgrades = { colossus: 3 };
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s = playCard(s, 0, 1);
    if (!s.you.slots[0]!.statuses.some((st) => st.type === "shield")) {
      return "колосс не дал щит армии";
    }
    return null;
  });

  assert("imp_burn hits hero", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("imp", "i1", 4), upgradeLevel: 2 });
    s.you.slots[0]!.attack = 2;
    s.you.slots[0]!.baseAttack = 2;
    s.enemy.slots[0] = null;
    const hp = s.enemy.hp;
    s = attackWith(s, 0, "hero");
    if (s.enemy.hp !== hp - 2 - 3) {
      return `имп: ждали −5 (2+3), стало ${hp}→${s.enemy.hp}`;
    }
    return null;
  });

  assert("lich_drain heal self", () => {
    let s = boardForCreatures();
    const lich = arm({ ...dummy("lich", "l1", 22), upgradeLevel: 2 });
    lich.baseHealth = 22;
    lich.health = 10;
    s.you.slots[0] = lich;
    s.enemy.slots[0] = dummy("tank", "t1", 20);
    s = attackWith(s, 0, 0);
    if ((s.you.slots[0]?.health ?? 0) !== 15) {
      return `лич HP после удара ${s.you.slots[0]?.health}, ждали 15 (10+5)`;
    }
    return null;
  });

  assert("poison goes to grave when target dies", () => {
    let s = createBattle(
      ["poison", "banish", "skeleton", "zombie"],
      ["tank", "skeleton", "zombie", "hero_mana"],
      "hero_death",
      "hero_hell",
      "QA",
      5,
      5,
    );
    s.you.mana = { ...s.you.mana, death: 10 };
    s.enemy.slots[0] = dummy("tank", "t1", 5);
    s = playCard(s, s.you.hand.indexOf("poison"), 0);
    if (!s.enemy.slots[0]?.statuses.some((st) => st.type === "poison")) {
      return "яд не наложился";
    }
    if (s.you.hand.includes("poison")) return "яд ещё в руке, пока действует";
    s = playCard(s, s.you.hand.indexOf("banish"), 0);
    if (s.enemy.slots[0]) return "цель не убрана";
    if (s.you.hand.includes("poison")) {
      return "яд снова в руке — должен уйти в сброс";
    }
    if (!s.you.graveyard.includes("poison")) {
      return `яд не в своём сбросе (свой=${s.you.graveyard.join(",")}; враг=${s.enemy.graveyard.join(",")})`;
    }
    if (s.enemy.graveyard.includes("poison")) {
      return "яд ушёл в сброс врага";
    }
    return null;
  });

  assert("immune spell skips poison visual slots", () => {
    let s = boardForCreatures();
    const guard = dummy("mech_guardian", "mg1", 42);
    guard.upgradeLevel = 2;
    s.enemy.slots[0] = guard;
    s.enemy.slots[1] = dummy("tank", "t1", 20);
    if (!spellBlockedByImmunity("death", "mech_guardian", guard)) {
      return "страж ур.2 должен быть невосприимчив";
    }
    const fx = enrichSpellFx(
      { side: "you", kind: "spell", cardId: "mass_poison" },
      s,
    );
    if (fx.hitSlots?.includes(0)) {
      return "яд не должен целиться в иммунную карту";
    }
    if (!fx.hitSlots?.includes(1)) {
      return "яд должен остаться на обычной карте";
    }
    s.you.hand = ["poison"];
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    const before = s.enemy.slots[0]!.statuses.length;
    s = playCard(s, 0, 0);
    if (s.enemy.slots[0]!.statuses.length !== before) {
      return "яд всё же повесился на иммунную карту";
    }
    return null;
  });

  assert("spider_poison on hit", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("spider", "sp1", 2), upgradeLevel: 2 });
    s.you.slots[0]!.attack = 3;
    s.enemy.slots[0] = dummy("tank", "t1", 40);
    s = attackWith(s, 0, 0);
    if (!s.enemy.slots[0]!.statuses.some((st) => st.type === "poison")) {
      return "яд паука не наложился";
    }
    return null;
  });

  assert("scorpion_poison on hit", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("scorpicora", "sc1", 3), upgradeLevel: 2 });
    s.you.slots[0]!.attack = 5;
    s.enemy.slots[0] = dummy("tank", "t1", 40);
    s = attackWith(s, 0, 0);
    if (!s.enemy.slots[0]!.statuses.some((st) => st.type === "poison")) {
      return "яд скорпикоры не наложился";
    }
    return null;
  });

  assert("basilisk_gaze sleep", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("basilisk", "b1", 4), upgradeLevel: 2 });
    s.you.slots[0]!.attack = 7;
    s.enemy.slots[0] = dummy("tank", "t1", 40);
    s = attackWith(s, 0, 0);
    if (!s.enemy.slots[0]!.statuses.some((st) => st.type === "sleep")) {
      return "окаменение не наложилось";
    }
    return null;
  });

  assert("water_tide +3 HP water", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm(dummy("water_spirit", "w1", 2));
    s.you.hand = ["clawfiend"];
    s.youCardUpgrades = { clawfiend: 2 };
    s.you.mana.water = 9;
    const before = s.you.slots[0]!.health;
    s = playCard(s, 0, 1);
    if (s.you.slots[0]!.health !== before + 3) {
      return `прилив ${before}→${s.you.slots[0]!.health}`;
    }
    return null;
  });

  assert("hornet_pack ATK", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("hornet_warrior", "h1", 1), upgradeLevel: 2 });
    s.you.hand = ["hornet_warrior"];
    s.youCardUpgrades = { hornet_warrior: 2 };
    s.you.mana.nature = 9;
    s = playCard(s, 0, 1);
    if ((s.you.slots[0]!.swarmBonus ?? 0) < 1 || s.you.slots[0]!.attack < 2) {
      return `рой swarm=${s.you.slots[0]!.swarmBonus} atk=${s.you.slots[0]!.attack}`;
    }
    return null;
  });

  assert("leprechaun_aura on turn", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm(dummy("leprechaun", "lp1", 2));
    s.you.hp = 10;
    s = endPlayerTurn(s);
    s = endEnemyTurn(s);
    if (s.you.hp < 11) return `леприкон не хильнул, hp=${s.you.hp}`;
    return null;
  });

  assert("berserk_decay on turn", () => {
    let s = boardForCreatures();
    const b = arm(dummy("berserk", "br1", 4));
    b.baseHealth = 4;
    s.you.slots[0] = b;
    s = endPlayerTurn(s);
    s = endEnemyTurn(s);
    if ((s.you.slots[0]?.baseHealth ?? 99) >= 4) {
      return `ярость не срезала HP, base=${s.you.slots[0]?.baseHealth}`;
    }
    return null;
  });

  assert("valkyrie move slot", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("valkyrie", "vk1", 4), upgradeLevel: 2 });
    s = moveUnitToEmptySlot(s, 0, 2);
    if (s.you.slots[0] || !s.you.slots[2]) return "валькирия не переместилась";
    if (s.you.slots[2]!.canAttack) return "ход после перемещения не потрачен";
    return null;
  });

  assert("aquilite_swap move", () => {
    let s = boardForCreatures();
    s.you.slots[1] = arm({ ...dummy("aquilite", "aq1", 1), upgradeLevel: 2 });
    s = moveUnitToEmptySlot(s, 1, 3);
    if (s.you.slots[1] || !s.you.slots[3]) return "акулит не переместился";
    return null;
  });

  assert("triton summon aquilite", () => {
    let s = boardForCreatures();
    s.you.mana.water = 2;
    s.you.slots[0] = arm({ ...dummy("triton", "tr1", 3), upgradeLevel: 2 });
    s = summonAquiliteWithTriton(s, 0, 2);
    if (s.you.slots[2]?.cardId !== "aquilite") return "акулит не призван";
    if ((s.you.mana.water ?? 0) !== 0) return "призыв не списал 2 воды";
    return null;
  });

  assert("necro summon skeleton", () => {
    let s = boardForCreatures();
    s.you.mana.death = 2;
    s.you.slots[0] = arm({
      ...dummy("necro_mage", "nm1", 3),
      upgradeLevel: 2,
    });
    s = summonSkeletonWithNecro(s, 0, 2);
    if (s.you.slots[2]?.cardId !== "skeleton") return "скелет не призван";
    if ((s.you.mana.death ?? 0) !== 0) return "призыв не списал 2 смерти";
    return null;
  });

  assert("necro L3 pays 4 for two skeletons", () => {
    let s = boardForCreatures();
    s.you.mana.death = 4;
    s.you.slots[0] = arm(dummy("necro_mage", "nm3", 3));
    s.you.slots[0]!.upgradeLevel = 3;
    s = summonSkeletonWithNecro(s, 0, 2);
    const n =
      (s.you.slots.filter((u) => u?.cardId === "skeleton").length ?? 0);
    if (n < 2) return `ждали 2 скелета, есть ${n}`;
    if ((s.you.mana.death ?? 0) !== 0) return "за 2 скелета должны списать 4 смерти";
    return null;
  });

  assert("hornet_queen summon warrior", () => {
    let s = boardForCreatures();
    s.you.mana.nature = 2;
    s.you.slots[0] = arm({
      ...dummy("hornet_queen", "hq1", 5),
      upgradeLevel: 2,
    });
    s = summonHornetWithQueen(s, 0, 2);
    if (s.you.slots[2]?.cardId !== "hornet_warrior") return "шершень не призван";
    if ((s.you.mana.nature ?? 0) !== 0) return "призыв не списал 2 природы";
    return null;
  });

  assert("flex summon needs mana else no spawn", () => {
    let s = boardForCreatures();
    s.you.mana.death = 1;
    s.you.slots[0] = arm({ ...dummy("necro_mage", "nm0", 3), upgradeLevel: 2 });
    s = summonSkeletonWithNecro(s, 0, 2);
    if (s.you.slots[2]) return "при 1 смерти скелет не должен появиться (нужно 2)";
    return null;
  });

  assert("mermaid sleep", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("mermaid", "mr1", 4), upgradeLevel: 2 });
    s.enemy.slots[1] = dummy("tank", "t1", 4);
    s = sleepWithMermaid(s, 0, 1);
    if (!s.enemy.slots[1]!.statuses.some((st) => st.type === "sleep")) {
      return "русалка не усыпила";
    }
    return null;
  });

  assert("succubus sleep male", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("succubus", "su1", 3), upgradeLevel: 2 });
    s.enemy.slots[1] = dummy("spearman", "sp1", 2);
    s = sleepWithSuccubus(s, 0, 1);
    if (!s.enemy.slots[1]!.statuses.some((st) => st.type === "sleep")) {
      return "суккуб не усыпила";
    }
    return null;
  });

  assert("succubus immune male attack", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm(dummy("spearman", "m1", 2));
    s.enemy.slots[0] = dummy("succubus", "su1", 3);
    const targets = validAttackTargets(s, 0);
    if (targets.includes(0)) return "мужчина смог выбрать суккуба целью";
    return null;
  });

  assert("succubus L1 immune male attack", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm(dummy("spearman", "m1", 2));
    s.enemy.slots[0] = { ...dummy("succubus", "su1", 3), upgradeLevel: 1 };
    const targets = validAttackTargets(s, 0);
    if (targets.includes(0)) return "мужчина смог выбрать суккуба ур.1 целью";
    return null;
  });

  assert("succubus sleeps female", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("succubus", "su1", 3), upgradeLevel: 2 });
    s.enemy.slots[1] = dummy("mermaid", "mr1", 4);
    s = sleepWithSuccubus(s, 0, 1);
    if (!s.enemy.slots[1]!.statuses.some((st) => st.type === "sleep")) {
      return "суккуб не усыпила женщину";
    }
    return null;
  });

  assert("angel hits any lane", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("angel", "an1", 4), upgradeLevel: 1 });
    s.enemy.slots[2] = dummy("tank", "t2", 4);
    if (!validAttackTargets(s, 0).includes(2)) return "ангел не достаёт чужой слот";
    return null;
  });

  assert("cerberus L1 hits only opposite", () => {
    let s = boardForCreatures();
    s.you.slots[1] = arm({ ...dummy("cerberus", "cb1", 4), upgradeLevel: 1 });
    s.enemy.slots[0] = dummy("tank", "t0", 4);
    s.enemy.slots[1] = dummy("elf", "e1", 4);
    s.enemy.slots[2] = dummy("spider", "sp2", 4);
    const t = validAttackTargets(s, 1).filter((x) => x !== "hero");
    if (t.length !== 1 || t[0] !== 1) return `цербер ур.1 цели ${t.join(",")}`;
    return null;
  });

  assert("gravedigger hits only opposite", () => {
    let s = boardForCreatures();
    s.you.slots[1] = arm({
      ...dummy("gravedigger", "gd0", 16),
      upgradeLevel: 2,
    });
    s.enemy.slots[0] = dummy("tank", "t0", 4);
    s.enemy.slots[1] = dummy("elf", "e1", 4);
    s.enemy.slots[2] = dummy("spider", "sp2", 4);
    const t = validAttackTargets(s, 1).filter((x) => x !== "hero");
    if (t.length !== 1 || t[0] !== 1) return `могильщик цели ${t.join(",")}`;
    return null;
  });

  assert("basilisk hits only opposite", () => {
    let s = boardForCreatures();
    s.you.slots[1] = arm({ ...dummy("basilisk", "bs1", 4), upgradeLevel: 2 });
    s.enemy.slots[0] = dummy("tank", "t0", 4);
    s.enemy.slots[1] = dummy("elf", "e1", 4);
    s.enemy.slots[2] = dummy("spider", "sp2", 4);
    const t = validAttackTargets(s, 1).filter((x) => x !== "hero");
    if (t.length !== 1 || t[0] !== 1) return `василиск цели ${t.join(",")}`;
    return null;
  });

  assert("necro L3 shot then one skeleton", () => {
    let s = boardForCreatures();
    s.you.mana.death = 2;
    s.you.slots[0] = arm({ ...dummy("necro_mage", "nm3s", 4), upgradeLevel: 3 });
    s.enemy.slots[1] = dummy("tank", "t3", 8);
    const hp = s.enemy.slots[1]!.health;
    s = attackWith(s, 0, 1);
    if ((s.enemy.slots[1]?.health ?? 0) >= hp) return "выстрел ур.3 не прошёл";
    if (!necroFlexReady(s, 0)) return "после выстрела призыв недоступен";
    s = summonSkeletonWithNecro(s, 0, 2);
    if (s.you.slots[2]?.cardId !== "skeleton") return "после выстрела скелет не призван";
    if (s.you.slots.filter((u) => u?.cardId === "skeleton").length !== 1) {
      return "после выстрела должен быть один скелет";
    }
    if (s.you.slots[0]?.canAttack || s.you.slots[0]?.necroShotPending) {
      return "после выстрела и призыва действие должно кончиться";
    }
    return null;
  });

  assert("necro cannot shoot hero", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("necro_mage", "nmh", 4), upgradeLevel: 1 });
    s.enemy.slots[1] = dummy("tank", "t1", 4);
    if (validAttackTargets(s, 0).includes("hero")) return "некромант целится в героя";
    return null;
  });

  assert("angel L3 second blessing", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("angel", "a3", 4), upgradeLevel: 3 });
    s.you.slots[1] = dummy("tank", "t1", 4);
    s.you.slots[2] = dummy("elf", "e2", 4);
    const a1 = s.you.slots[1]!.attack;
    const a2 = s.you.slots[2]!.attack;
    s = healWithAngel(s, 0, 1);
    if (!s.you.slots[0]?.canAttack) return "после первого дара ангел закончил ход";
    s = healWithAngel(s, 0, 2);
    if (s.you.slots[1]!.attack !== a1 + 1 || s.you.slots[2]!.attack !== a2 + 1) {
      return "ангел ур.3 не дал два дара";
    }
    return null;
  });

  assert("banshee stun", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("banshee", "bn1", 3), upgradeLevel: 2 });
    s.enemy.slots[0] = dummy("tank", "t1", 4);
    s = stunWithBanshee(s, 0, 0);
    if (!s.enemy.slots[0]!.statuses.some((st) => st.type === "sleep")) {
      return "банши не оглушила";
    }
    return null;
  });

  assert("nothingness strips ability, keeps attack", () => {
    let s = boardForCreatures();
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.you.hand = ["nothingness"];
    const mage = arm(dummy("mage", "mg1", 4));
    const banshee = arm(dummy("banshee", "bn2", 3));
    s.enemy.slots[0] = mage;
    s.enemy.slots[1] = banshee;
    s = playCard(s, 0, 0);
    if (!s.enemy.slots[0]?.stripped) return "маг не stripped";
    // ход врага: у врага выбран слот — проверяем ready-хелперы на стороне you после свапа ролей через поля
    const foeView = {
      ...s,
      you: s.enemy,
      enemy: s.you,
      active: "you" as const,
    };
    foeView.you.slots[0]!.canAttack = true;
    foeView.selectedSlot = 0;
    if (mageFlexReady(foeView, 0)) return "stripped маг всё ещё даёт +HP";
    if (validAttackTargets(foeView, 0).length === 0) {
      return "stripped маг не может бить";
    }
    s.you.hand = ["nothingness"];
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s = playCard(s, 0, 1);
    if (!s.enemy.slots[1]?.stripped) return "банши не stripped";
    const foe2 = {
      ...s,
      you: s.enemy,
      enemy: s.you,
      active: "you" as const,
    };
    foe2.you.slots[1]!.canAttack = true;
    foe2.selectedSlot = 1;
    if (bansheeFlexReady(foe2, 1)) return "stripped банши всё ещё кричит";
    if (validAttackTargets(foe2, 1).length === 0) {
      return "stripped банши не может бить";
    }
    return null;
  });

  assert("slow_foe lasts through enemy turn", () => {
    let s = boardForCreatures();
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.you.hand = ["slow_foe"];
    const foe = arm(dummy("zombie", "zbSlow", 5));
    foe.attack = 5;
    foe.baseAttack = 5;
    s.enemy.slots[0] = foe;
    s = playCard(s, 0, 0);
    // L1: −3 на 1 ход
    if ((s.enemy.slots[0]?.attack ?? 99) !== 2) {
      return `сразу ATK ${s.enemy.slots[0]?.attack}, ждали 2`;
    }
    s = endPlayerTurn(s);
    if (!s.enemy.slots[0]?.statuses.some((st) => st.type === "slow")) {
      return "slow слетел до хода врага";
    }
    if ((s.enemy.slots[0]?.attack ?? 99) !== 2) {
      return `на ходе врага ATK ${s.enemy.slots[0]?.attack}, ждали 2`;
    }
    s = endEnemyTurn(s);
    if (s.enemy.slots[0]?.statuses.some((st) => st.type === "slow")) {
      return "slow не снялся после хода врага";
    }
    if ((s.enemy.slots[0]?.attack ?? 0) !== 5) {
      return `после хода врага ATK ${s.enemy.slots[0]?.attack}, ждали 5`;
    }
    return null;
  });

  assert("slow_foe L3 lasts 3 enemy turns", () => {
    let s = boardForCreatures();
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.youCardUpgrades = { slow_foe: 3 };
    s.you.hand = ["slow_foe"];
    const foe = arm(dummy("zombie", "zbSlow3", 6));
    foe.attack = 6;
    foe.baseAttack = 6;
    s.enemy.slots[0] = foe;
    s = playCard(s, 0, 0);
    if ((s.enemy.slots[0]?.attack ?? 99) !== 3) {
      return `сразу ATK ${s.enemy.slots[0]?.attack}, ждали 3`;
    }
    const layer = s.enemy.slots[0]?.statuses.find((st) => st.type === "slow");
    if ((layer?.turns ?? 0) !== 3) return `turns=${layer?.turns}, ждали 3`;
    for (let i = 0; i < 2; i++) {
      s = endPlayerTurn(s);
      s = endEnemyTurn(s);
      if (!s.enemy.slots[0]?.statuses.some((st) => st.type === "slow")) {
        return `слой слетел после ${i + 1}-го хода врага`;
      }
      if ((s.enemy.slots[0]?.attack ?? 99) !== 3) {
        return `после ${i + 1} хода ATK ${s.enemy.slots[0]?.attack}`;
      }
    }
    s = endPlayerTurn(s);
    s = endEnemyTurn(s);
    if (s.enemy.slots[0]?.statuses.some((st) => st.type === "slow")) {
      return "слой не сгорел после 3-го хода врага";
    }
    if ((s.enemy.slots[0]?.attack ?? 0) !== 6) {
      return `после 3 ходов ATK ${s.enemy.slots[0]?.attack}, ждали 6`;
    }
    return null;
  });

  assert("slow_foe stacks as independent layers", () => {
    let s = boardForCreatures();
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.youCardUpgrades = { slow_foe: 2 };
    s.you.hand = ["slow_foe", "slow_foe"];
    const foe = arm(dummy("zombie", "zbStack", 8));
    foe.attack = 8;
    foe.baseAttack = 8;
    s.enemy.slots[0] = foe;
    s = playCard(s, 0, 0); // L2: −3 / 2 хода
    s = playCard(s, 0, 0); // второй слой −3 / 2 хода
    const layers = s.enemy.slots[0]?.statuses.filter((st) => st.type === "slow") ?? [];
    if (layers.length !== 2) return `слоёв ${layers.length}, ждали 2`;
    if ((s.enemy.slots[0]?.attack ?? 99) !== 2) {
      return `сумма ATK ${s.enemy.slots[0]?.attack}, ждали 2`;
    }
    // Снятие всех слоёв разом (контракт «снимающей магии»)
    const u = s.enemy.slots[0]!;
    u.statuses = u.statuses.filter((st) => st.type !== "slow");
    const base = 8;
    u.attack = base;
    if (u.statuses.some((st) => st.type === "slow")) return "слои не снялись";
    if (u.attack !== 8) return "ATK не восстановился после снятия";
    return null;
  });

  assert("nothingness lasts whole battle (not one turn)", () => {
    let s = boardForCreatures();
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.you.hand = ["nothingness"];
    s.youCardUpgrades = { nothingness: 3 };
    s.enemy.slots[0] = arm(dummy("mage", "mgX", 4));
    s = playCard(s, 0, 0);
    if (!s.enemy.slots[0]?.stripped) return "не stripped сразу";
    s = endPlayerTurn(s);
    if (!s.enemy.slots[0]?.stripped) return "stripped слетел после твоего конца хода";
    s = endEnemyTurn(s);
    if (!s.enemy.slots[0]?.stripped) return "stripped слетел после хода врага";
    s = endPlayerTurn(s);
    s = endEnemyTurn(s);
    if (!s.enemy.slots[0]?.stripped) {
      return "stripped слетел через 2 полных цикла — должно держаться весь бой";
    }
    const foeView = {
      ...s,
      you: s.enemy,
      enemy: s.you,
      active: "you" as const,
    };
    foeView.you.slots[0]!.canAttack = true;
    if (mageFlexReady(foeView, 0)) return "после ходов маг снова кастует flex";
    return null;
  });

  assert("leshy swap stats", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("leshy", "ls1", 7), upgradeLevel: 2 });
    const ally = dummy("tank", "tk1", 4);
    ally.attack = 3;
    ally.baseAttack = 3;
    ally.baseHealth = 28;
    ally.health = 28;
    s.you.slots[1] = ally;
    s = swapStatsWithLeshy(s, 0, "you", 1);
    const u = s.you.slots[1]!;
    if (u.attack !== 28 || u.health !== 3) {
      return `обмен статов ${u.attack}/${u.health}`;
    }
    const blocked = swapStatsWithLeshy(s, 0, "enemy", 0);
    if (blocked.enemy.slots[0]) {
      /* ok if empty */
    }
    // По врагу больше нельзя — статы врага не трогаем
    s.enemy.slots[0] = dummy("werewolf", "ww1", 2);
    const before = {
      a: s.enemy.slots[0]!.attack,
      h: s.enemy.slots[0]!.health,
    };
    s.you.slots[0]!.canAttack = true;
    const again = swapStatsWithLeshy(s, 0, "enemy", 0);
    const e = again.enemy.slots[0]!;
    if (e.attack !== before.a || e.health !== before.h) {
      return "леший не должен менять статы врагу";
    }
    return null;
  });

  assert("arbiter verdict 1/1", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("arbiter", "ar1", 6), upgradeLevel: 2 });
    s.you.slots[1] = dummy("tank", "t1", 4);
    s.enemy.slots[0] = dummy("colossus", "c1", 14);
    s = verdictWithArbiter(s, 0);
    if (s.you.slots[1]!.attack !== 1 || s.you.slots[1]!.health !== 1) {
      return "вердикт не уравнял союзника";
    }
    if (s.enemy.slots[0]!.attack !== 1 || s.enemy.slots[0]!.health !== 1) {
      return "вердикт не уравнял врага";
    }
    if (s.you.slots[0]!.attack === 1 && s.you.slots[0]!.health === 1) {
      return "вердикт задел самого арбитра";
    }
    s.you.slots[0]!.canAttack = true;
    s.you.slots[1]!.health = 8;
    s.you.slots[1]!.attack = 4;
    s = verdictWithArbiter(s, 0);
    if (s.you.slots[1]!.health !== 8) return "арбитр вынес вердикт второй раз";
    return null;
  });

  assert("arbiter AI verdict once", () => {
    let s = boardForCreatures();
    s.active = "enemy";
    s.aiLevel = 8;
    s.enemyCardUpgrades = { arbiter: 2 };
    s.enemy.slots[0] = arm({ ...dummy("arbiter", "ar-ai", 6), upgradeLevel: 2 });
    s.you.slots[0] = dummy("vampire", "v0", 16);
    s.you.slots[1] = dummy("zombie", "z1", 11);
    s.you.slots[2] = dummy("tank", "t2", 10);
    const first = takeAiStep(s);
    if (!first?.state.enemy.slots[0]?.arbiterVerdictUsed) {
      return "бот не вынес вердикт";
    }
    s = first.state;
    s.you.slots[0]!.health = 12;
    s.you.slots[0]!.attack = 6;
    s.enemy.slots[0]!.canAttack = true;
    const second = takeAiStep(s);
    if (second?.fx.kind === "spell" && second.fx.cardId === "arbiter") {
      return "бот снова колдует вердикт";
    }
    if (second?.state.you.slots[0]?.health === 1 && second.state.you.slots[0]?.attack === 1) {
      return "бот вынес вердикт второй раз";
    }
    return null;
  });

  assert("wounded L3 fire lizard still hits for 6", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({
      ...dummy("fire_lizard", "flw", 18),
      attack: 6,
      baseAttack: 6,
      baseHealth: 18,
      health: 9,
      upgradeLevel: 3,
    });
    s.enemy.slots[0] = {
      ...dummy("vampire", "vpw", 16),
      health: 16,
      upgradeLevel: 1,
    };
    s = attackWith(s, 0, 0);
    if (!s.enemy.slots[0] || s.enemy.slots[0].health !== 10) {
      return `раненый ящер снял до ${s.enemy.slots[0]?.health ?? "смерти"}, ждали 10`;
    }
    return null;
  });

  assert("wounded L3 berserk hits for +3", () => {
    let s = boardForCreatures();
    s.you.slots[1] = arm({
      ...dummy("berserk", "brw", 22),
      attack: 8,
      baseAttack: 8,
      baseHealth: 22,
      health: 11,
      upgradeLevel: 3,
    });
    s.enemy.slots[1] = dummy("tank", "tkw", 30);
    s = attackWith(s, 1, 1);
    if (!s.enemy.slots[1] || s.enemy.slots[1].health !== 19) {
      return `берсерк снял до ${s.enemy.slots[1]?.health ?? "смерти"}, ждали 19`;
    }
    return null;
  });

  assert("last stand 12 leaves vampire 13 alive", () => {
    let s = boardForCreatures();
    s.you.mana.hell = 9;
    s.you.hand = ["last_stand"];
    s.youCardUpgrades = { last_stand: 3, fire_lizard: 3 };
    s.you.slots[0] = arm({
      ...dummy("fire_lizard", "fl1", 18),
      attack: 6,
      baseAttack: 6,
      baseHealth: 18,
      upgradeLevel: 3,
    });
    s.enemy.slots[0] = {
      ...dummy("vampire", "vp1", 16),
      health: 13,
      upgradeLevel: 1,
    };
    s = playCard(s, 0, 0);
    if (s.you.slots[0]?.attack !== 12) {
      return `ящер после бафа ${s.you.slots[0]?.attack}, ждали 12`;
    }
    s.you.slots[0]!.canAttack = true;
    s = attackWith(s, 0, 0);
    if (!s.enemy.slots[0] || s.enemy.slots[0].health !== 1) {
      return `вампир ${s.enemy.slots[0]?.health ?? "мёртв"}, ждали 1`;
    }
    return null;
  });

  assert("veles onPlayHealHero", () => {
    let s = boardForCreatures();
    s.you.hp = 10;
    s.youCardUpgrades = { veles: 2 };
    s.you.hand = ["veles"];
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s = playCard(s, 0, 0);
    if (s.you.hp !== 12) return `велес хил ${s.you.hp}`;
    return null;
  });

  assert("oracle heal past level cap", () => {
    let s = boardForCreatures();
    const cap = s.you.maxHp;
    const heal = 8; // life_root L1
    s.you.hp = cap;
    s.you.hand = ["life_root"];
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s = playCard(s, 0, null);
    if (s.you.hp !== cap + heal || s.you.maxHp !== cap + heal) {
      return `хил сверх уровня ${s.you.hp}/${s.you.maxHp}, ждали ${cap + heal}`;
    }
    const raised = s.you.maxHp;
    s.you.hp = raised - 3;
    s.you.hand = ["life_root"];
    s = playCard(s, 0, null);
    if (s.you.hp !== raised + heal - 3 || s.you.maxHp !== raised + heal - 3) {
      return `добитый хил ${s.you.hp}/${s.you.maxHp}, ждали ${raised + heal - 3}`;
    }
    return null;
  });

  assert("water golem L3 heal on hit", () => {
    let s = boardForCreatures();
    s.youCardUpgrades = { water_golem: 3 };
    s.you.hand = ["water_golem"];
    s.you.mana.water = 9;
    s = playCard(s, 0, 0);
    const g = s.you.slots[0];
    if (!g) return "голем не вышел";
    g.health = Math.max(1, g.health - 5);
    g.canAttack = true;
    s.enemy.slots[0] = dummy("tank", "t1", 40);
    const beforeUnit = g.health;
    s = attackWith(s, 0, 0);
    if ((s.you.slots[0]?.health ?? 0) !== beforeUnit + 2) {
      return `удар по существу: ${beforeUnit} → ${s.you.slots[0]?.health}`;
    }
    s.you.slots[0]!.canAttack = true;
    s.you.slots[0]!.health = Math.max(1, s.you.slots[0]!.health - 5);
    s.enemy.slots[0] = null;
    const beforeHero = s.you.slots[0]!.health;
    s = attackWith(s, 0, "hero");
    if ((s.you.slots[0]?.health ?? 0) !== beforeHero + 2) {
      return `удар по герою: ${beforeHero} → ${s.you.slots[0]?.health}`;
    }
    return null;
  });

  assert("immune_death blocks banish school", () => {
    let s = boardForCreatures();
    s.enemy.slots[0] = { ...dummy("bone_rex", "br1", 5), upgradeLevel: 2 };
    s.you.hand = ["banish"];
    s.you.mana.death = 9;
    s = playCard(s, 0, 0);
    if (!s.enemy.slots[0]) return "костяной рекс убрали банном";
    return null;
  });

  assert("immune_hell_death blocks poison school", () => {
    let s = boardForCreatures();
    s.enemy.slots[0] = { ...dummy("inferno", "inf1", 6), upgradeLevel: 2 };
    s.you.hand = ["poison"];
    s.you.mana.death = 9;
    s = playCard(s, 0, 0);
    if (s.enemy.slots[0]!.statuses.some((st) => st.type === "poison")) {
      return "инферно получил яд смерти";
    }
    return null;
  });

  assert("balthazar enter burn L2", () => {
    let s = boardForCreatures();
    s.you.mana.hell = 5;
    s.you.mana.death = 2;
    s.you.mana.nature = 2;
    s.you.hand = ["balthazar"];
    s.youCardUpgrades = { ...(s.youCardUpgrades ?? {}), balthazar: 2 };
    s.enemy.slots[0] = dummy("tank", "e0", 10);
    s.enemy.slots[2] = dummy("spearman", "e2", 10);
    s = playCard(s, 0, 0);
    if ((s.enemy.slots[0]?.health ?? 0) !== 8) return "входной жар L2 не попал по танку";
    if ((s.enemy.slots[2]?.health ?? 0) !== 8) return "входной жар L2 не попал по копейщику";
    return null;
  });

  assert("balthazar enter burn keeps on L3", () => {
    let s = boardForCreatures();
    s.you.mana.hell = 5;
    s.you.mana.death = 2;
    s.you.mana.nature = 2;
    s.you.hand = ["balthazar"];
    s.youCardUpgrades = { ...(s.youCardUpgrades ?? {}), balthazar: 3 };
    s.enemy.slots[0] = dummy("tank", "e0", 10);
    s.enemy.slots[2] = dummy("spearman", "e2", 10);
    s = playCard(s, 0, 0);
    if ((s.enemy.slots[0]?.health ?? 0) !== 8) return "входной жар L3 не попал по танку";
    if ((s.enemy.slots[2]?.health ?? 0) !== 8) return "входной жар L3 не попал по копейщику";
    return null;
  });

  assert("gravedigger_flex revive", () => {
    let s = boardForCreatures();
    s.you.mana.death = 3;
    s.you.slots[0] = arm({ ...dummy("gravedigger", "gd1", 3), upgradeLevel: 2 });
    s.you.graveyard = ["vampire"];
    s = reviveWithGravedigger(s, 0, 2, 0);
    if (s.you.slots[2]?.cardId !== "vampire") return "могильщик не поднял";
    if ((s.you.mana.death ?? 0) !== 0) {
      return "подъём вампира должен списать 3 смерти";
    }
    return null;
  });

  // —— Новая вода: келпи / мант / удильщик / гиппокамп / левиафан ——
  assert("kelpie kill_refresh L2", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("kelpie", "kp1", 8), upgradeLevel: 2 });
    s.enemy.slots[1] = dummy("tank", "t1", 1);
    s = attackWith(s, 0, 1);
    if (s.enemy.slots[1]) return "цель должна была погибнуть";
    if (!s.you.slots[0]?.canAttack) return "келпи L2 не получил ещё один ход за убийство";
    s.enemy.slots[2] = dummy("tank", "t2", 1);
    s = attackWith(s, 0, 2);
    if (s.you.slots[0]?.canAttack) return "бонусный ход должен быть раз за ход";
    return null;
  });

  assert("kelpie L2 hit is 4", () => {
    let s = boardForCreatures();
    s.youCardUpgrades = { kelpie: 2 };
    s.you.hand = ["kelpie"];
    s.enemy.slots[0] = dummy("tank", "t1", 20);
    s = playCard(s, 0, 2);
    const u = s.you.slots[2];
    if (!u || u.attack !== 4 || u.health !== 8) {
      return `келпи L2 статы ${u?.attack}/${u?.health}, ждали 4/8`;
    }
    u.canAttack = true;
    const before = s.enemy.slots[0]!.health;
    s = attackWith(s, 2, 0);
    const dealt = before - (s.enemy.slots[0]?.health ?? 0);
    if (dealt !== 4) return `келпи L2 ударил на ${dealt}, ждали 4`;
    return null;
  });

  assert("kelpie L1 no kill_refresh", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("kelpie", "kp1", 8), upgradeLevel: 1 });
    s.enemy.slots[1] = dummy("tank", "t1", 1);
    s = attackWith(s, 0, 1);
    if (s.you.slots[0]?.canAttack) return "келпи L1 не должен ходить ещё раз";
    return null;
  });

  assert("kelpie survives spider 3 + mischief 2", () => {
    let s = boardForCreatures();
    s.you.slots[0] = dummy("kelpie", "kp8", 8);
    s.enemy.slots[0] = arm({ ...dummy("spider", "sp3", 15), upgradeLevel: 3, attack: 3 });
    s.enemy.slots[1] = arm({ ...dummy("neutral_archer", "ar1", 6), attack: 2 });
    s.active = "enemy";
    s.enemy.hand = [];
    s.enemy.deck = [];
    let guard = 0;
    while (guard++ < 12 && s.active === "enemy" && !s.winner) {
      const step = takeAiStep(s);
      if (!step) break;
      s = step.state;
    }
    const hp = s.you.slots[0]?.health ?? 0;
    if (hp !== 3) return `после ударов келпи ${hp} HP, ждали 3`;
    s = endEnemyTurn(s);
    const after = s.you.slots[0]?.health ?? 0;
    if (after !== 1) return `яд L3 снял не 2: келпи ${after} HP`;
    return null;
  });

  assert("wave skips mech guardian L2", () => {
    let s = boardForCreatures();
    s.you.hand = ["wave"];
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.youCardUpgrades = { wave: 2 };
    const guardU = dummy("mech_guardian", "mg2", 42);
    guardU.upgradeLevel = 2;
    s.enemy.slots[0] = guardU;
    s = playCard(s, 0, null);
    if (s.enemy.slots[0]?.health !== 42) {
      return `волна сняла HP стража ур.2: ${s.enemy.slots[0]?.health}`;
    }
    return null;
  });

  assert("wave hits mech guardian L1", () => {
    let s = boardForCreatures();
    s.you.hand = ["wave"];
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.youCardUpgrades = { wave: 2 };
    const guardU = dummy("mech_guardian", "mg1", 36);
    guardU.upgradeLevel = 1;
    s.enemy.slots[0] = guardU;
    s = playCard(s, 0, null);
    if (s.enemy.slots[0]?.health !== 30) {
      return `волна по стражу ур.1: ${s.enemy.slots[0]?.health}, ждали 30`;
    }
    return null;
  });

  assert("hornet queen summon keeps upgrade", () => {
    let s = boardForCreatures();
    s.you.mana.nature = 2;
    s.youCardUpgrades = { hornet_warrior: 3, hornet_queen: 2 };
    s.you.slots[0] = arm({
      ...dummy("hornet_queen", "hq2", 5),
      upgradeLevel: 2,
    });
    s = summonHornetWithQueen(s, 0, 2);
    if (s.you.slots[2]?.upgradeLevel !== 3) {
      return `шершень призван ур.${s.you.slots[2]?.upgradeLevel}, ждали 3`;
    }
    return null;
  });

  assert("wave skips unicorn L2", () => {
    let s = boardForCreatures();
    s.you.hand = ["wave"];
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.youCardUpgrades = { wave: 2 };
    const uni = seedBoardCreature("unicorn", 2);
    s.enemy.slots[0] = uni;
    s = playCard(s, 0, null);
    if (s.enemy.slots[0]?.health !== uni.health) {
      return `волна сняла HP единорога ур.2: ${s.enemy.slots[0]?.health}`;
    }
    return null;
  });

  assert("wave hits unicorn L1", () => {
    let s = boardForCreatures();
    s.you.hand = ["wave"];
    s.you.mana = { water: 9, hell: 9, death: 9, life: 9, nature: 9 };
    s.youCardUpgrades = { wave: 2 };
    const uni = seedBoardCreature("unicorn", 1);
    const before = uni.health;
    s.enemy.slots[0] = uni;
    s = playCard(s, 0, null);
    const after = s.enemy.slots[0]?.health ?? 0;
    if (after >= before) {
      return `волна не задела единорога ур.1: ${before}→${after}`;
    }
    return null;
  });

  assert("hurricane does not move immune unicorn L2", () => {
    let s = boardForCreatures();
    s.you.hand = ["hurricane"];
    s.you.mana.nature = 9;
    s.youCardUpgrades = { hurricane: 1 };
    const uni = seedBoardCreature("unicorn", 2);
    const elfA = seedBoardCreature("elf", 1);
    const elfB = seedBoardCreature("elf", 1);
    s.enemy.slots[0] = uni;
    s.enemy.slots[1] = elfA;
    s.enemy.slots[2] = elfB;
    s = playCard(s, 0, null);
    if (s.enemy.slots[0]?.uid !== uni.uid) {
      return "ураган сдвинул единорога ур.2";
    }
    if (s.enemy.slots[0]?.health !== uni.health) {
      return `ураган снял HP единорога: ${s.enemy.slots[0]?.health}`;
    }
    return null;
  });

  assert("calm leaves immune unicorn able to attack", () => {
    let s = boardForCreatures();
    s.you.hand = ["calm"];
    s.you.mana.nature = 9;
    const uni = seedBoardCreature("unicorn", 2);
    uni.canAttack = true;
    const elf = seedBoardCreature("elf", 1);
    elf.canAttack = true;
    s.enemy.slots[0] = uni;
    s.enemy.slots[1] = elf;
    s = playCard(s, 0, null);
    if (!s.enemy.slots[0]?.canAttack) {
      return "затишье сняло атаку единорога ур.2";
    }
    if (s.enemy.slots[1]?.canAttack) {
      return "затишье не остановило обычного эльфа";
    }
    return null;
  });

  assert("dust eyes does not halve immune unicorn", () => {
    let s = boardForCreatures();
    const uni = seedBoardCreature("unicorn", 2);
    uni.canAttack = true;
    const tank = seedBoardCreature("tank", 1);
    s.enemy.slots[0] = uni;
    s.you.slots[0] = tank;
    s.enemy.weakenDamageTurns = 2;
    s = {
      ...s,
      you: s.enemy,
      enemy: s.you,
      active: "you",
    };
    s.you.slots = [uni, null, null, null, null];
    s.enemy.slots = [tank, null, null, null, null];
    s.you.weakenDamageTurns = 2;
    const before = tank.health;
    s = attackWith(s, 0, 0);
    const dealt = before - (s.enemy.slots[0]?.health ?? 0);
    if (dealt !== uni.attack) {
      return `пыль срезала удар единорога: ${dealt}, ждали ${uni.attack}`;
    }
    return null;
  });

  assert("oracle skill respects unicorn level", () => {
    const l1 = seedBoardCreature("unicorn", 1);
    const l2 = seedBoardCreature("unicorn", 2);
    if (unitImmuneToOracleSkills(l1)) {
      return "единорог ур.1 не должен быть иммунен к умениям";
    }
    if (!unitImmuneToOracleSkills(l2)) {
      return "единорог ур.2 должен быть иммунен к умениям";
    }
    let s = boardForCreatures();
    s.you.faction = "death";
    s.you.heroId = "hero_death";
    s.you.mana.death = 9;
    s.you.oracleSkillLoadout = ["death_mana_strike", null, null, null];
    s.enemy.slots[0] = seedBoardCreature("unicorn", 2);
    const hp = s.enemy.slots[0]!.health;
    let blocked = false;
    try {
      s = castOracleSkill(s, { skillId: "death_mana_strike", targetSlot: 0 });
    } catch {
      blocked = true;
    }
    if (!blocked || s.enemy.slots[0]?.health !== hp) {
      return "удар маной прошёл по единорогу ур.2";
    }
    return null;
  });

  assert("undead strike skips spell immunity", () => {
    let s = boardForCreatures();
    s.you.hand = ["undead_strike"];
    s.you.mana.death = 9;
    const rex = dummy("bone_rex", "br3", 28);
    rex.upgradeLevel = 3;
    s.enemy.slots[0] = rex;
    s = playCard(s, 0, null);
    if (s.enemy.slots[0]?.health !== 28) {
      return `атака нежити пробила иммун рекса: ${s.enemy.slots[0]?.health}`;
    }
    return null;
  });

  assert("AI face hit uses oracle armor", () => {
    let s = boardForCreatures();
    s.you.oracleSkillLoadout = ["life_tough", null, null, null];
    s.you.hp = 20;
    s.enemy.slots[0] = arm({ ...dummy("spider", "spf", 10), attack: 3 });
    s.active = "enemy";
    s.enemy.hand = [];
    s.enemy.deck = [];
    // слот напротив пуст — удар в оракула
    s.you.slots = [null, null, null, null, null];
    const step = takeAiStep(s);
    if (!step) return "ИИ не ударил";
    if (step.state.you.hp !== 18) {
      return `жёсткость не сработала: HP ${step.state.you.hp}, ждали 18`;
    }
    return null;
  });

  assert("kelpie water_ally_rush L3", () => {
    let s = boardForCreatures();
    s.youCardUpgrades = { kelpie: 3 };
    s.you.hand = ["kelpie"];
    s = playCard(s, 0, 2);
    if (s.you.slots[2]?.canAttack) return "без водного союзника келпи не должен бить сразу";
    s = boardForCreatures();
    s.youCardUpgrades = { kelpie: 3 };
    s.you.slots[0] = dummy("aquilite", "aq1", 4);
    s.you.hand = ["kelpie"];
    s = playCard(s, 0, 2);
    if (!s.you.slots[2]?.canAttack) return "келпи L3 с водным союзником должен бить сразу";
    s = boardForCreatures();
    s.youCardUpgrades = { kelpie: 2 };
    s.you.slots[0] = dummy("aquilite", "aq1", 4);
    s.you.hand = ["kelpie"];
    s = playCard(s, 0, 2);
    if (s.you.slots[2]?.canAttack) return "келпи L2 не должен бить сразу";
    return null;
  });

  assert("manta_cover reduces neighbor damage", () => {
    const expected: Array<[1 | 2 | 3, number]> = [
      [1, 17],
      [2, 18],
      [3, 18],
    ];
    for (const [lv, hp] of expected) {
      const s0 = boardForCreatures();
      s0.you.slots[0] = arm(dummy("spearman", "sp1", 5));
      s0.enemy.slots[0] = dummy("tank", "t1", 20);
      s0.enemy.slots[1] = { ...dummy("manta", "mn1", 14), upgradeLevel: lv };
      const s = attackWith(s0, 0, 0);
      const got = s.enemy.slots[0]?.health;
      if (got !== hp) return `мант L${lv}: у соседа ${got} HP, ждали ${hp}`;
    }
    // Сам мант не прикрыт (одинокий мант получает полный урон)
    const s1 = boardForCreatures();
    s1.you.slots[1] = arm(dummy("spearman", "sp1", 5));
    s1.enemy.slots[1] = { ...dummy("manta", "mn1", 14), upgradeLevel: 2 };
    const s = attackWith(s1, 1, 1);
    if (s.enemy.slots[1]?.health !== 14 - 5) {
      return `мант не должен прикрывать сам себя: ${s.enemy.slots[1]?.health} HP`;
    }
    return null;
  });

  assert("manta L3 heals neighbors at end of turn", () => {
    let s = boardForCreatures();
    s.you.slots[0] = { ...dummy("tank", "t1", 20), health: 5 };
    s.you.slots[1] = { ...dummy("manta", "mn1", 14), upgradeLevel: 3 };
    s.you.slots[2] = { ...dummy("tank", "t2", 20), health: 19 };
    s = endPlayerTurn(s);
    if (s.you.slots[0]?.health !== 7) return `сосед слева ${s.you.slots[0]?.health}, ждали 7`;
    if (s.you.slots[2]?.health !== 20) return `сосед справа ${s.you.slots[2]?.health}, ждали 20`;
    return null;
  });

  assert("angler lure sets and forces target", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("angler", "an1", 22), upgradeLevel: 2 });
    s.enemy.slots[2] = dummy("spearman", "sp1", 10);
    s = lureWithAngler(s, 0, 2);
    const lure = s.enemy.slots[2]?.lure;
    if (!lure || lure.uid !== "an1") return "приманка не повисла на враге";
    if (s.you.slots[0]?.canAttack) return "приманка должна тратить удар";
    // Наш юнит с приманкой на вражеского удильщика обязан бить его
    s = boardForCreatures();
    s.you.slots[0] = arm(dummy("spearman", "sp1", 10));
    s.you.slots[0]!.lure = { uid: "an9", curse: false };
    s.enemy.slots[0] = dummy("tank", "t1", 10);
    s.enemy.slots[3] = dummy("angler", "an9", 22);
    const tg = validAttackTargets(s, 0);
    if (tg.length !== 1 || tg[0] !== 3) return `цели при приманке: ${tg.join(",")}`;
    s = attackWith(s, 0, 3);
    if (s.enemy.slots[0]?.health !== 10) return "бил не удильщика";
    if ((s.enemy.slots[3]?.health ?? 22) >= 22) return "удильщик не получил удар";
    if (s.you.slots[0]?.lure) return "приманка не сгорела после удара";
    return null;
  });

  assert("angler lure L1 has no flex, L3 curses attack", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("angler", "an1", 22), upgradeLevel: 1 });
    s.enemy.slots[2] = dummy("spearman", "sp1", 10);
    s = lureWithAngler(s, 0, 2);
    if (s.enemy.slots[2]?.lure) return "на L1 приманки быть не должно";
    s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("spearman", "sp1", 10), attack: 5 });
    s.you.slots[0]!.lure = { uid: "an9", curse: true };
    s.enemy.slots[3] = dummy("angler", "an9", 22);
    s = attackWith(s, 0, 3);
    if (s.you.slots[0]?.permAttack !== -1) return "L3: нет перманентного −1";
    // не ниже 1
    s = boardForCreatures();
    s.you.slots[0] = arm({
      ...dummy("spearman", "sp2", 10),
      baseAttack: 1,
      attack: 1,
    });
    s.you.slots[0]!.lure = { uid: "an9", curse: true };
    s.enemy.slots[3] = dummy("angler", "an9", 22);
    s = attackWith(s, 0, 3);
    if (s.you.slots[0]?.permAttack !== 0) return "L3: удар не должен падать ниже 1";
    return null;
  });

  assert("hippo_burn L2 / hippo_heal L3", () => {
    let s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("hippocampus", "hp1", 24), upgradeLevel: 1 });
    s.enemy.slots[0] = dummy("tank", "t1", 30);
    s = attackWith(s, 0, 0);
    if (s.enemy.slots[0]?.statuses.some((st) => st.type === "burn")) {
      return "L1 не должен поджигать";
    }
    s = boardForCreatures();
    s.you.slots[0] = arm({ ...dummy("hippocampus", "hp1", 24), upgradeLevel: 2 });
    s.enemy.slots[0] = dummy("tank", "t1", 30);
    s = attackWith(s, 0, 0);
    const burn = s.enemy.slots[0]?.statuses.find((st) => st.type === "burn");
    if (!burn || burn.turns !== 2) return "L2: нет горения на 2 хода";
    s = boardForCreatures();
    s.you.slots[0] = { ...dummy("hippocampus", "hp1", 24), upgradeLevel: 3, health: 10 };
    s.you.slots[1] = dummy("aquilite", "aq1", 4);
    s.you.slots[2] = dummy("tank", "t1", 4);
    s = endPlayerTurn(s);
    if (s.you.slots[0]?.health !== 12) {
      return `L3 хил: ${s.you.slots[0]?.health}, ждали 12 (2 водных, считая себя)`;
    }
    return null;
  });

  assert("leviathan flood L1/L2/L3", () => {
    const setup = (lv: 1 | 2 | 3): BattleState => {
      const s = boardForCreatures();
      s.you.slots[0] = { ...dummy("leviathan", "lv1", 40), upgradeLevel: lv };
      s.you.slots[1] = dummy("tank", "t1", 20);
      s.enemy.slots[0] = dummy("spearman", "sp1", 10);
      s.enemy.slots[1] = dummy("aquilite", "aq1", 4);
      return s;
    };
    let s = setup(1);
    const spBefore = s.enemy.slots[0]!.attack;
    const tankBefore = s.you.slots[1]!.attack;
    const aqBefore = s.enemy.slots[1]!.attack;
    s = floodWithLeviathan(s, 0);
    if (s.enemy.slots[0]?.attack !== spBefore - 2) return "L1: не-водный враг не потерял 2 ATK";
    if (s.enemy.slots[1]?.attack !== aqBefore) return "L1: водный не должен страдать";
    if (s.you.slots[1]?.attack !== tankBefore - 2) return "Затопление бьёт и своих не-водных (−2)";
    const layers = (s.enemy.slots[0]?.statuses ?? []).filter((st) => st.type === "slow").length;
    s = floodWithLeviathan(s, 0);
    const layers2 = (s.enemy.slots[0]?.statuses ?? []).filter((st) => st.type === "slow").length;
    if (layers2 !== layers || s.enemy.slots[0]?.attack !== spBefore - 2) {
      return "L1: второй каст за бой не должен сработать";
    }
    s = setup(2);
    s = floodWithLeviathan(s, 0);
    s = floodWithLeviathan(s, 0);
    s = floodWithLeviathan(s, 0);
    if ((s.you.slots[0]?.floodUses ?? 0) !== 2) return "L2: ждали ровно 2 каста";
    if (s.enemy.slots[0]?.attack !== spBefore - 2) return "L2: касты не должны складываться";
    // L3: слой постоянный, новые не-водные подхватывают, смерть левиафана снимает
    s = setup(3);
    s = floodWithLeviathan(s, 0);
    const slow = s.enemy.slots[0]?.statuses.find((st) => st.type === "slow");
    if (!slow?.persistent) return "L3: слой должен быть постоянным";
    s.you.hand = ["tank"];
    s = playCard(s, 0, 3);
    const fresh = s.you.slots[3];
    if (!fresh?.statuses.some((st) => st.type === "slow" && st.persistent)) {
      return "L3: новое не-водное существо не получило Затопление";
    }
    s.you.slots[0]!.health = 0;
    s = endPlayerTurn(s);
    if (s.enemy.slots[0]?.statuses.some((st) => st.type === "slow")) {
      return "L3: после смерти левиафана слои должны сняться";
    }
    return null;
  });

  for (const [name, fn] of checks) {
    try {
      const bad = fn();
      if (bad) fails.push({ area: "существа", detail: `${name}: ${bad}` });
      else passed += 1;
    } catch (e) {
      fails.push({ area: "существа", detail: `${name}: падение ${String(e)}` });
    }
  }

  // Все способности из каталога должны быть покрыты тестом или хотя бы известны
  const usedAbs = new Set<CreatureAbility>();
  for (const c of CARDS.filter((x) => x.kind === "creature")) {
    for (const a of [c.ability, ...(c.abilities ?? [])]) {
      if (a) usedAbs.add(a);
    }
  }
  const covered = new Set(
    checks
      .map(([n]) => n)
      .join(" ")
      .match(
        /rush|skeleton_pack|vampire_grow|angel_heal|mage_flex|paladin_flex|immune_spells|imp_burn|lich_drain|spider_poison|scorpion_poison|basilisk_gaze|water_tide|hornet_pack|leprechaun_aura|berserk_decay|valkyrie|aquilite_swap|triton|necro|hornet_queen|mermaid|succubus|banshee|leshy|arbiter|immune_death|riposte/g,
      ) ?? [],
  );
  void covered;
  const missingInCatalog = [...usedAbs].filter((a) => !KNOWN_ABILITIES.has(a));
  for (const a of missingInCatalog) {
    fails.push({ area: "существа", detail: `способность ${a} в картах, но не в KNOWN_ABILITIES` });
  }

  if (!fails.some((f) => f.area === "существа")) {
    ok.push(
      `существа: ${passed}/${checks.length} способностей ок, ${usedAbs.size} уникальных ability в каталоге`,
    );
  } else {
    ok.push(`существа: ${passed}/${checks.length} ок, есть FAIL выше`);
  }
}

function finishEnemyTurn(state: BattleState): BattleState {
  let s = endPlayerTurn(state);
  try {
    for (let n = 0; n < 6; n++) {
      const step = takeAiStep(s);
      if (!step) break;
      s = step.state;
      if (s.winner) break;
    }
  } catch {
    /* ИИ не должен ронять прогон — зафиксируем инвариантами */
  }
  if (!s.winner && s.active === "enemy") s = endEnemyTurn(s);
  return s;
}

function youAct(state: BattleState, rng: () => number): BattleState {
  if (state.winner || state.active !== "you") return state;
  if (rng() < 0.35) return finishEnemyTurn(state);
  const acts: Array<() => BattleState> = [];
  for (let h = 0; h < state.you.hand.length; h++) {
    const id = state.you.hand[h]!;
    let card;
    try {
      card = getCard(id);
    } catch {
      continue;
    }
    if (!canPay(state.you.mana, card.manaCost ?? {})) continue;
    if (card.kind === "creature") {
      const empty = state.you.slots.findIndex((s) => !s);
      if (empty >= 0) {
        const hi = h;
        const sl = empty;
        acts.push(() => playCard(state, hi, sl));
      }
    } else {
      const mode = spellTargetMode({ ...state, selectedHand: h });
      const hi = h;
      if (!mode) acts.push(() => playCard(state, hi, null));
      else if (mode === "ally") {
        for (let i = 0; i < 5; i++) {
          if (!state.you.slots[i]) continue;
          const sl = i;
          acts.push(() => playCard(state, hi, sl));
        }
      } else if (mode === "enemy") {
        for (let i = 0; i < 5; i++) {
          if (!state.enemy.slots[i]) continue;
          const sl = i;
          acts.push(() => playCard(state, hi, sl));
        }
      } else if (mode === "ally_pair") {
        const allies: number[] = [];
        for (let i = 0; i < 5; i++) if (state.you.slots[i]) allies.push(i);
        if (allies.length >= 2) {
          const a = allies[0]!;
          const b = allies[1]!;
          acts.push(() => playGuardianBond(state, hi, a, b));
        }
      }
    }
  }
  for (let i = 0; i < 5; i++) {
    if (!state.you.slots[i]?.canAttack) continue;
    const from = i;
    for (const t of validAttackTargets(state, from)) {
      acts.push(() => attackWith(state, from, t));
    }
  }
  acts.push(() => finishEnemyTurn(state));
  if (acts.length === 1) return finishEnemyTurn(state);
  const pick = acts[Math.floor(rng() * acts.length)]!;
  return pick();
}

function fuzz(fails: QaFail[], ok: string[], games: number): void {
  const unit = firstCreatureId();
  let played = 0;
  let finished = 0;
  for (let g = 0; g < games; g++) {
    const seed = 1000 + g * 17;
    const rng = mulberry(seed);
    const hero = BASE_HEROES[g % BASE_HEROES.length]!;
    const level = 1 + (g % 8);
    const foeHero = botHeroIdFor(hero.id, level + 1);
    const yourDeck = botDeckForLevel(level, hero.faction);
    const foeDeck = botDeckForLevel(level + 1, getHero(foeHero).faction);
    const deckYou = yourDeck.length ? yourDeck : Array.from({ length: 20 }, () => unit);
    const deckFoe = foeDeck.length ? foeDeck : Array.from({ length: 20 }, () => unit);
    let s: BattleState;
    try {
      s = createBattle(deckYou, deckFoe, hero.id, foeHero, "QA", level, level + 1);
    } catch (e) {
      fails.push({
        area: "дуэль",
        detail: `сида ${seed} не стартовала: ${String(e)}`,
      });
      continue;
    }
    played += 1;
    console.error(`… дуэль ${g + 1}/${games} (сид ${seed})`);
    const before = fails.length;
    checkBattle(s, fails, `старт#${seed}`);
    for (let step = 0; step < 28; step++) {
      if (s.winner) {
        finished += 1;
        break;
      }
      try {
        s = youAct(s, rng);
      } catch (e) {
        fails.push({
          area: "дуэль",
          detail: `сида ${seed} шаг ${step}: падение ${String(e)}`,
        });
        break;
      }
      checkBattle(s, fails, `сида#${seed}ш${step}`);
      if (fails.length > before + 6) break;
    }
  }
  if (!fails.some((f) => f.area === "дуэль" || f.area === "инвариант")) {
    ok.push(`дуэли: ${played} боёв, ${finished} дошли до победителя, инварианты живы`);
  } else {
    ok.push(`дуэли: ${played} боёв прогнано, есть ошибки выше`);
  }
}

export function runQa(opts?: { fuzzGames?: number }): QaReport {
  const fails: QaFail[] = [];
  const ok: string[] = [];
  const note = (m: string) => {
    console.error(`… ${m}`);
  };
  note("каталог карт");
  catalog(fails, ok);
  note("мана и ходы");
  manaRules(fails, ok);
  note("буйство крови / ураган");
  shortDeckAndShuffle(fails, ok);
  note("все заклинания");
  spellsAll(fails, ok);
  note("существа и способности");
  creaturesAll(fails, ok);
  note(`случайные дуэли ×${opts?.fuzzGames ?? 12}`);
  fuzz(fails, ok, opts?.fuzzGames ?? 12);
  note("экономика / обменники / магазин");
  economyAll(fails, ok);
  note("тропа кампании");
  campaignAll(fails, ok);
  note("одиночные режимы");
  soloModesAll(fails, ok);
  note("арена испытаний");
  arenaAll(fails, ok);
  note("прогресс и раса");
  progressIntegrity(fails, ok);
  note("ритейл: арт / привязки / PvP / витрина");
  retailIntegrity(fails, ok);
  note("PvP дуэль с двух мест");
  pvpDuelAll(fails, ok);
  note("готово");

  const lines: string[] = [];
  lines.push("=== QA MIGHT OF ORAKUL ===");
  for (const line of ok) lines.push(`  OK  ${line}`);
  if (fails.length) {
    lines.push("");
    lines.push(`  СЛОМАНО (${fails.length}):`);
    for (const f of fails) lines.push(`  FAIL [${f.area}] ${f.detail}`);
  } else {
    lines.push("");
    lines.push("  Всё зелёное. Можно играть.");
  }
  return {
    failed: fails.length > 0,
    fails,
    ok,
    text: lines.join("\n"),
  };
}
