export type Faction = "water" | "hell" | "death" | "life" | "nature";

/** Школа карты: фракция или нейтрал */
export type School = Faction | "neutral";

export type CardKind = "creature" | "spell";

export type Rarity = "common" | "rare" | "epic" | "legendary";

export type ManaPool = Record<Faction, number>;

/** Сколько какой фракции нужно (можно миксовать) */
export type ManaCost = Partial<ManaPool>;

export type AttackPattern =
  | "melee"
  | "melee_lane3"
  | "ranged"
  | "cleave3"
  /** Клеов строго из своего слота: напротив + слева + справа (цербер). */
  | "lane_cleave3"
  | "aoe_all";

export type CreatureGender = "male" | "female" | "none";

export type SpellEffect =
  | { type: "damage_hero"; amount: number }
  /** Урон выбранной цели: существо врага или его оракул. */
  | { type: "damage_enemy"; amount: number }
  | { type: "heal_hero"; amount: number }
  | { type: "damage_all_enemies"; amount: number }
  | { type: "damage_undead"; amount: number }
  | { type: "draw"; amount: number }
  | {
      type: "buff_permanent";
      attack: number;
      health: number;
      /** Только существа этой школы (напр. death = нежить). */
      onlySchool?: School;
    }
  | { type: "heal_unit"; amount: number }
  | { type: "poison"; amount: number }
  | { type: "damage_unit"; amount: number }
  | { type: "gain_mana"; faction?: Faction; amount: number }
  | { type: "slow_enemy"; amount: number; turns?: number }
  | { type: "shield_ally"; turns: number }
  /** Оба войска не атакуют до конца хода соперника. */
  | {
      type: "skip_combat";
      /** Враг не получает прирост маны на свой следующий ход. */
      denyEnemyMana?: boolean;
      /** Вражеский оракул без умений N ходов. */
      muteEnemySkillsTurns?: number;
    }
  /** Случайно перемешать свои карты на поле (статы/эффекты сохраняются). */
  | { type: "shuffle_board" }
  /** Случайно перемешать вражеские карты на поле. */
  | { type: "shuffle_enemy_board" }
  /** На N следующих своих ходов — доп. добор 1 карты. */
  | { type: "extra_draw_turns"; turns: number }
  /** +ATK всем своим существам до конца хода. */
  | { type: "buff_army_attack"; amount: number }
  /** Убрать вражескую карту с поля (в сброс). */
  | {
      type: "banish_unit";
      /** grave = в грейв; purge = с поля и из грейва; hand_ban = бан id из руки на бой. */
      mode?: "grave" | "purge" | "hand_ban";
    }
  /** Снять яд с одного союзника. */
  | { type: "cure_poison" }
  /** Снять яд со всех своих существ. */
  | { type: "cure_poison_all" }
  /** Лечит всех своих существ на amount. */
  | { type: "heal_all_allies"; amount: number }
  /** Вернуть вражескую карту с поля в руку. */
  | { type: "bounce_enemy_hand"; amount?: number }
  /** Видеть руку врага N ходов. */
  | { type: "reveal_enemy_hand"; turns: number }
  /** Закрыть и перемешать руку врага на N его ходов. */
  | { type: "blind_enemy_hand"; turns: number }
  /** Страж принимает урон за подопечного (два союзника, UI). */
  | {
      type: "guardian_bond";
      /** Доля урона на стража (0.5 / 1). */
      share?: number;
      /** Можно ли защищать оракула. */
      allowOracle?: boolean;
    }
  /** Снять одно (или amount) активных заклинаний врага. */
  | { type: "break_enemy_spell"; amount?: number }
  /** Снять все активные заклинания врага. */
  | { type: "break_all_enemy_spells" }
  /** Изменник: враг бьёт своих после конца хода. */
  | { type: "traitor"; ratio?: number }
  /** Заморозка: враг не атакует turns ходов (сон). */
  | { type: "freeze_enemy"; turns?: number; sleepBurn?: number }
  /** Сброс случайных карт из руки врага. */
  | { type: "discard_enemy_hand"; amount: number }
  /** Сбросить всю руку в грейв и добрать draw карт (или столько же, если draw не задан). */
  | { type: "refresh_hand"; draw?: number }
  /** Вражеский оракул не может применять умения turns ходов. */
  | { type: "mute_oracle_skills"; turns: number }
  /** Усыпить всех вражеских существ (на turns ходов сна). */
  | { type: "sleep_all_enemies"; turns?: number }
  /** В начале следующего своего хода усыпить всех врагов. */
  | { type: "schedule_enemy_sleep" }
  /**
   * Страх: враг не может атаковать существ школы твоего оракула turns ходов.
   * Школа берётся с кастера в момент каста.
   */
  | { type: "fear_protect"; turns: number }
  /** Марионетка: выбрать врага-куклу, затем цель удара/помощи; кукла получает selfDamage. */
  | { type: "marionette"; selfDamage?: number }
  /** Снять супер-умение; turns пусто = до конца боя. */
  | { type: "strip_ability"; turns?: number | null }
  /** +amount маны каждой школе. */
  | { type: "gain_mana_all"; amount: number }
  /** Яд на всех вражеских существ (растущий). */
  | { type: "poison_all"; amount: number }
  /** Переманить врага в свою руку (на эту битву). */
  | { type: "recruit_to_hand" }
  /**
   * Из последних сил: ×2 текущие ATK/HP; N ударов или N своих ходов → смерть
   * (N = уровень заклинания), чтоб нельзя было стоять стеной весь бой.
   */
  | { type: "last_stand"; dieAfterTurns?: number }
  /** «В домике»: нельзя поразить и нельзя действовать turns ходов. */
  | { type: "bunker"; turns: number }
  /** Стрелки/маги врага не атакуют turns ходов. */
  | { type: "mute_ranged"; turns: number }
  /** Враг наносит 50% урона turns ходов. */
  | { type: "weaken_foe_damage"; turns: number }
  /** Снайпер: всем своим стрелкам/магам +attack и удар в героя на turns ход. */
  | { type: "sniper_buff"; attack: number; turns: number }
  /** Снять сон и снова дать атаку одному союзнику. */
  | { type: "wake_ally" }
  /** Снять сон и снова дать атаку всем своим существам. */
  | { type: "wake_all_allies" };

export type CreatureAbility =
  | "skeleton_pack"
  | "vampire_grow"
  | "angel_heal"
  /** Маг жизни: удар любому ИЛИ навсегда +1 HP союзнику / оракулу. */
  | "mage_flex"
  | "valkyrie_flex"
  | "triton_flex"
  | "mermaid_flex"
  | "succubus_flex"
  | "rush"
  | "leprechaun_aura"
  /** Пока на поле: в начале хода +1 мана школы этой карты. */
  | "school_mana_aura"
  /** Огнемётчик: при ударе по существу — горение 3 хода (−3 HP/ход). */
  | "flame_burn"
  /** Инферно ур.3: раз за бой — cleave вместо одного удара. */
  | "inferno_flex"
  /** Единорог: удар ИЛИ разбить одно длящееся заклинание врага. */
  | "unicorn_flex"
  | "berserk_decay"
  | "immune_hell_death"
  | "immune_death"
  /** Невосприимчивость к любым заклинаниям (цели и АоЕ). */
  | "immune_spells"
  /** Пока на поле: все водные союзники +1 HP. */
  | "water_tide"
  /** Леший: удар напротив ИЛИ навсегда ATK↔HP у союзника. */
  | "leshy_flex"
  /** Василиск: при ударе по существу — окаменение (сон) на след. ход. */
  | "basilisk_gaze"
  /** Паук: при ударе — постоянный яд −1/ход (не растёт), пока не снимут. */
  | "spider_poison"
  /** Шершень-воин / матка: рой — каждый доп. шершень даёт всем шершням +1 ATK. */
  | "hornet_pack"
  /** Матка шершней: удар или призвать Шершня-воина в пустой слот. */
  | "hornet_queen_flex"
  /** Паладин: удар или щит союзнику (−50% урона на 2 хода). */
  | "paladin_flex"
  /** Имп: при любой атаке дополнительно −1 HP герою врага. */
  | "imp_burn"
  /** Могильщик: удар или поднять существо из своего грейва в пустой слот. */
  | "gravedigger_flex"
  /** Лич: при ударе по существу лечит себя на 2. */
  | "lich_drain"
  /**
   * Арбитр: бьёт любую цель (ranged); вместо удара — Вердикт:
   * все существа на поле становятся 1/1, кроме него.
   */
  | "arbiter_flex"
  | "aquilite_swap"
  | "balthazar_flex"
  | "banshee_flex"
  | "necro_flex"
  | "scorpion_poison"
  | "mana_steal"
  /** Арбалетчик: при получении удара от существа сразу отвечает своей атакой. */
  | "riposte"
  /** Келпи ур.2+: убил существо — ходит ещё раз (раз за ход). */
  | "kill_refresh"
  /** Келпи ур.3: если на столе есть своё водное существо — бьёт сразу в ход появления. */
  | "water_ally_rush"
  /**
   * Мант: соседи слева и справа получают меньше урона
   * (ур.1 −25%, ур.2 −50%, ур.3 −30%); ур.3 — в конце хода лечит соседей на 2.
   */
  | "manta_cover"
  /** Удильщик: удар ИЛИ Приманка — выбранный враг следующим ударом обязан бить удильщика. */
  | "angler_lure"
  /** Гиппокамп ур.2+: при ударе по существу — горение на 2 хода (мягче огнемёта). */
  | "hippo_burn"
  /** Гиппокамп ур.3: в конце своего хода лечит себя на 1 за каждое своё водное существо на столе. */
  | "hippo_heal"
  /**
   * Левиафан: отдельно от удара — Затопление (все существа не воды −2 ATK).
   * ур.1 раз за бой / 2 хода, ур.2 два раза, ур.3 один раз, пока левиафан жив.
   */
  | "leviathan_flood"
  /** Гонец ур.2+: при призыве — приказ одному союзнику без удара (снова canAttack). */
  | "courier_order"
  /**
   * Знаменосец: пока жив — +ATK всей армии (ур.1/2: +1, ур.3: +2);
   * ур.2+: в конце своего хода лечит союзников на 1.
   */
  | "banner_aura"
  /**
   * Жрец тризны: ур.2+ — +1 атаки за карту на своём кладбище (потолок по уровню);
   * ур.3 — в конце хода лечит себя на 1 за каждую неизрасходованную ману смерти.
   */
  | "funeral_priest";

/**
 * Заклинание на столе (рядом с полем).
 * Висит на стороне пострадавшего/получателя эффекта.
 * active — ещё работает (яркое); echo — разовое, полупрозрачное до конца хода.
 */
export type LingeringSpell = {
  uid: string;
  cardId: string;
  /** null = пока цель жива / эффект не снят (яд) */
  turnsLeft: number | null;
  targetUid?: string;
  targetSide?: "you" | "enemy";
  /** Кто кастовал */
  casterSide?: "you" | "enemy";
  /** Для стража: uid того, кто принимает урон */
  guardianUid?: string;
  kind:
    | "poison"
    | "shield"
    | "guardian"
    | "traitor"
    | "buff"
    | "echo"
    | "bunker"
    | "fear"
    | "weaken"
    | "mute_ranged"
    | "sniper"
    | "hand_blind";
  /** active = работает; echo = след удара, снимется в конце хода */
  mode: "active" | "echo";
};

export type HeroTier = "base" | "epic";

export interface HeroDef {
  id: string;
  name: string;
  faction: Faction;
  maxHp: number;
  text: string;
  tier?: HeroTier;
  priceGold?: number;
  priceDiamonds?: number;
}

export interface CardDef {
  id: string;
  name: string;
  school: School;
  kind: CardKind;
  manaCost: ManaCost;
  /** Сумма для UI; если нет — считается из manaCost */
  cost?: number;
  attack?: number;
  health?: number;
  attackPattern?: AttackPattern;
  text: string;
  rarity: Rarity;
  premium: boolean;
  priceGold?: number;
  priceDiamonds?: number;
  priceStars?: number;
  /** Сила/тир карты 1…5 (скелет=1, костяной рекс=5). */
  unitLevel?: 1 | 2 | 3 | 4 | 5;
  art?: string;
  /** background-position арта (головы у края кадра и т.п.). */
  artFocus?: string;
  /**
   * cover — дефолт (кроп).
   * height — вписать по высоте, голова не срезается (высокие портреты).
   */
  artFit?: "cover" | "height" | "contain";
  spellEffects?: SpellEffect[];
  onPlayHealHero?: number;
  ability?: CreatureAbility;
  abilities?: CreatureAbility[];
  gender?: CreatureGender;
  /**
   * Длящееся заклинание: остаётся у колоды.
   * turns — число ходов владельца цели; untilCleared — пока эффект на цели.
   */
  spellLinger?: { turns: number } | { untilCleared: true };
}

export type StatusEffect = {
  type:
    | "poison"
    | "burn"
    | "slow"
    | "shield"
    | "sleep"
    | "traitor"
    | "bunker"
    | "sniper"
    | "last_gasp"
    /** Урон от ответки: не сбрасывать HP на ближайшем резете хода. */
    | "hold_wound";
  amount: number;
  /** Яд без эскалации (паук): каждый ход фиксированный −amount. */
  steady?: boolean;
  /** Горение / яд / slow: сколько ходов владельца ещё тикает. */
  turns?: number;
  /** Скорпикора ур.3: яд растёт на +2 вместо +1. */
  fast?: boolean;
  /** Изменник: доля атаки по союзнику. */
  ratio?: number;
  /** Заморозка ур.3: −N HP в начале хода, пока спит. */
  sleepBurn?: number;
  /**
   * Из последних сил: не тикать на первом beginTurn владельца после каста,
   * иначе при N=1 юнит гибнет, так и не ударив с баффом (ИИ часто кастует после атаки).
   */
  skipOnce?: boolean;
  /**
   * Из последних сил: сколько ударов ещё можно сделать (L1=1 / L2=2 / L3=3).
   * После последнего удара — смерть; параллельно тикают ходы (amount).
   */
  attacksLeft?: number;
  /** Слой замедления от конкретного источника (Затопление левиафана): uid левиафана. */
  fromUid?: string;
  /** Слой не тикает по ходам — живёт, пока жив источник (fromUid). */
  persistent?: boolean;
};

export interface CreatureInstance {
  uid: string;
  cardId: string;
  baseAttack: number;
  baseHealth: number;
  permAttack: number;
  permHealth: number;
  packBonus: number;
  /** Рой шершней: только ATK (не HP). */
  swarmBonus?: number;
  /** Знаменосец: +ATK всей армии, пока жив носитель. */
  bannerBonus?: number;
  /** Жрец тризны: +ATK от карт на своём кладбище. */
  graveAtkBonus?: number;
  /** Аура «прилив»: +HP пока на поле есть water_tide */
  auraHp?: number;
  /** Аура тритона ур.3: +HP акулитам */
  schoolAuraHp?: number;
  attack: number;
  health: number;
  canAttack: boolean;
  statuses: StatusEffect[];
  /**
   * Уровень прокачки карты в этом бою (1…3).
   * Скелет: 1 без стаи, 2 стая, 3 стая + защита от стрел.
   * Если не задан — движок считает как 2 (совместимость).
   */
  upgradeLevel?: 1 | 2 | 3;
  /** Имя токена на столе, если карта-заглушка (росток ≠ паук). */
  tokenName?: string;
  /** uid стража, который принимает урон вместо этой карты */
  guardedByUid?: string;
  /** Ничтожество: супер-умения выключены до конца боя. */
  stripped?: boolean;
  /** Ничтожество на N ходов (если задано — не навсегда). */
  strippedTurns?: number;
  /** Из последних сил: не сбрасывать ATK к базе в конце хода. */
  noRestore?: boolean;
  /** Страж: доля чужого урона, которую принимает (0.5…1). */
  guardShare?: number;
  /** Сколько маны заплатили при призыве (возврат стража ур.3). */
  paidMana?: ManaCost;
  /** Могильщик: сколько раз уже поднимал за этот бой. */
  graveRevivesUsed?: number;
  /** Зомби ур.3: уже стал трупом 1 HP. */
  isCorpse?: boolean;
  /** Инферно ур.3: дыхание (cleave) уже использовано в этом бою. */
  infernoCleaveUsed?: boolean;
  /** Эльф ур.3: вторая стрела уже потрачена в этом ходу. */
  elfExtraUsed?: boolean;
  /** Арбитр: вердикт уже использован в этом бою. */
  arbiterVerdictUsed?: boolean;
  /** Разбойник: счётчик своих ходов на поле (для кражи маны). */
  rogueTurns?: number;
  /** Уже бил в этом своём ходу (прилив водяного ур.2). */
  struckThisTurn?: boolean;
  /**
   * Некромант ур.3: после выстрела можно ещё призвать одного скелета.
   * Сбрасывается в начале хода.
   */
  necroShotPending?: boolean;
  /** Ангел ур.3: сколько даров ещё можно отдать в этом действии. */
  angelGiftsLeft?: number;
  /** Ангел ур.3: uid первой цели благословения. */
  angelFirstUid?: string;
  /**
   * Энт: текущий «бонд» корней (своя база + HP природы на столе и т.п.).
   * При изменении бонда health сдвигается на ту же дельту.
   */
  rootsBond?: number;
  /** Келпи: бонусный удар за убийство уже получен в этом ходу. */
  killRefreshUsed?: boolean;
  /**
   * Приманка удильщика: следующим ударом это существо обязано бить удильщика.
   * uid — удильщик; curse — ур.3: после удара навсегда −1 к удару (не ниже 1).
   */
  lure?: { uid: string; curse: boolean };
  /** Левиафан: сколько раз уже использовал Затопление в этом бою. */
  floodUses?: number;
}

export type Slot = CreatureInstance | null;

export interface PlayerState {
  id: "you" | "enemy";
  name: string;
  heroId: string;
  faction: Faction;
  /** Уровень оракула в этом бою (не уровень зрителя). */
  level: number;
  hp: number;
  maxHp: number;
  mana: ManaPool;
  deck: string[];
  hand: string[];
  slots: Slot[];
  graveyard: string[];
  /** Заклинания на стороне стола (эффекты / эхо разовых ударов) */
  activeSpells: LingeringSpell[];
  /** Сколько следующих своих ходов ещё дать +1 карту в добор */
  bonusDrawTurns: number;
  /** Сколько ходов ещё видна рука врага */
  revealEnemyHandTurns: number;
  /**
   * «Нагадить в руку»: столько своих ходов карты в руке закрыты узором
   * и порядок забыт — играешь наугад.
   */
  handBlindTurns?: number;
  /** Пыль в глаза: исходящий урон ×0.5 столько своих ходов. */
  weakenDamageTurns: number;
  /** Чистое небо: ranged/маги не атакуют столько своих ходов. */
  muteRangedTurns: number;
  /** Адские наручники / затишье: умения оракула молчат столько своих ходов. */
  oracleSkillsMutedTurns?: number;
  /**
   * Счётчик СВОИХ ходов (1 на первый beginTurn владельца).
   * Пассивы «каждый N-й ход» считают только его, не чужие полуходы.
   */
  ownTurnIndex?: number;
  /** Затишье ур.2+: этот игрок не получает прирост маны на следующий beginTurn. */
  skipManaGrowth?: boolean;
  /**
   * Искатель до выбора оракула (тропы): нет «своей» школы —
   * все школы растут одинаково, через ход.
   */
  equalManaGrowth?: boolean;
  /**
   * Тропы оракула: доска/могила витрины. Не тасовать грейв в колоду —
   * иначе могильщик теряет учебные трупы, а бот «ставит» их из руки.
   */
  preserveGraveyard?: boolean;
  /** Ураган ур.3: в начале своего следующего хода усыпить всех врагов. */
  pendingEnemySleep?: boolean;
  /** Бан карт (id) из руки на весь бой (убрать с поля ур.3). */
  handBanIds?: string[];
  /**
   * Сколько раз за бой уже сыграли ресурсные спеллы (доп. мана / доп. карта).
   * Лимит = уровень прокачки карты (1…3).
   */
  resourceSpellUses?: Record<string, number>;
  /** Страж для оракула (uid юнита). */
  heroGuardedByUid?: string;
  /** Доля урона оракула на стража. */
  heroGuardShare?: number;
  /**
   * Страх: этот игрок не может атаковать существ указанной школы столько своих ходов.
   * (Ставится на врага кастера.)
   */
  attackBanSchool: Faction | null;
  attackBanTurns: number;
  /** Горение героя: −amount в начале своего хода, turns ходов. */
  heroBurn?: { amount: number; turns: number };
  /**
   * Сумма каталожных HP существ природы, выставленных этим героем в бою
   * (для энта ур.1).
   */
  natureSummonHpTotal?: number;
  /** Экипированные умения оракула (до 4 id, пустые слоты — null). */
  oracleSkillLoadout?: (string | null)[];
  /** Какие активки уже потрачены в этом бою (skillId → true). */
  oracleSkillUsed?: Record<string, boolean>;
  /** Уже кастанул активку на этом ходу. */
  oracleActiveUsedThisTurn?: boolean;
  oracleWetArmorUsed?: boolean;
  oracleToughUsed?: boolean;
  oracleSecondChanceUsed?: boolean;
  oracleEmptySproutUsed?: boolean;
  oracleCalmUsed?: boolean;
  /** Скидка воде: следующая карта воды −1 (флаг). */
  oracleWaterDiscount?: boolean;
}

export type AttackTarget = "hero" | number;

export interface BattleRules {
  undeadSurge?: boolean;
  /** Смерть: −1/−1 при призыве. */
  undeadWane?: boolean;
  /** Смерть: существа +1 маны смерти. */
  deathTax?: boolean;
  lifeBloom?: boolean;
  emberEdge?: boolean;
  tideSkin?: boolean;
  wildFang?: boolean;
  heavySpells?: boolean;
  /** Существа +1 маны своей школы (нейтрал — школа оракула). */
  creatureTax?: boolean;
  fragileBoard?: boolean;
  ironBoard?: boolean;
  /** Порог хода для буйства крови (по умолчанию 20). */
  bloodFrenzyAfter?: number;
  /**
   * Id модификаторов арены, активных в этом бою
   * (чтобы UI мог показать названия, а не только флаги).
   */
  arenaMods?: string[];
  /**
   * Война фракций: школа земли (домашний сектор точки).
   * Чужакам эта мана не капает с хода (хозяевам земли — капает).
   */
  zoneSchool?: Faction;
}

export interface BattleState {
  turn: number;
  active: "you" | "enemy";
  /**
   * Кто ходил первым в этой системе координат (you/enemy).
   * Нужно, чтобы цикл ходов в PvP совпадал с ботом: второй игрок
   * заканчивает раунд → turn++.
   */
  pvpFirst?: "you" | "enemy";
  you: PlayerState;
  enemy: PlayerState;
  log: string[];
  winner: "you" | "enemy" | null;
  selectedHand: number | null;
  selectedSlot: number | null;
  /** Сколько ещё чужих ходов войска не атакуют (затишье). */
  calmTurnsLeft: number;
  /**
   * Буйство крови: 0 = ещё не началось;
   * >0 = урон следующего тика (1, затем 2, 3…).
   */
  bloodFrenzy: number;
  /** Модификаторы арены / особые правила боя. */
  rules?: BattleRules;
  /**
   * Эпик смерти (дар косы): номер хода, в котором уже дали +1 ману смерти
   * за гибель своего юнита школы death (не чаще раза за ход).
   */
  deathGiftStamp?: Partial<Record<"you" | "enemy", number>>;
  /**
   * Уровень ИИ-соперника (как enemyLevel при старте).
   * Растёт тактика / умения / давление на доску — без читов по статам.
   */
  aiLevel?: number;
  /**
   * Стиль ИИ (агро / контроль / …) — разный приоритет ходов.
   * Задаётся генератором соперника при старте боя.
   */
  aiPersona?:
    | "aggro"
    | "midrange"
    | "control"
    | "ramp"
    | "swarm";
  /** Seed боя: разброс среди почти равных ходов. */
  aiSeed?: number;
  /** Прокачка карт игрока (cardId → 1…3). */
  youCardUpgrades?: Record<string, number>;
  /** Прокачка карт соперника (бот/PvP). */
  enemyCardUpgrades?: Record<string, number>;
}

export interface OwnedState {
  /** Уникальные id открытых карт (синхрон с collection > 0). */
  unlocked: string[];
  /**
   * Копии в коллекции: cardId → сколько штук куплено/выдано.
   * В колоду нельзя положить больше, чем здесь (и не больше maxCopiesForCard).
   */
  collection?: Record<string, number>;
  /** Колоды: списки id с повторами (копии). */
  decks: Record<string, string[]>;
  activeDeckId: string;
  heroId?: string;
  /**
   * Фракция, выбранная при создании оракула.
   * Дальше можно только base/epic этой фракции — не менять школу.
   */
  homeFaction?: Faction;
  gold?: number;
  diamonds?: number;
  /** Уровень аккаунта / оракула 1…50 */
  level?: number;
  /** Опыт внутри текущего уровня */
  xp?: number;
  /** Карты, купленные за золото/кристаллы — не вычищать миграцией стартов. */
  purchased?: string[];
  /** Купленные эпические оракулы. */
  unlockedHeroes?: string[];
  /** Уровень прокачки карты (cardId → 1…3). */
  cardUpgrades?: Record<string, number>;
  /** Осколки карты для прокачки (cardId → число). */
  cardShards?: Record<string, number>;
  /** 1 = старт прокачки с ур.1 (сброс бесплатного ур.2). */
  upgradeEpoch?: number;
  /** Непотраченные очки умений (с левелапов). */
  willPoints?: number;
  /** Купленные умения текущей школы (id). */
  oracleSkillsOwned?: string[];
  /** 4 слота экипировки умений в бой. */
  oracleSkillLoadout?: (string | null)[];
  /** Высший рубеж магазина (10/15/25/30), по которому уже выдан догон осколков. */
  shopTierShardCatchUp?: number;
  /**
   * Тропы вкуса школ (онбординг): сколько шагов пройдено на каждой тропе (0…5).
   */
  schoolTrailCleared?: Partial<Record<Faction, number>>;
  /** Суммарные победы на тропах (статистика; выбор школы — по завершённой тропе). */
  schoolTrailWins?: number;
  /**
   * Черновики мини-колод по школам (награды тропы).
   * В мир уходит только выбранная школа + нейтралы.
   */
  schoolTrailDrafts?: Partial<Record<Faction, string[]>>;
  /** Награда 500 зол. / 25 алмазов за все 5 троп уже выдана. */
  schoolTrailGrandRewardClaimed?: boolean;
  /** Лор-ролик после регистрации уже смотрели (или пропустили) — больше не показывать. */
  prologueSeen?: boolean;
  /**
   * Аренда юнитов из спец-боксов: cardId → unix ms конца срока.
   * Срок вышел → аренда кончилась (из колоды убрать). Осколки/ап не трогаем.
   */
  cardRentals?: Record<string, number>;
}
