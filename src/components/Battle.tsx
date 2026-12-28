import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { CardView, EmptySlot } from "./CardView";
import { BurnFlameCanvas } from "./BurnFlameCanvas";
import { alog } from "../game/actionLog";
import { GameIcon, SchoolBadge } from "./GameIcon";
import { ManaBar } from "./ManaBar";
import {
  PATTERN_LABEL,
  SCHOOL_COLOR,
  cardArtUrl,
  formatManaCost,
  getCard,
  isFemaleWarrior,
  tryGetCard,
} from "../game/cards";
import { canPay } from "../game/mana";
import {
  angelHealReady,
  arbiterFlexReady,
  attackFxPreview,
  attackWith,
  battleManaCost,
  forwardAttackTarget,
  balthazarFlexReady,
  bansheeFlexReady,
  breakSpellWithUnicorn,
  buffWithMage,
  cleaveBreathWithInferno,
  createBattle,
  infernoFlexReady,
  endEnemyTurn,
  endPlayerTurn,
  healWithAngel,
  anglerFlexReady,
  floodWithLeviathan,
  leviathanFloodLeft,
  leviathanFloodReady,
  lureWithAngler,
  leshyEnemySwapReady,
  leshyFlexReady,
  mageFlexReady,
  mermaidFlexReady,
  necroFlexReady,
  hornetQueenFlexReady,
  moveFlexReady,
  moveUnitToEmptySlot,
  paladinFlexReady,
  playCard,
  courierPlayNeedsOrder,
  courierOrderTargetOk,
  playGuardianBond,
  playMarionette,
  marionetteIsRanged,
  marionetteTargetOk,
  gravediggerFlexReady,
  recentGraveCreatures,
  reviveWithGravedigger,
  selectHand,
  selectSlot,
  shieldWithPaladin,
  sleepWithMermaid,
  sleepWithSuccubus,
  allyValidForSpell,
  spellTargetMode,
  stunWithBanshee,
  succubusFlexReady,
  summonAquiliteWithTriton,
  summonHornetWithQueen,
  summonSkeletonWithNecro,
  swapEnemyWithBalthazar,
  swapStatsWithLeshy,
  takeAiStep,
  tritonFlexReady,
  unicornFlexReady,
  validAttackTargets,
  verdictWithArbiter,
  BLOOD_FRENZY_AFTER_TURNS,
  enrichSpellFx,
  normalizeBattleFx,
  spellBlockedByImmunity,
  type BattleFx,
} from "../game/engine";
import { getHero, orakulArtUrl } from "../game/heroes";
import {
  fadeOutBattleMusic,
  isSfxMuted,
  playActionSfx,
  playResultSfx,
  setSfxMuted,
  sfxLose,
  sfxTurn,
  sfxWin,
  startBattleMusic,
  unlockSfx,
} from "../game/sfx";
import {
  BATTLE_TUTORIAL_TIPS,
  hasSeenBattleTutorial,
  markBattleTutorialSeen,
} from "../game/battleTutorial";
import { pickBattleTable } from "../game/battleTables";
import {
  BURN_LINGER_MS,
  MAGIC_ARC_FRAMES,
  ORACLE_CAST_IMPACT_MS,
  ORACLE_CAST_MS,
  buildOracleSkillFx,
  burnImpactLayers,
  collectOraclePopups,
  fxSequence,
  impactToSprite,
  missileVisual,
  resolveImpactKind,
  schoolTone,
  shouldFlyMissile,
  type FxSpriteKind,
  type MissileVisualKind,
  type OraclePopup,
} from "../game/battleVfx";
import {
  defaultUpgradeLevel,
  isUpgradeableCard,
  upgradeAttackPattern,
} from "../game/cardUpgrades";
import { botSkillsFor, makeBotRng } from "../game/botDeck";
import { castOracleSkill } from "../game/oracleSkillCombat";
import { getSkill, unitImmuneToOracleSkills } from "../game/oracleSkills";
import { trackSpellCastsForDailies } from "../game/dailies";
import { trackLifetimeSpellCasts } from "../game/lifetimeQuests";
import { type PvpAction } from "../game/pvpProtocol";
import type { BattleState, CreatureInstance, Faction } from "../game/types";
import { SkillIcon } from "./SkillIcon";

function upgradeLvFor(
  state: BattleState,
  side: "you" | "enemy",
  cardId: string,
): 1 | 2 | 3 | null {
  if (!isUpgradeableCard(cardId)) return null;
  const map =
    side === "you" ? state.youCardUpgrades : state.enemyCardUpgrades;
  const raw = map?.[cardId];
  if (raw == null) return defaultUpgradeLevel(cardId);
  const n = Math.floor(Number(raw));
  if (n >= 3) return 3;
  if (n <= 1) return 1;
  return 2;
}

type NetAction = PvpAction | ((s: BattleState) => PvpAction | null);

type BattleEndInfo = {
  won: boolean;
  xpGained: number;
  gainedLevels: number;
  goldReward: number;
  diamondReward: number;
  giftLine?: string | null;
  shardLine?: string | null;
  shardGains?: Array<{ cardId: string; amount: number; name: string }>;
  /** Карта-награда тропы — показать целиком, не обрезанный чип. */
  rewardCardId?: string | null;
  /** Праздничный заголовок (например полное прохождение арены). */
  resultEyebrow?: string | null;
  resultTitle?: string | null;
  resultLead?: string | null;
  celebration?: boolean;
  /** Не показывать табличку победы — сразу onExit (финал тропы школы). */
  skipResultToExit?: boolean;
};

type Props = {
  yourDeck: string[];
  enemyDeck: string[];
  yourHeroId?: string;
  enemyHeroId?: string;
  yourName?: string;
  yourLevel?: number;
  enemyLevel?: number;
  /** Прокачка карт игрока (cardId → 1…3). */
  cardUpgrades?: Record<string, number>;
  /** Прокачка карт врага (песочница / тесты). */
  enemyCardUpgrades?: Record<string, number>;
  /** Экип умений оракула (до 4). */
  oracleSkills?: (string | null)[];
  enemyOracleSkills?: (string | null)[];
  /** После createBattle — арена и др. модификаторы. */
  prepareBattle?: (state: BattleState) => BattleState;
  /** Скрыть «Ещё раз» (забеги с прогрессом). */
  allowRematch?: boolean;
  /**
   * free — вышел и всё (бот в «одиночном бое»).
   * defeat — подтверждение, выход = поражение (тропа / арена).
   * PvP подтверждает сам onExit (leavePvp).
   */
  exitPolicy?: "free" | "defeat";
  /** Подпись кнопки после боя (или от победы/поражения). */
  resultExitLabel?: string | ((won: boolean) => string);
  /** Подпись кнопки реванша (по умолчанию «Ещё раз»). */
  rematchLabel?: string;
  /** Стиль ИИ (из генератора соперника). */
  aiPersona?: BattleState["aiPersona"];
  /** Seed боя для разброса ходов ИИ. */
  aiSeed?: number;
  /**
   * Реванш с новым соперником: родитель обновляет колоду/ключ.
   * Если нет — просто перезапуск с теми же пропами.
   */
  onRematch?: () => void;
  /** Сетевой бой: стейт с сервера + отправка действий. */
  network?: {
    sendAction: (action: PvpAction) => void;
    turnEndsAt?: number | null;
    yourTimeouts?: number;
    foeTimeouts?: number;
    maxTimeouts?: number;
    turnLimitSec?: number;
    openingDice?: { you: number; foe: number; youFirst: boolean } | null;
    openingLocked?: boolean;
    needRoll?: boolean;
    youRolled?: boolean;
    foeRolled?: boolean;
    ended?: boolean;
    /** Связь: ты / соперник. */
    selfOnline?: boolean;
    foeOnline?: boolean;
    /** До какого момента ждём возврат соперника (epoch ms). */
    reconnectDeadline?: number | null;
    rollDice?: () => void;
    /** Подтянуть стол с сервера, пока крутится кубик. */
    sync?: () => void;
    exitLabel?: string;
  };
  /** Подмена стейта с сервера (каждый тик PvP). */
  externalState?: BattleState | null;
  /** Чужой/серверный FX (звук + анимация). atState — стол сразу после этого хода. */
  remoteFx?: {
    fx: BattleFx;
    seq: number;
    atState?: BattleState;
  } | null;
  onExit: () => void;
  /** Верни награды — покажем в окне результата. */
  onBattleEnd?: (
    won: boolean,
  ) => BattleEndInfo | void | Promise<BattleEndInfo | void>;
  /** Перед поражением из‑за выхода (тропа/арена). */
  onForfeitExit?: () => void;
  /**
   * Обучение бою — только первый бой тропы школ (один раз на аккаунт).
   * В PvP / хабе / арене не включаем.
   */
  enableBattleTutorial?: boolean;
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Человекочитаемое «что сейчас делает» по FX — не голое «действует». */
function describeBattleAction(fx: BattleFx | null | undefined): string | null {
  if (!fx) return null;
  if (fx.oracleCast && fx.oracleSkillName) {
    return `Умение: ${fx.oracleSkillName}`;
  }
  const card = fx.cardId ? tryGetCard(fx.cardId) : null;
  const name = card?.name;
  if (fx.kind === "play") {
    return name ? `Выкладывает «${name}»` : "Выкладывает карту";
  }
  if (fx.kind === "spell") {
    return name ? `Колдует «${name}»` : "Колдует";
  }
  if (fx.kind === "heal") {
    return name ? `«${name}»: лечит / усиливает` : "Лечение";
  }
  if (fx.kind === "lunge") {
    const tgt = fx.hitHero
      ? "по оракулу"
      : fx.hitSlots && fx.hitSlots.length > 1
        ? "по нескольким"
        : "по карте";
    return name ? `«${name}» бьёт ${tgt}` : `Бьёт ${tgt}`;
  }
  return null;
}

type FxImpact =
  | "arrow"
  | "burn"
  | "magic"
  | "poison"
  | "water"
  | "shock"
  | "slash"
  | "heal";

/** Короткая вспышка из спрайтов Kenney/OGA. */
function FxSpriteBurst({
  kind,
  tint,
  className = "",
  delayMs = 0,
  loop = false,
  stepMs,
}: {
  kind: FxSpriteKind;
  tint?: string;
  className?: string;
  delayMs?: number;
  loop?: boolean;
  stepMs?: number;
}) {
  const frames = fxSequence(kind);
  const [i, setI] = useState(0);
  const [on, setOn] = useState(delayMs <= 0);
  useEffect(() => {
    setI(0);
    setOn(delayMs <= 0);
    let startTimer: number | null = null;
    let id: number | null = null;
    const begin = () => {
      setOn(true);
      if (frames.length <= 1) return;
      const step =
        stepMs ??
        (kind === "explosion" || kind === "flash"
          ? 40
          : kind === "smoke" || kind === "white_puff"
            ? 36
            : kind === "lightning" || kind === "slash"
              ? 45
              : 50);
      id = window.setInterval(() => {
        setI((n) => {
          if (n >= frames.length - 1) {
            if (loop) return 0;
            if (id != null) window.clearInterval(id);
            return n;
          }
          return n + 1;
        });
      }, step);
    };
    if (delayMs > 0) {
      startTimer = window.setTimeout(begin, delayMs);
    } else {
      begin();
    }
    return () => {
      if (startTimer != null) window.clearTimeout(startTimer);
      if (id != null) window.clearInterval(id);
    };
  }, [kind, frames.length, delayMs, loop, stepMs]);
  if (!on) return null;
  const src = frames[Math.min(i, frames.length - 1)];
  if (!src) return null;
  return (
    <span
      className={`fx-sprite-burst is-${kind}${loop ? " is-loop" : ""}${tint ? ` ${tint}` : ""}${className ? ` ${className}` : ""}`}
      aria-hidden
    >
      <img src={src} alt="" draggable={false} />
    </span>
  );
}

/** Удар огнём: взрыв + вспышка + дым + пламя из архива анимаций. */
function BurnImpactStack({ burstKey }: { burstKey: string }) {
  return (
    <span className="fx-burn-stack" aria-hidden>
      {burnImpactLayers().map((layer) => (
        <FxSpriteBurst
          key={`${burstKey}-${layer.kind}`}
          kind={layer.kind}
          delayMs={layer.delayMs}
          stepMs={layer.stepMs}
          className={layer.className}
          tint={layer.kind === "flame" ? "tint-flame" : undefined}
        />
      ))}
    </span>
  );
}

/** Длительность полёта снаряда — чтобы вспышка на цели совпала с ударом. */
function missileFlightMs(fx: BattleFx): number {
  if (typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return 160;
  }
  if (fx.kind === "spell" && fx.vfx === "burn") return 720;
  if (fx.kind === "lunge") {
    // Жрец тризны: дуга летит заметно медленнее обычного болта.
    if (fx.cardId === "funeral_priest") return 1100;
    const motion = fx.motion ?? "melee";
    if (motion === "bolt" && (fx.vfx === "burn" || fx.cardId && ["fire_gopnik", "inferno", "flamethrower", "fire_dragon"].includes(fx.cardId))) {
      return 700;
    }
    if (motion === "ranged") return 420;
    if (motion === "bolt") return 560;
  }
  if (fx.kind === "spell" && fx.vfx === "poison") return 620;
  return 520;
}

type DyingGhost = {
  key: string;
  side: "you" | "enemy";
  slot: number;
  cardId: string;
  /** Снимок юнита до смерти — иначе призрак рисует каталожные статы L1. */
  creature: CreatureInstance;
};

function ghostFromSnapshot(was: CreatureInstance): CreatureInstance {
  const maxHp =
    was.baseHealth +
    was.permHealth +
    (was.packBonus ?? 0) +
    (was.auraHp ?? 0);
  return {
    ...was,
    uid: `dying-${was.uid}`,
    // На лице — боевые статы апгрейда; HP не ниже 1, чтобы не мигало «0».
    attack: was.attack,
    health: Math.max(1, was.health > 0 ? was.health : maxHp),
    canAttack: false,
  };
}

/** Снаряд по DOM-точкам — WAAPI (iOS не любит var() в keyframes). */
function BattleMissile({
  className,
  kind,
  boardRef,
  fromSide,
  fromSlot,
  toSlot,
  hitHero,
  hitSlots,
  fromSky,
}: {
  className: string;
  kind: MissileVisualKind;
  boardRef: RefObject<HTMLDivElement | null>;
  fromSide: "you" | "enemy";
  fromSlot?: number;
  toSlot?: number;
  hitHero?: boolean;
  hitSlots?: number[];
  /** Туча стрел: падение сверху, не из оракула. */
  fromSky?: boolean;
}) {
  const elRef = useRef<HTMLSpanElement>(null);
  const [arcFrame, setArcFrame] = useState(0);

  useEffect(() => {
    if (kind !== "arc") return;
    let i = 0;
    const id = window.setInterval(() => {
      i = (i + 1) % MAGIC_ARC_FRAMES.length;
      setArcFrame(i);
    }, 95);
    return () => window.clearInterval(id);
  }, [kind]);

  useLayoutEffect(() => {
    const el = elRef.current;
    if (!el) return;
    let cancelled = false;
    let fly: Animation | null = null;
    let stick: Animation | null = null;
    let other: Animation | null = null;
    let raf = 0;

    const run = (attempt: number) => {
      if (cancelled) return;
      const board = boardRef.current;
      if (!board) {
        if (attempt < 8) raf = window.requestAnimationFrame(() => run(attempt + 1));
        return;
      }

      const boardRect = board.getBoundingClientRect();
      const mid = (node: Element | null) => {
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return {
          x: r.left + r.width / 2 - boardRect.left,
          y: r.top + r.height / 2 - boardRect.top,
        };
      };

      // Заклинание без fromSlot — из оракула кастера, не из случайного слота 2.
      const fromEl =
        fromSlot != null
          ? board.querySelector(`[data-board-drop="${fromSide}:${fromSlot}"]`)
          : board.querySelector(
              fromSide === "you"
                ? ".you-oracle-bar .oracle-block"
                : ".enemy-oracle-bar .oracle-block",
            );
      const toSide = fromSide === "you" ? "enemy" : "you";
      const targetSlot = hitSlots?.[0] ?? toSlot;
      const toEl = hitHero
        ? board.querySelector(
            fromSide === "you"
              ? ".enemy-oracle-bar .oracle-block"
              : ".you-oracle-bar .oracle-block",
          )
        : targetSlot != null
          ? board.querySelector(`[data-board-drop="${toSide}:${targetSlot}"]`)
          : null;

      // В PvP стол может приехать на кадр позже — подождём якоря, иначе стрела «из ниоткуда».
      if (!fromSky && (!mid(fromEl) || (!hitHero && targetSlot != null && !mid(toEl)))) {
        if (attempt < 10) {
          raf = window.requestAnimationFrame(() => run(attempt + 1));
          return;
        }
      }

      const toGuess = mid(toEl);
      const from = fromSky
        ? {
            x:
              (toGuess?.x ??
                boardRect.width * (0.12 + (targetSlot ?? 2) * 0.19)) +
              (Math.random() * 28 - 14),
            y: -12 - Math.random() * 36,
          }
        : mid(fromEl) ?? {
            x:
              boardRect.width *
              (fromSlot != null ? 0.12 + fromSlot * 0.19 : 0.5),
            y:
              fromSide === "you"
                ? boardRect.height * 0.72
                : boardRect.height * 0.28,
          };
      const to = mid(toEl) ?? {
        x: boardRect.width * (0.12 + (targetSlot ?? 2) * 0.19),
        y: hitHero
          ? fromSide === "you"
            ? boardRect.height * 0.06
            : boardRect.height * 0.94
          : fromSide === "you"
            ? boardRect.height * 0.28
            : boardRect.height * 0.72,
      };

      const angle =
        (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
      const embed = kind === "arrow" ? 10 : 0;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const stickX = to.x + (dx / len) * embed;
      const stickY = to.y + (dy / len) * embed;

      el.style.left = "0";
      el.style.top = "0";
      el.style.opacity = "1";
      el.style.visibility = "visible";
      const reduce =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (kind === "arrow") {
        const flyMs = reduce ? 160 : 420;
        const stickMs = reduce ? 200 : 780;
        fly = el.animate(
          [
            {
              transform: `translate(${from.x}px, ${from.y}px) rotate(${angle}deg) scale(0.75)`,
              opacity: 0.55,
            },
            {
              transform: `translate(${from.x}px, ${from.y}px) rotate(${angle}deg) scale(1)`,
              opacity: 1,
              offset: 0.08,
            },
            {
              transform: `translate(${stickX}px, ${stickY}px) rotate(${angle}deg) scale(1)`,
              opacity: 1,
            },
          ],
          {
            duration: flyMs,
            easing: "cubic-bezier(0.15, 0.7, 0.2, 1)",
            fill: "forwards",
          },
        );
        fly.finished
          .then(() => {
            if (cancelled) return;
            stick = el.animate(
              [
                {
                  transform: `translate(${stickX}px, ${stickY}px) rotate(${angle}deg)`,
                  opacity: 1,
                },
                {
                  transform: `translate(${stickX}px, ${stickY}px) rotate(${angle + 3}deg)`,
                  opacity: 1,
                  offset: 0.55,
                },
                {
                  transform: `translate(${stickX}px, ${stickY}px) rotate(${angle}deg)`,
                  opacity: 0,
                },
              ],
              { duration: stickMs, easing: "ease-out", fill: "forwards" },
            );
          })
          .catch(() => {});
        return;
      }

      if (kind === "fire") {
        const duration = reduce ? 180 : 700;
        const midX = from.x + (to.x - from.x) * 0.55;
        const midY = from.y + (to.y - from.y) * 0.55 - 22;
        other = el.animate(
          [
            {
              transform: `translate(${from.x}px, ${from.y}px) scale(0.7) rotate(-8deg)`,
              opacity: 0.3,
            },
            {
              transform: `translate(${from.x}px, ${from.y}px) scale(1) rotate(0deg)`,
              opacity: 1,
              offset: 0.1,
            },
            {
              transform: `translate(${midX}px, ${midY}px) scale(1.08) rotate(6deg)`,
              opacity: 1,
              offset: 0.5,
            },
            {
              transform: `translate(${to.x}px, ${to.y}px) scale(1.12) rotate(10deg)`,
              opacity: 1,
              offset: 0.84,
            },
            {
              transform: `translate(${to.x}px, ${to.y}px) scale(1.45) rotate(14deg)`,
              opacity: 0,
            },
          ],
          {
            duration,
            easing: "cubic-bezier(0.18, 0.7, 0.22, 1)",
            fill: "forwards",
          },
        );
        return;
      }

      // Аркана B (жрец тризны): спрайт без поворота — вспышка, не «палка».
      if (kind === "arc") {
        const duration = reduce ? 280 : 1100;
        other = el.animate(
          [
            {
              transform: `translate(${from.x}px, ${from.y}px) scale(0.45)`,
              opacity: 0.35,
            },
            {
              transform: `translate(${from.x}px, ${from.y}px) scale(0.95)`,
              opacity: 1,
              offset: 0.1,
            },
            {
              transform: `translate(${to.x}px, ${to.y}px) scale(1.2)`,
              opacity: 1,
              offset: 0.9,
            },
            {
              transform: `translate(${to.x}px, ${to.y}px) scale(0.55)`,
              opacity: 0,
            },
          ],
          {
            duration,
            easing: "cubic-bezier(0.22, 0.55, 0.28, 1)",
            fill: "forwards",
          },
        );
        return;
      }

      // Рогатка: только translate по прямой (rotate в том же transform
      // ломает траекторию в WAAPI — камень улетал мимо). Кручение — на .missile-sling-core.
      if (kind === "sling") {
        const duration = reduce ? 160 : 380;
        el.classList.add("is-sling-spinning");
        other = el.animate(
          [
            {
              transform: `translate(${from.x}px, ${from.y}px) scale(0.65)`,
              opacity: 0.5,
            },
            {
              transform: `translate(${from.x}px, ${from.y}px) scale(1)`,
              opacity: 1,
              offset: 0.08,
            },
            {
              transform: `translate(${to.x}px, ${to.y}px) scale(1.05)`,
              opacity: 1,
              offset: 0.9,
            },
            {
              transform: `translate(${to.x}px, ${to.y}px) scale(0.45)`,
              opacity: 0,
            },
          ],
          {
            duration,
            easing: "linear",
            fill: "forwards",
          },
        );
        other.finished
          .then(() => {
            el.classList.remove("is-sling-spinning");
          })
          .catch(() => {
            el.classList.remove("is-sling-spinning");
          });
        return;
      }

      const duration =
        reduce ? 180 : kind === "poison" ? 620 : kind === "water" ? 560 : 520;
      other = el.animate(
        [
          {
            transform: `translate(${from.x}px, ${from.y}px) scale(0.4)`,
            opacity: 0.35,
          },
          {
            transform: `translate(${from.x}px, ${from.y}px) scale(1.05)`,
            opacity: 1,
            offset: 0.1,
          },
          {
            transform: `translate(${to.x}px, ${to.y}px) scale(1.4)`,
            opacity: 0.85,
            offset: 0.82,
          },
          {
            transform: `translate(${to.x}px, ${to.y}px) scale(0.3)`,
            opacity: 0,
          },
        ],
        {
          duration,
          easing: "cubic-bezier(0.2, 0.75, 0.25, 1)",
          fill: "forwards",
        },
      );
    };

    raf = window.requestAnimationFrame(() => run(0));
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      fly?.cancel();
      stick?.cancel();
      other?.cancel();
    };
  }, [
    boardRef,
    className,
    kind,
    fromSide,
    fromSlot,
    toSlot,
    hitHero,
    hitSlots,
    fromSky,
  ]);

  return (
    <span ref={elRef} className={className} aria-hidden>
      {kind === "arrow" ? (
        <>
          <span className="missile-arrow-fletch" />
          <span className="missile-arrow-shaft" />
          <span className="missile-arrow-head" />
        </>
      ) : kind === "sling" ? (
        <>
          <span className="missile-sling-glow" aria-hidden />
          <span className="missile-sling-core" />
        </>
      ) : kind === "poison" ? (
        <>
          <span className="missile-poison-core" />
          <span className="missile-poison-drip" />
        </>
      ) : kind === "fire" ? (
        <>
          <span className="missile-fire-glow" aria-hidden />
          <span className="missile-fire-core" />
          <span className="missile-fire-spark" aria-hidden />
        </>
      ) : kind === "water" ? (
        <>
          <span className="missile-water-core" />
          <span className="missile-water-splash" />
        </>
      ) : kind === "bolt" ? (
        <>
          <span className="missile-arc-glow" aria-hidden />
          <span className="missile-arc-core" />
          <span className="missile-arc-spark" aria-hidden />
        </>
      ) : kind === "magic" ? (
        <>
          <span className="missile-magic-glow" aria-hidden />
          <span className="missile-magic-core" />
        </>
      ) : kind === "arc" ? (
        <img
          className="missile-arc-png"
          src={MAGIC_ARC_FRAMES[arcFrame] ?? MAGIC_ARC_FRAMES[0]}
          alt=""
          draggable={false}
        />
      ) : (
        <span className="missile-glow-core" />
      )}
    </span>
  );
}

/** Подписи «что сделало умение» над слотом / оракулом. */
function OraclePopupLayer({
  popups,
  boardRef,
}: {
  popups: OraclePopup[];
  boardRef: RefObject<HTMLDivElement | null>;
}) {
  const [pos, setPos] = useState<
    Record<string, { x: number; y: number }>
  >({});

  useLayoutEffect(() => {
    let cancelled = false;
    let raf = 0;
    const place = (attempt: number) => {
      if (cancelled) return;
      const board = boardRef.current;
      if (!board) {
        if (attempt < 8) raf = window.requestAnimationFrame(() => place(attempt + 1));
        return;
      }
      const br = board.getBoundingClientRect();
      const next: Record<string, { x: number; y: number }> = {};
      for (const p of popups) {
        const sel =
          p.slot == null
            ? p.side === "you"
              ? ".you-oracle-bar .oracle-face"
              : ".enemy-oracle-bar .oracle-face"
            : `[data-board-drop="${p.side}:${p.slot}"]`;
        const node = board.querySelector(sel);
        if (!node) continue;
        const r = node.getBoundingClientRect();
        next[p.key] = {
          x: r.left + r.width / 2 - br.left,
          y: r.top + r.height * 0.28 - br.top,
        };
      }
      if (!cancelled) setPos(next);
      if (Object.keys(next).length < popups.length && attempt < 10) {
        raf = window.requestAnimationFrame(() => place(attempt + 1));
      }
    };
    place(0);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [boardRef, popups]);

  if (!popups.length) return null;
  return (
    <div className="oracle-popup-layer" aria-hidden>
      {popups.map((p) => {
        const at = pos[p.key];
        if (!at) return null;
        return (
          <span
            key={p.key}
            className={`oracle-popup is-${p.tone}`}
            style={{ left: at.x, top: at.y }}
          >
            {p.text}
          </span>
        );
      })}
    </div>
  );
}

/** Луч умения оракула: короткий вверх от портрета → вниз на цель. */
function OracleCastBeam({
  fx,
  boardRef,
}: {
  fx: BattleFx;
  boardRef: RefObject<HTMLDivElement | null>;
}) {
  const [geom, setGeom] = useState<{
    color: string;
    up: { x: number; y: number };
    downs: Array<{ x: number; y: number; key: string }>;
  } | null>(null);

  useLayoutEffect(() => {
    let cancelled = false;
    let raf = 0;
    const run = (attempt: number) => {
      if (cancelled) return;
      const board = boardRef.current;
      if (!board) {
        if (attempt < 8) raf = window.requestAnimationFrame(() => run(attempt + 1));
        return;
      }
      const boardRect = board.getBoundingClientRect();
      const mid = (node: Element | null) => {
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return {
          x: r.left + r.width / 2 - boardRect.left,
          y: r.top + r.height / 2 - boardRect.top,
        };
      };
      const casterSel =
        fx.side === "you"
          ? ".you-oracle-bar .oracle-face"
          : ".enemy-oracle-bar .oracle-face";
      const caster = mid(board.querySelector(casterSel));
      if (!caster) {
        if (attempt < 10) raf = window.requestAnimationFrame(() => run(attempt + 1));
        return;
      }

      const ally = !!fx.allyTarget || fx.kind === "heal";
      const unitSide = ally
        ? fx.side
        : fx.side === "you"
          ? "enemy"
          : "you";
      const heroSel = ally
        ? fx.side === "you"
          ? ".you-oracle-bar .oracle-face"
          : ".enemy-oracle-bar .oracle-face"
        : fx.side === "you"
          ? ".enemy-oracle-bar .oracle-face"
          : ".you-oracle-bar .oracle-face";

      const downs: Array<{ x: number; y: number; key: string }> = [];
      const slots =
        Array.isArray(fx.hitSlots) && fx.hitSlots.length
          ? fx.hitSlots
          : fx.toSlot != null
            ? [fx.toSlot]
            : [];
      for (const slot of slots) {
        const pt = mid(
          board.querySelector(`[data-board-drop="${unitSide}:${slot}"]`),
        );
        if (pt) downs.push({ ...pt, key: `s${slot}` });
      }
      if (fx.hitHero || downs.length === 0) {
        const pt = mid(board.querySelector(heroSel)) ?? caster;
        downs.push({ ...pt, key: "hero" });
      }

      const school = fx.school;
      const color =
        school && school in SCHOOL_COLOR
          ? SCHOOL_COLOR[school as Faction]
          : "#c9a227";
      if (!cancelled) setGeom({ color, up: caster, downs });
    };
    raf = window.requestAnimationFrame(() => run(0));
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [boardRef, fx]);

  if (!geom) return null;
  return (
    <div
      className={`oracle-cast-layer school-${fx.school ?? "neutral"}`}
      style={{ ["--oracle-cast" as string]: geom.color }}
      aria-hidden
    >
      <span
        className="oracle-cast-up"
        style={{ left: geom.up.x, top: geom.up.y }}
      />
      {geom.downs.map((d, i) => (
        <span
          key={d.key}
          className="oracle-cast-down"
          style={{
            left: d.x,
            top: d.y,
            animationDelay: `${0.26 + i * 0.05}s`,
          }}
        />
      ))}
      {geom.downs.map((d, i) => (
        <span
          key={`imp-${d.key}`}
          className="oracle-cast-impact"
          style={{
            left: d.x,
            top: d.y,
            animationDelay: `${0.42 + i * 0.05}s`,
          }}
        />
      ))}
    </div>
  );
}

function BoardCard({
  creature,
  selected,
  targetable,
  ready,
  sleeping,
  lunge,
  nod,
  hit,
  poisonBurst,
  impact,
  playIn,
  summonCast,
  summonSchool,
  heal,
  oracleTarget,
  bunkerCast,
  dying,
  onClick,
}: {
  creature: CreatureInstance;
  selected?: boolean;
  targetable?: boolean;
  ready?: boolean;
  sleeping?: boolean;
  lunge?: boolean;
  /** Лёгкий кивок вместо укола (дальник / болт). */
  nod?: boolean;
  hit?: boolean;
  poisonBurst?: boolean;
  /** Эффект на цели: слэш / стрела / огонь / магия / яд / вода / разряд. */
  impact?: FxImpact | null;
  playIn?: boolean;
  /** Кастер призыва: сияние школы вверх. */
  summonCast?: boolean;
  summonSchool?: Faction | null;
  heal?: boolean;
  /** Цель активного умения оракула. */
  oracleTarget?: boolean;
  /** Каст «Я в домике» — купол раскрывается. */
  bunkerCast?: boolean;
  dying?: boolean;
  onClick: () => void;
}) {
  const poisoned = creature.statuses.some((st) => st.type === "poison");
  const burning = creature.statuses.some((st) => st.type === "burn");
  const bunkered = creature.statuses.some((st) => st.type === "bunker");
  const bunkerTurns =
    creature.statuses.find((st) => st.type === "bunker")?.amount ?? 0;
  const [lingerBurn, setLingerBurn] = useState(false);
  const lingerBurnTimer = useRef<number | null>(null);
  // Включаем хвост на ударе; таймер гашения — только после снятия impact.
  useEffect(() => {
    if (impact === "burn") {
      setLingerBurn(true);
      if (lingerBurnTimer.current != null) {
        window.clearTimeout(lingerBurnTimer.current);
        lingerBurnTimer.current = null;
      }
      return;
    }
    if (!lingerBurn) return;
    if (lingerBurnTimer.current != null) {
      window.clearTimeout(lingerBurnTimer.current);
    }
    lingerBurnTimer.current = window.setTimeout(() => {
      setLingerBurn(false);
      lingerBurnTimer.current = null;
    }, BURN_LINGER_MS);
    return () => {
      if (lingerBurnTimer.current != null) {
        window.clearTimeout(lingerBurnTimer.current);
        lingerBurnTimer.current = null;
      }
    };
  }, [impact, creature.uid, lingerBurn]);
  // Пузырьки только пока яд висит или идёт удар. Снятие яда гасит визуал сразу.
  const showPoison = poisoned || impact === "poison" || !!poisonBurst;
  const showBurn = burning || impact === "burn" || lingerBurn;
  const spriteKind = impactToSprite(impact);
  const glowSchool = summonSchool ?? null;
  const glowColor = glowSchool ? SCHOOL_COLOR[glowSchool] : undefined;
  return (
    <div
      className={[
        "board-card-wrap",
        selected ? "is-selected" : "",
        targetable ? "is-target" : "",
        ready ? "is-ready" : "",
        sleeping ? "is-sleeping" : "",
        lunge ? "is-lunge" : "",
        nod ? "is-nod" : "",
        hit ? "is-hit" : "",
        poisonBurst ? "is-poison-burst" : "",
        showPoison ? "has-poison" : "",
        showBurn ? "has-burn" : "",
        impact === "burn" || lingerBurn ? "is-burning" : "",
        impact === "magic" ? "is-magic-burn" : "",
        impact === "water" ? "is-water-hit" : "",
        impact === "shock" ? "is-shock-hit" : "",
        impact === "arrow" ? "is-arrow-hit" : "",
        impact === "slash" ? "is-slash-hit" : "",
        playIn ? "is-play-in" : "",
        summonCast ? "is-summon-caster" : "",
        glowSchool ? schoolTone(glowSchool) : "",
        heal ? "is-heal" : "",
        oracleTarget ? "is-oracle-target" : "",
        bunkered || bunkerCast ? "is-bunker" : "",
        bunkerCast ? "is-bunker-opening" : "",
        dying ? "is-dying" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={
        glowColor ? { ["--summon" as string]: glowColor } : undefined
      }
    >
      <CardView
        cardId={creature.cardId}
        board
        selected={selected}
        liveAttack={creature.attack}
        liveHealth={creature.health}
        maxAttack={
          creature.baseAttack + creature.permAttack + (creature.packBonus ?? 0)
        }
        maxHealth={
          creature.baseHealth +
          creature.permHealth +
          (creature.packBonus ?? 0) +
          (creature.auraHp ?? 0)
        }
        permAttack={creature.permAttack}
        permHealth={creature.permHealth}
        packBonus={creature.packBonus}
        statuses={creature.statuses}
        burning={showBurn}
        lured={!!creature.lure}
        canAttack={ready}
        nameOverride={creature.tokenName}
        upgradeLevel={
          creature.tokenName
            ? null
            : creature.upgradeLevel ??
              (isUpgradeableCard(creature.cardId)
                ? defaultUpgradeLevel(creature.cardId)
                : null)
        }
        hideUpgradePlan
        flippable
        onClick={onClick}
      />
      {sleeping && <span className="sleep-tag">сон</span>}
      {bunkered || bunkerCast ? (
        <span
          className={`fx-bunker-dome ${bunkerCast ? "is-opening" : "is-held"}`}
          aria-hidden
          title={
            bunkered
              ? `В домике · ещё ${bunkerTurns} ход.`
              : "Я в домике"
          }
        >
          <i className="dome-glow" />
          <i className="dome-shell" />
          <i className="dome-rim" />
          {bunkered ? (
            <span className="dome-turns">{bunkerTurns}</span>
          ) : null}
        </span>
      ) : null}
      {impact === "burn" ? (
        <BurnImpactStack burstKey={`${creature.uid}-burn-${impact}`} />
      ) : impact === "shock" ? (
        <span className="fx-shock-sparks" aria-hidden>
          <i className="bolt" />
          <i className="bolt" />
          <i className="bolt" />
          <i className="bolt" />
          <i className="bolt" />
          <i className="bolt" />
          <i className="dot" />
          <i className="dot" />
          <i className="dot" />
          <i className="dot" />
          <i className="dot" />
          <i className="dot" />
        </span>
      ) : impact === "magic" ? null : spriteKind && impact !== "poison" ? (
        <FxSpriteBurst
          key={`${creature.uid}-${impact}-${spriteKind}`}
          kind={spriteKind}
        />
      ) : null}
      {/* Яд: лёгкие CSS-пузырьки, пока статус висит (без loop-спрайтов). */}
      {showPoison ? (
        <span className="fx-poison-smoke" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : null}
      {/* Хил: зелёные крестики всплывают с карты (вампир / ангел / маг / спеллы). */}
      {heal ? (
        <span className="fx-heal-crosses" aria-hidden>
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </div>
  );
}

export function Battle({
  yourDeck,
  enemyDeck,
  yourHeroId = "hero_life",
  enemyHeroId = "hero_hell",
  yourName = "Ты",
  yourLevel = 1,
  enemyLevel = yourLevel,
  cardUpgrades,
  enemyCardUpgrades,
  oracleSkills,
  enemyOracleSkills,
  prepareBattle,
  allowRematch = true,
  exitPolicy = "free",
  resultExitLabel,
  rematchLabel = "Ещё раз",
  aiPersona,
  aiSeed,
  onRematch,
  network,
  externalState = null,
  remoteFx = null,
  onExit,
  onBattleEnd,
  onForfeitExit,
  enableBattleTutorial = false,
}: Props) {
  const bootBattle = () => {
    if (externalState) return externalState;
    const foeFaction = getHero(enemyHeroId).faction;
    const foeSkills =
      Array.isArray(enemyOracleSkills) &&
      enemyOracleSkills.some((id) => typeof id === "string" && id)
        ? enemyOracleSkills
        : botSkillsFor(
            foeFaction,
            enemyLevel,
            makeBotRng((aiSeed ?? 1) ^ 0x5a11),
          );
    const raw = createBattle(
      yourDeck,
      enemyDeck,
      yourHeroId,
      enemyHeroId,
      yourName,
      yourLevel,
      enemyLevel,
      "you",
      { youSkills: oracleSkills, enemySkills: foeSkills },
    );
    if (aiPersona) raw.aiPersona = aiPersona;
    if (aiSeed != null) raw.aiSeed = aiSeed;
    if (cardUpgrades) raw.youCardUpgrades = { ...cardUpgrades };
    if (enemyCardUpgrades) raw.enemyCardUpgrades = { ...enemyCardUpgrades };
    return prepareBattle ? prepareBattle(raw) : raw;
  };
  const [state, setState] = useState<BattleState>(() => bootBattle());
  const [tableBg] = useState(() =>
    pickBattleTable({
      school: getHero(yourHeroId).faction,
      seed: aiSeed ?? undefined,
    }),
  );
  const networkRef = useRef(network);
  networkRef.current = network;
  const [turnLeftSec, setTurnLeftSec] = useState<number | null>(null);
  const youLevelNow = state.you.level ?? yourLevel;
  const enemyLevelNow = state.enemy.level ?? enemyLevel;

  useEffect(() => {
    if (!network?.turnEndsAt || state.winner) {
      setTurnLeftSec(null);
      return;
    }
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((network.turnEndsAt! - Date.now()) / 1000),
      );
      setTurnLeftSec(left);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [network?.turnEndsAt, state.winner, state.active, state.turn]);
  const yourHero = getHero(state.you.heroId);
  const enemyHero = getHero(state.enemy.heroId);
  const [fx, setFx] = useState<BattleFx | null>(null);
  /** Пока снаряд летит — вспышку на цели не показываем. */
  const [impactReady, setImpactReady] = useState(true);
  const impactGateTimer = useRef<number | null>(null);
  const [dying, setDying] = useState<DyingGhost[]>([]);
  const dyingTimers = useRef<number[]>([]);
  /** Подписи эффекта умения оракула (+атака, −HP, УБРАН…). */
  const [oraclePopups, setOraclePopups] = useState<OraclePopup[]>([]);
  const oraclePopupTimers = useRef<number[]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [pvpAwaiting, setPvpAwaiting] = useState(false);
  // Снимается только «сдвинувшимся» снимком; отклонённый/потерянный ход
  // стол не двигает — без сторожа рука висела до конца таймера хода.
  useEffect(() => {
    if (!pvpAwaiting) return;
    const id = window.setTimeout(() => {
      setPvpAwaiting(false);
      try {
        networkRef.current?.sync?.();
      } catch {
        /* ignore */
      }
    }, 4000);
    return () => window.clearTimeout(id);
  }, [pvpAwaiting]);
  const [phase, setPhase] = useState<"you" | "enemy">(() =>
    externalState?.active === "enemy" ? "enemy" : "you",
  );
  const [sfxOff, setSfxOff] = useState(() => isSfxMuted());
  const [reward, setReward] = useState<BattleEndInfo | null>(null);
  const [entered, setEntered] = useState(false);
  const [showResult, setShowResult] = useState(false);
  /** Бальтазар: первая карта врага для обмена */
  const [balthSwapFrom, setBalthSwapFrom] = useState<number | null>(null);
  /** Страж: первый клик — кто принимает урон */
  const [guardianTankSlot, setGuardianTankSlot] = useState<number | null>(null);
  /** Марионетка: слот куклы врага */
  const [marionettePuppet, setMarionettePuppet] = useState<number | null>(null);
  /** Могильщик: индекс выбранной карты в грейве */
  const [gravePickIdx, setGravePickIdx] = useState<number | null>(null);
  /**
   * Банши/русалка/суккуб/леший: напротив по умолчанию бьют.
   * Режим «умение» — оглушить/усыпить/обмен и по клетке напротив.
   */
  const [flexIntent, setFlexIntent] = useState<"strike" | "skill">("strike");
  /** Гонец L2+: слот призыва выбран — ждём клик по союзнику для приказа. */
  const [courierPend, setCourierPend] = useState<{
    hand: number;
    slot: number;
  } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  /** Перетаскивание карты из руки на поле */
  const [handDrag, setHandDrag] = useState<{
    index: number;
    cardId: string;
    x: number;
    y: number;
    magnet: { side: "you" | "enemy"; slot: number | "hero" } | null;
  } | null>(null);
  /** Счётчик: без него дроп не срабатывает, если карта уже была выбрана в начале драга */
  const [dropSeq, setDropSeq] = useState(0);
  const handDragMoved = useRef(false);
  /** pending → scroll (вбок по карте) | drag (вверх на стол) */
  const handGestureMode = useRef<"pending" | "scroll" | "drag">("pending");
  const handDragStart = useRef<{
    x: number;
    y: number;
    index: number;
    cardId: string;
    pointerId: number;
  } | null>(null);
  const handDragUnbind = useRef<(() => void) | null>(null);
  const handZoneRef = useRef<HTMLDivElement | null>(null);
  const handDragGhostRef = useRef<HTMLDivElement | null>(null);
  const dropAfterSelectRef = useRef<{
    side: "you" | "enemy";
    slot: number | "hero";
  } | null>(null);

  const clearHandDragLock = () => {
    document.documentElement.classList.remove("is-hand-dragging");
  };

  const findBoardDropAt = (
    x: number,
    y: number,
    cardId?: string,
  ): {
    side: "you" | "enemy";
    slot: number | "hero";
    cx: number;
    cy: number;
  } | null => {
    const card = cardId ? getCard(cardId) : null;
    const live = stateRef.current;
    const allowSide = (side: string, slot: number) => {
      if (side !== "you" && side !== "enemy") return false;
      if (!Number.isFinite(slot) || slot < 0 || slot > 4) return false;
      // Существо — только в пустой свой слот
      if (card?.kind === "creature") {
        if (side !== "you") return false;
        if (live.you.slots[slot]) return false;
        return true;
      }
      // Заклинание без цели / с целью — пусть клик-логика разберёт; магнит к обеим сторонам
      return true;
    };

    let best: {
      side: "you" | "enemy";
      slot: number | "hero";
      dist: number;
      cx: number;
      cy: number;
    } | null = null;

    // Оракул/герой: приоритет, если палец прямо по портрету (магия «в лицо»)
    if (card?.kind === "spell") {
      for (const node of document.querySelectorAll("[data-hero-drop]")) {
        const side = node.getAttribute("data-hero-drop");
        if (side !== "you" && side !== "enemy") continue;
        const r = (node as HTMLElement).getBoundingClientRect();
        const inside =
          x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dist = (cx - x) * (cx - x) + (cy - y) * (cy - y);
        const radius = Math.max(64, Math.max(r.width, r.height) * 0.85);
        if (!inside && dist > radius * radius) continue;
        const score = inside ? dist * 0.15 : dist;
        if (!best || score < best.dist) {
          best = {
            side,
            slot: "hero",
            dist: score,
            cx,
            cy,
          };
        }
      }
    }

    for (const node of document.querySelectorAll("[data-board-drop]")) {
      const raw = node.getAttribute("data-board-drop") || "";
      const [side, slotStr] = raw.split(":");
      const slot = Number(slotStr);
      if (!allowSide(side, slot)) continue;
      const r = (node as HTMLElement).getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dist = (cx - x) * (cx - x) + (cy - y) * (cy - y);
      // Широкий магнит — на телефоне слоты мелкие
      const radius = Math.max(72, Math.max(r.width, r.height) * 1.35);
      if (dist > radius * radius) continue;
      if (!best || dist < best.dist) {
        best = {
          side: side as "you" | "enemy",
          slot,
          dist,
          cx,
          cy,
        };
      }
    }
    return best
      ? { side: best.side, slot: best.slot, cx: best.cx, cy: best.cy }
      : null;
  };

  useEffect(() => {
    return () => {
      handDragUnbind.current?.();
      handDragUnbind.current = null;
      clearHandDragLock();
    };
  }, []);
  /** Подсказки первого боя на тропе школы — один раз, любая школа. */
  const [tutorialStep, setTutorialStep] = useState<number | null>(() =>
    network || !enableBattleTutorial || hasSeenBattleTutorial() ? null : 0,
  );
  const [tutorialSpot, setTutorialSpot] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  /** Прицеливание активного умения оракула. */
  const [skillAim, setSkillAim] = useState<{
    skillId: string;
    mode: "enemy" | "ally" | "ally_empty" | "enemy_shift";
  } | null>(null);
  /** Читаемая карточка умения (лог на мобилке скрыт — туда не пишем). */
  const [skillInspect, setSkillInspect] = useState<{
    id: string;
    name: string;
    text: string;
    kind: "active" | "passive";
    side: "you" | "enemy";
    canCast: boolean;
  } | null>(null);
  const lock = useRef(false);
  const rewarded = useRef(false);
  /** Сколько своих заклинаний сыграли в этом бою (дейлики / одноразовые). */
  const spellsCastRef = useRef(0);
  /** Свой ход уже анимирован локально — серверный fx с тем же seq пропускаем. */
  const skipNextRemoteFxRef = useRef(false);
  const playedRemoteFxSeqRef = useRef(0);
  /** Чужой ход: стейт ждёт, пока FX «долетит», иначе −N раньше анимации. */
  const pendingExternalRef = useRef<BattleState | null>(null);
  const remoteFxPlayingRef = useRef(false);
  const remoteFxQueueRef = useRef<
    { fx: BattleFx; seq: number; atState: BattleState }[]
  >([]);
  const remoteFxPumpingRef = useRef(false);
  const battleMountedRef = useRef(true);
  const remoteFxRef = useRef(remoteFx);
  remoteFxRef.current = remoteFx;
  const onBattleEndRef = useRef(onBattleEnd);
  onBattleEndRef.current = onBattleEnd;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  useEffect(() => {
    battleMountedRef.current = true;
    const id = window.requestAnimationFrame(() => setEntered(true));
    return () => {
      battleMountedRef.current = false;
      window.cancelAnimationFrame(id);
    };
  }, []);

  const commitExternalState = (raw: BattleState) => {
    const matchOver = Boolean(raw.winner) || Boolean(network?.ended);
    const prev = stateRef.current;
    let next = raw;
    // Выбор руки/атакующего — чисто локальный UI. Снимки PvP всегда с
    // selected*=null (+ delayed broadcast 300/900ms), из‑за этого красная
    // подсветка целей гасла сразу. Держим прицеливание, пока ход ваш и
    // выбранная карта/юнит на месте.
    if (
      !matchOver &&
      next.active === "you" &&
      prev.active === "you" &&
      next.turn === prev.turn
    ) {
      const keepHand =
        prev.selectedHand != null &&
        prev.selectedHand >= 0 &&
        prev.selectedHand < next.you.hand.length &&
        prev.you.hand[prev.selectedHand] ===
          next.you.hand[prev.selectedHand]
          ? prev.selectedHand
          : null;
      const keepSlot =
        prev.selectedSlot != null &&
        prev.you.slots[prev.selectedSlot]?.uid != null &&
        prev.you.slots[prev.selectedSlot]?.uid ===
          next.you.slots[prev.selectedSlot]?.uid
          ? prev.selectedSlot
          : null;
      if (keepHand != null || keepSlot != null) {
        next = {
          ...next,
          selectedHand: keepHand,
          selectedSlot: keepSlot,
        };
      }
    }
    const before = stateRef.current;
    stateRef.current = next;
    setState(next);
    rememberDeaths(before, next);
    setPhase(next.active === "you" ? "you" : "enemy");
    // Не снимаем блок по каждому sync-снимку — только если стол реально сдвинулся.
    const moved =
      matchOver ||
      before.active !== next.active ||
      before.turn !== next.turn ||
      before.log[0] !== next.log[0] ||
      before.you.hp !== next.you.hp ||
      before.enemy.hp !== next.enemy.hp ||
      before.you.mana !== next.you.mana;
    if (moved) setPvpAwaiting(false);
    if (!matchOver && lock.current && next.active === "you") return;
    setBusy(false);
    lock.current = false;
  };

  const pumpRemoteFxQueue = async () => {
    if (remoteFxPumpingRef.current) return;
    remoteFxPumpingRef.current = true;
    remoteFxPlayingRef.current = true;
    while (
      battleMountedRef.current &&
      remoteFxQueueRef.current.length > 0
    ) {
      // Peek: снимаем только после полного проигрыша (Strict Mode / remount).
      const item = remoteFxQueueRef.current[0]!;
      const before = stateRef.current;
      const nextFx =
        item.fx.kind === "spell"
          ? enrichSpellFx(item.fx, before)
          : normalizeBattleFx(item.fx);
      unlockSfx();
      const flying =
        (nextFx.kind === "lunge" &&
          (nextFx.motion === "ranged" || nextFx.motion === "bolt")) ||
        (nextFx.kind === "spell" &&
          !!nextFx.vfx &&
          (!!nextFx.hitHero ||
            nextFx.toSlot != null ||
            (Array.isArray(nextFx.hitSlots) && nextFx.hitSlots.length > 0)) &&
          shouldFlyMissile(nextFx));
      const oracleCast = !!nextFx.oracleCast;
      if (impactGateTimer.current != null) {
        window.clearTimeout(impactGateTimer.current);
        impactGateTimer.current = null;
      }
      if (!battleMountedRef.current) break;
      setImpactReady(false);
      if (oracleCast) {
        impactGateTimer.current = window.setTimeout(() => {
          setImpactReady(true);
          impactGateTimer.current = null;
        }, ORACLE_CAST_IMPACT_MS);
      }
      const foeSpell = nextFx.kind === "spell" && !!nextFx.cardId;
      // Заклинание: сначала крупно в лицо, стол (ряд магии) — после.
      const windup = oracleCast
        ? ORACLE_CAST_IMPACT_MS
        : foeSpell
          ? 1100
          : flying
            ? missileFlightMs(nextFx)
            : nextFx.kind === "lunge"
              ? nextFx.motion === "melee" || !nextFx.motion
                ? 220
                : 180
              : nextFx.kind === "play"
                ? 160
                : 140;
      setFx(nextFx);
      playActionSfx(nextFx, before);
      await sleep(windup);
      if (!battleMountedRef.current) break;
      setImpactReady(true);
      // Стол этого удара — не «последний пакет», иначе очередь разъезжается.
      commitExternalState(item.atState);
      if (pendingExternalRef.current === item.atState) {
        pendingExternalRef.current = null;
      }
      if (oracleCast) showOraclePopups(before, item.atState);
      const arrow = flying && nextFx.motion === "ranged";
      const totalHold = oracleCast
        ? ORACLE_CAST_MS + 80
        : foeSpell
          ? 1400
          : arrow
            ? Math.max(1200, windup + 780)
            : nextFx.hitHero && nextFx.kind !== "heal"
              ? 1100
              : flying
                ? Math.max(1000, windup + 480)
                : nextFx.kind === "lunge"
                  ? 800
                  : nextFx.kind === "play"
                    ? 700
                    : 800;
      await sleep(Math.max(100, totalHold - windup));
      if (!battleMountedRef.current) break;
      setFx(null);
      remoteFxQueueRef.current.shift();
      await sleep(40);
    }
    remoteFxPlayingRef.current = false;
    remoteFxPumpingRef.current = false;
    if (!battleMountedRef.current) return;
    if (remoteFxQueueRef.current.length > 0) {
      void pumpRemoteFxQueue();
      return;
    }
    if (pendingExternalRef.current) {
      commitExternalState(pendingExternalRef.current);
      pendingExternalRef.current = null;
    }
  };

  useEffect(() => {
    if (remoteFxQueueRef.current.length > 0) void pumpRemoteFxQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!externalState) return;
    const rfx = remoteFxRef.current;
    const deferFoeFx =
      Boolean(network) &&
      ((!!rfx &&
        rfx.seq > playedRemoteFxSeqRef.current &&
        !skipNextRemoteFxRef.current) ||
        remoteFxQueueRef.current.length > 0 ||
        remoteFxPlayingRef.current);
    // Пока очередь/FX хода — не двигаем стол (иначе стрела теряет якоря).
    if (deferFoeFx) {
      pendingExternalRef.current = externalState;
      setPhase(externalState.active === "you" ? "you" : "enemy");
      return;
    }
    commitExternalState(externalState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    externalState,
    externalState?.active,
    externalState?.turn,
    externalState?.log[0],
    externalState?.you?.mana,
    externalState?.enemy?.mana,
    externalState?.you?.hp,
    externalState?.enemy?.hp,
    network?.ended,
    remoteFx?.seq,
  ]);

  // PvP: очередь FX — доигрываем каждый кадр, пакеты сеть/React не рвут стрелы.
  useEffect(() => {
    if (!remoteFx || !network) return;
    if (remoteFx.seq <= playedRemoteFxSeqRef.current) return;
    playedRemoteFxSeqRef.current = remoteFx.seq;
    if (skipNextRemoteFxRef.current) {
      skipNextRemoteFxRef.current = false;
      if (pendingExternalRef.current) {
        commitExternalState(pendingExternalRef.current);
        pendingExternalRef.current = null;
      } else if (remoteFx.atState) {
        commitExternalState(remoteFx.atState);
      }
      return;
    }
    // Не режем по side==="you": при сбое flip зритель всё равно должен увидеть крупную магию.
    const atState =
      remoteFx.atState ??
      pendingExternalRef.current ??
      externalState ??
      stateRef.current;
    remoteFxQueueRef.current.push({
      fx: remoteFx.fx,
      seq: remoteFx.seq,
      atState,
    });
    if (pendingExternalRef.current === atState) {
      pendingExternalRef.current = null;
    }
    void pumpRemoteFxQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteFx?.seq, network]);

  useLayoutEffect(() => {
    if (tutorialStep == null || state.winner) {
      setTutorialSpot(null);
      return;
    }
    const tip = BATTLE_TUTORIAL_TIPS[tutorialStep];
    if (!tip) {
      setTutorialSpot(null);
      return;
    }
    const measure = () => {
      let el = document.querySelector(
        `[data-tut="${tip.target}"]`,
      ) as HTMLElement | null;
      if (!el && (tip.target === "hand-card" || tip.target === "card-flip")) {
        el =
          (document.querySelector(
            `[data-tut="hand-card"]`,
          ) as HTMLElement | null) ||
          (document.querySelector(
            `[data-tut="hand"]`,
          ) as HTMLElement | null);
      }
      if (!el) {
        setTutorialSpot(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 2 && r.height < 2) {
        setTutorialSpot(null);
        return;
      }
      const pad = 10;
      setTutorialSpot({
        top: r.top - pad,
        left: r.left - pad,
        width: r.width + pad * 2,
        height: r.height + pad * 2,
      });
    };
    measure();
    const raf = window.requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [tutorialStep, state.winner, state.you.hand.length]);

  useEffect(() => {
    if (!state.winner || rewarded.current) return;
    // PvP: оверлей по server winner; ended желателен, но не обязателен.
    rewarded.current = true;
    const localWon = state.winner === "you";
    let cancelled = false;
    let exitTimer: number | undefined;
    let fallbackTimer: number | undefined;

    void (async () => {
      let skipToExit = false;
      let displayWon = localWon;
      try {
        const spells = spellsCastRef.current;
        if (spells > 0) {
          trackSpellCastsForDailies(spells);
          trackLifetimeSpellCasts(spells);
        }
        const info = await onBattleEndRef.current?.(localWon);
        if (cancelled) return;
        if (info?.skipResultToExit) {
          skipToExit = true;
        } else if (info) {
          displayWon = Boolean(info.won);
          setReward(info);
        }
      } catch {
        /* награды не должны блокировать табличку */
      }
      if (cancelled) return;
      if (skipToExit) {
        if (displayWon) sfxWin();
        else sfxLose();
        exitTimer = window.setTimeout(() => onExitRef.current(), 700);
        void fadeOutBattleMusic(500);
        return;
      }
      let shown = false;
      const reveal = () => {
        if (shown || cancelled) return;
        shown = true;
        setShowResult(true);
        if (displayWon) sfxWin();
        else sfxLose();
      };
      fallbackTimer = window.setTimeout(reveal, 1400);
      void fadeOutBattleMusic(900).finally(() => {
        if (fallbackTimer != null) window.clearTimeout(fallbackTimer);
        reveal();
      });
    })();

    return () => {
      cancelled = true;
      if (exitTimer != null) window.clearTimeout(exitTimer);
      if (fallbackTimer != null) window.clearTimeout(fallbackTimer);
    };
  }, [state.winner, network?.ended]);

  // Жребий больше не блокирует руку/ход — только лог на столе.
  const actionBlocked =
    busy ||
    pvpAwaiting ||
    !!state.winner ||
    state.active !== "you";

  useEffect(() => {
    if (actionBlocked || state.active !== "you") setSkillAim(null);
  }, [actionBlocked, state.active]);

  const spellMode = spellTargetMode(state);
  const marionettePuppetUnit =
    marionettePuppet != null ? state.enemy.slots[marionettePuppet] : null;
  const marionetteRanged = !!(
    marionettePuppetUnit &&
    marionetteIsRanged(marionettePuppetUnit.cardId, marionettePuppetUnit)
  );
  const attackTargets = useMemo(() => {
    if (state.selectedSlot == null) return new Set<string>();
    return new Set(validAttackTargets(state, state.selectedSlot).map(String));
  }, [state]);

  const runLocked = async (fn: () => Promise<void>) => {
    if (lock.current || busy) return;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      setFx(null);
      setBusy(false);
      lock.current = false;
    }
  };

  const rememberDeaths = (before: BattleState, after: BattleState) => {
    const ghosts: DyingGhost[] = [];
    const stamp = Date.now();
    for (const side of ["you", "enemy"] as const) {
      for (let i = 0; i < 5; i++) {
        const was = before[side].slots[i];
        const now = after[side].slots[i];
        if (was && !now) {
          ghosts.push({
            key: `${side}-${i}-${was.uid}-${stamp}`,
            side,
            slot: i,
            cardId: was.cardId,
            creature: ghostFromSnapshot(was),
          });
        }
      }
    }
    if (!ghosts.length) return;
    setDying((prev) => [...prev, ...ghosts]);
    const t = window.setTimeout(() => {
      setDying((prev) => prev.filter((g) => !ghosts.some((x) => x.key === g.key)));
    }, 700);
    dyingTimers.current.push(t);
  };

  const showOraclePopups = (before: BattleState, after: BattleState) => {
    const pops = collectOraclePopups(before, after);
    if (!pops.length) return;
    setOraclePopups((prev) => [...prev, ...pops]);
    const t = window.setTimeout(() => {
      setOraclePopups((prev) =>
        prev.filter((p) => !pops.some((x) => x.key === p.key)),
      );
    }, 1700);
    oraclePopupTimers.current.push(t);
  };

  useEffect(() => {
    return () => {
      for (const t of dyingTimers.current) window.clearTimeout(t);
      dyingTimers.current = [];
      for (const t of oraclePopupTimers.current) window.clearTimeout(t);
      oraclePopupTimers.current = [];
      if (impactGateTimer.current != null) {
        window.clearTimeout(impactGateTimer.current);
        impactGateTimer.current = null;
      }
    };
  }, []);

  const playFx = async (
    rawFx: BattleFx,
    /** Применить к актуальному state (не к устаревшему из замыкания клика). */
    run: (s: BattleState) => BattleState,
    holdMs = 900,
    netAction?: NetAction,
  ) => {
    unlockSfx();
    const before = stateRef.current;
    const nextFx =
      rawFx.kind === "spell"
        ? enrichSpellFx(rawFx, before)
        : normalizeBattleFx(rawFx);
    const isSpellCard = nextFx.kind === "spell" && !!nextFx.cardId;
    const oracleCast = !!nextFx.oracleCast;
    const instant =
      (nextFx.kind === "spell" || nextFx.kind === "heal") && !oracleCast;
    const online = Boolean(networkRef.current);
    const flying =
      (nextFx.kind === "lunge" &&
        (nextFx.motion === "ranged" || nextFx.motion === "bolt")) ||
      (nextFx.kind === "spell" &&
        !!nextFx.vfx &&
        (!!nextFx.hitHero ||
          nextFx.toSlot != null ||
          (Array.isArray(nextFx.hitSlots) && nextFx.hitSlots.length > 0)) &&
        shouldFlyMissile(nextFx));
    if (impactGateTimer.current != null) {
      window.clearTimeout(impactGateTimer.current);
      impactGateTimer.current = null;
    }
    if (flying) {
      setImpactReady(false);
      const flight = missileFlightMs(nextFx);
      impactGateTimer.current = window.setTimeout(() => {
        setImpactReady(true);
        impactGateTimer.current = null;
      }, flight);
    } else if (oracleCast) {
      setImpactReady(false);
      impactGateTimer.current = window.setTimeout(() => {
        setImpactReady(true);
        impactGateTimer.current = null;
      }, ORACLE_CAST_IMPACT_MS);
    } else {
      setImpactReady(true);
    }
    setFx(nextFx);
    playActionSfx(nextFx, before);
    if (
      isSpellCard &&
      (nextFx.side === "you" || nextFx.side == null)
    ) {
      spellsCastRef.current += 1;
    }
    const apply = () => {
      // PvP: тот же applyPvpAction, что на сервере. Без «подождать 1.6с» —
      // иначе handIndex устаревает, доп. мана не списывается и откатывается.
      if (networkRef.current) {
        const action =
          typeof netAction === "function"
            ? netAction(stateRef.current)
            : netAction;
        if (!action) {
          console.error("[battle] PvP без типизированного хода");
          alog("pvp", "apply.missingAction", { fx: nextFx.kind });
          setFx(null);
          return stateRef.current;
        }
        // Только сервер двигает стол. Локальный apply давал «я вижу свои ходы,
        // соперник — нет», если пакет/прокси потерялся.
        try {
          skipNextRemoteFxRef.current = true;
          networkRef.current.sendAction(action);
          setPvpAwaiting(true);
          alog("pvp", "send.ok", {
            kind: (action as { kind?: string }).kind,
          });
        } catch (e) {
          console.error("[battle] net send fail:", e);
          skipNextRemoteFxRef.current = false;
          alog("error", "pvp.send.fail", {
            err: e instanceof Error ? e.message : String(e),
          });
          setFx(null);
          return stateRef.current;
        }
        // Стол ещё с сервера — локальный preview, чтобы подписи не ждали пакет.
        if (oracleCast) {
          try {
            showOraclePopups(before, run(before));
          } catch {
            /* ignore preview */
          }
        }
        return stateRef.current;
      }
      let after: BattleState;
      try {
        after = run(stateRef.current);
        alog("battle", "apply.ok", {
          fx: nextFx.kind,
          cardId: nextFx.cardId,
          turn: after.turn,
          active: after.active,
          winner: after.winner,
          log0: after.log[0],
        });
      } catch (e) {
        console.error("[battle] apply fail:", e);
        alog("error", "battle.apply.fail", {
          err: e instanceof Error ? e.message : String(e),
          fx: nextFx.kind,
        });
        setFx(null);
        return stateRef.current;
      }
      stateRef.current = after;
      setState(after);
      rememberDeaths(before, after);
      if (oracleCast) showOraclePopups(before, after);
      playResultSfx(before, after);
      return after;
    };
    // В сети ход сразу — анимация после.
    // Своя магия коротко; чужая на клиенте зрителя идёт через remoteFx (~1.4с).
    const ownSpell = isSpellCard && nextFx.side === "you";
    if (online) {
      // Стрела/болт: сначала полёт, потом commit на сервер — иначе снимок
      // стола рвёт якоря и снаряд «пропадает» у обоих.
      if (flying && nextFx.kind === "lunge") {
        await sleep(missileFlightMs(nextFx));
      } else if (oracleCast) {
        await sleep(ORACLE_CAST_IMPACT_MS);
      }
      apply();
      const arrowStick = flying && nextFx.motion === "ranged";
      const fireBolt =
        flying &&
        (missileVisual(nextFx) === "fire" || nextFx.vfx === "burn");
      const hold = oracleCast
        ? Math.max(holdMs, ORACLE_CAST_MS)
        : ownSpell
          ? Math.max(holdMs, 1200)
          : instant
            ? Math.max(holdMs, 900)
            : flying
              ? Math.max(
                  holdMs,
                  nextFx.hitHero && nextFx.kind !== "heal"
                    ? 1600
                    : fireBolt
                      ? 1100
                      : arrowStick
                        ? 1400
                        : 1200,
                )
              : nextFx.hitHero && nextFx.kind !== "heal"
                ? Math.max(holdMs, 1400)
                : holdMs;
      await sleep(
        flying && nextFx.kind === "lunge"
          ? Math.max(280, hold - missileFlightMs(nextFx))
          : oracleCast
            ? Math.max(280, hold - ORACLE_CAST_IMPACT_MS)
            : hold,
      );
      setFx(null);
      await sleep(ownSpell ? 80 : 200);
      return;
    }
    if (isSpellCard) {
      if (ownSpell) {
        apply();
        await sleep(Math.max(holdMs, 480));
        setFx(null);
        await sleep(80);
        return;
      }
      // Враг: сначала карта, потом эффект — успеть глянуть.
      const hold = Math.max(holdMs, 3000);
      await sleep(1600);
      apply();
      await sleep(hold - 1600);
      setFx(null);
      await sleep(280);
      return;
    }
    if (oracleCast) {
      await sleep(ORACLE_CAST_IMPACT_MS);
      apply();
      await sleep(Math.max(holdMs, ORACLE_CAST_MS) - ORACLE_CAST_IMPACT_MS);
      setFx(null);
      await sleep(180);
      return;
    }
    if (instant) {
      apply();
      await sleep(Math.max(holdMs, 1200));
      setFx(null);
      await sleep(220);
      return;
    }
    const faceHit = !!nextFx.hitHero && nextFx.kind !== "heal";
    const arrowStick = flying && nextFx.motion === "ranged";
    const fireBolt =
      flying &&
      (missileVisual(nextFx) === "fire" || nextFx.vfx === "burn");
    const hold = flying
      ? Math.max(
          holdMs,
          faceHit
            ? 1700
            : fireBolt
              ? Math.max(1100, Math.floor(BURN_LINGER_MS * 0.55))
              : arrowStick
                ? 1500
                : nextFx.vfx === "poison"
                  ? 1400
                  : 1200,
        )
      : faceHit
        ? Math.max(holdMs, 1800)
        : holdMs;
    await sleep(Math.floor(hold * (flying ? 0.45 : 0.4)));
    apply();
    await sleep(Math.floor(hold * (flying ? 0.55 : 0.6)));
    setFx(null);
    await sleep(faceHit ? 320 : 200);
  };

  const isEnemyLog = (line: string) =>
    line.startsWith("Соперник") ||
    line.startsWith("Ход соперника") ||
    line.startsWith("AI");

  const enemyLog = state.log.filter(isEnemyLog).slice(0, 20);
  const youLog = state.log.filter((line) => !isEnemyLog(line)).slice(0, 20);

  const pushHint = (text: string) => {
    setState((s) => ({
      ...s,
      log: [text, ...s.log].slice(0, 12),
    }));
  };

  /** Не крутить анимацию, если маны не хватает — сразу понятный текст. */
  const assertHandMana = (
    handIndex: number,
    opts?: { clearHand?: boolean },
  ): boolean => {
    const cardId = state.you.hand[handIndex]!;
    const card = getCard(cardId);
    const cost = battleManaCost(state, cardId);
    if (canPay(state.you.mana, cost)) return true;
    const msg = `Недостаточно маны для «${card.name}» (нужно ${formatManaCost(cost)})`;
    setState((s) => {
      const base = opts?.clearHand ? selectHand(s, null) : s;
      return { ...base, log: [msg, ...base.log].slice(0, 12) };
    });
    return false;
  };

  const onHandClick = (i: number) => {
    if (actionBlocked) return;
    setGuardianTankSlot(null);
    setMarionettePuppet(null);
    setBalthSwapFrom(null);
    setCourierPend(null);
    const card = getCard(state.you.hand[i]);
    if (!assertHandMana(i)) return;
    if (card.kind === "spell") {
      const need = spellTargetMode({ ...state, selectedHand: i });
      // Без цели (доп. мана, доп. карта…): 1-й клик — выбор, 2-й — каст.
      // Иначе «посмотреть» = сразу сработала.
      if (!need) {
        if (state.selectedHand !== i) {
          setState(selectHand(state, i));
          return;
        }
        const cardId = state.you.hand[i]!;
        void runLocked(async () => {
          await playFx(
            { side: "you", kind: "spell", cardId },
            (s) => {
              const idx =
                s.you.hand[i] === cardId
                  ? i
                  : s.you.hand.indexOf(cardId);
              if (idx < 0) return s;
              return playCard(s, idx, null);
            },
            1400,
            (s) => {
              const idx =
                s.you.hand[i] === cardId
                  ? i
                  : s.you.hand.indexOf(cardId);
              if (idx < 0) return null;
              return { kind: "playCard", handIndex: idx, slotIndex: null };
            },
          );
        });
        return;
      }
      setState(selectHand(state, state.selectedHand === i ? null : i));
      return;
    }
    setState(selectHand(state, state.selectedHand === i ? null : i));
  };

  const angelHealing =
    state.selectedSlot != null && angelHealReady(state, state.selectedSlot);
  const mageReady =
    state.selectedSlot != null && mageFlexReady(state, state.selectedSlot);
  const paladinReady =
    state.selectedSlot != null && paladinFlexReady(state, state.selectedSlot);
  const gravediggerReady =
    state.selectedSlot != null &&
    gravediggerFlexReady(state, state.selectedSlot);
  const graveEntries = useMemo(
    () => recentGraveCreatures(state.you.graveyard, 12),
    [state.you.graveyard],
  );
  const graveCreatureTotal = useMemo(
    () =>
      state.you.graveyard.filter((id) => {
        try {
          return getCard(id).kind === "creature";
        } catch {
          return false;
        }
      }).length,
    [state.you.graveyard],
  );
  const graveReviveReady = gravediggerReady && gravePickIdx != null;
  const tritonSummoning =
    state.selectedSlot != null && tritonFlexReady(state, state.selectedSlot);
  const mermaidReady =
    state.selectedSlot != null && mermaidFlexReady(state, state.selectedSlot);
  const succubusReady =
    state.selectedSlot != null && succubusFlexReady(state, state.selectedSlot);
  const anglerReady =
    state.selectedSlot != null && anglerFlexReady(state, state.selectedSlot);
  // Затопление не тратит удар: кнопка доступна, пока у левиафана есть касты.
  const floodSlot = state.you.slots.findIndex((_, i) =>
    leviathanFloodReady(state, i),
  );
  const floodLeft = floodSlot >= 0 ? leviathanFloodLeft(state, floodSlot) : 0;
  const infernoReady =
    state.selectedSlot != null && infernoFlexReady(state, state.selectedSlot);
  const bansheeReady =
    state.selectedSlot != null && bansheeFlexReady(state, state.selectedSlot);
  const balthazarReady =
    state.selectedSlot != null && balthazarFlexReady(state, state.selectedSlot);
  const necroReady =
    state.selectedSlot != null && necroFlexReady(state, state.selectedSlot);
  const hornetQueenReady =
    state.selectedSlot != null &&
    hornetQueenFlexReady(state, state.selectedSlot);
  const leshyReady =
    state.selectedSlot != null && leshyFlexReady(state, state.selectedSlot);
  const leshyEnemyReady =
    state.selectedSlot != null &&
    leshyEnemySwapReady(state, state.selectedSlot);
  const moveReady =
    state.selectedSlot != null && moveFlexReady(state, state.selectedSlot);

  const onYourSlot = (i: number) => {
    if (skillAim?.mode === "ally") {
      if (actionBlocked) return;
      if (!state.you.slots[i]) {
        pushHint("Нужно своё существо");
        return;
      }
      if (unitImmuneToOracleSkills(state.you.slots[i]!)) {
        pushHint("Цель невосприимчива к заклинаниям");
        return;
      }
      fireOracleSkill(skillAim.skillId, i);
      return;
    }
    if (skillAim?.mode === "ally_empty") {
      if (actionBlocked) return;
      if (state.you.slots[i]) {
        pushHint("Нужна пустая клетка");
        return;
      }
      fireOracleSkill(skillAim.skillId, i);
      return;
    }
    if (actionBlocked) return;

    const creature = state.you.slots[i];

    // Марионетка: дальник лечит / ближник бьёт твоего
    if (
      state.selectedHand != null &&
      spellMode === "marionette" &&
      marionettePuppet != null &&
      creature
    ) {
      const hand = state.selectedHand;
      const target = { kind: "ally_unit" as const, slot: i };
      if (!marionetteTargetOk(state, marionettePuppet, target)) {
        pushHint("Эта цель недоступна для выбранной куклы");
        return;
      }
      if (!assertHandMana(hand, { clearHand: true })) {
        setMarionettePuppet(null);
        return;
      }
      const puppet = marionettePuppet;
      setMarionettePuppet(null);
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            cardId: state.you.hand[hand],
            hitSlots: [i],
          },
          (s) => playMarionette(s, hand, puppet, target),
          1600,
          {
            kind: "marionette",
            handIndex: hand,
            puppetSlot: puppet,
            target,
          },
        );
      });
      return;
    }

    if (
      state.selectedHand != null &&
      creature &&
      (spellMode === "ally" || spellMode === "ally_pair")
    ) {
      const spellId = state.you.hand[state.selectedHand];
      if (
        spellId &&
        spellBlockedByImmunity(
          getCard(spellId).school,
          creature.cardId,
          creature,
        )
      ) {
        pushHint(`${getCard(creature.cardId).name} невосприимчив к заклинаниям`);
        return;
      }
    }

    // Страж: два своих — сначала кто принимает урон, потом подопечный
    if (state.selectedHand != null && spellMode === "ally_pair" && creature) {
      const hand = state.selectedHand;
      if (guardianTankSlot == null) {
        setGuardianTankSlot(i);
        pushHint(
          `Страж: ${getCard(creature.cardId).name} — теперь кликни подопечного`,
        );
        return;
      }
      if (guardianTankSlot === i) {
        setGuardianTankSlot(null);
        pushHint("Выбор стража сброшен");
        return;
      }
      const tank = guardianTankSlot;
      if (!assertHandMana(hand, { clearHand: true })) {
        setGuardianTankSlot(null);
        return;
      }
      setGuardianTankSlot(null);
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            cardId: state.you.hand[hand],
            hitSlots: [tank, i],
          },
          (s) => playGuardianBond(s, hand, tank, i),
          1400,
          { kind: "guardianBond", handIndex: hand, tankSlot: tank, wardSlot: i },
        );
      });
      return;
    }

    // Заклинание на союзника — только если выбран режим ally
    if (state.selectedHand != null && spellMode === "ally" && creature) {
      const hand = state.selectedHand;
      const spellId = state.you.hand[hand];
      if (!allyValidForSpell(spellId, creature.cardId)) {
        setState({
          ...state,
          log: [
            spellId === "undead_bonus"
              ? "Бонус нежити: цель должна быть нежитью"
              : "Цель не подходит для этого заклинания",
            ...state.log,
          ].slice(0, 10),
        });
        return;
      }
      if (!assertHandMana(hand)) return;
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            cardId: state.you.hand[hand],
            toSlot: i,
            hitSlots: [i],
          },
          (s) => playCard(s, hand, i),
          1400,
          { kind: "playCard", handIndex: hand, slotIndex: i },
        );
      });
      return;
    }

    // Призыв только в пустой слот
    if (state.selectedHand != null && !creature) {
      const card = getCard(state.you.hand[state.selectedHand]);
      if (card.kind === "creature") {
        const hand = state.selectedHand;
        if (!assertHandMana(hand)) return;
        const cardId = state.you.hand[hand]!;
        if (courierPlayNeedsOrder(state, cardId)) {
          setCourierPend({ hand, slot: i });
          pushHint("Гонец: кликни союзника без удара — отдать приказ");
        return;
      }
        void runLocked(async () => {
          await playFx(
            { side: "you", kind: "play", toSlot: i, cardId },
            (s) => playCard(s, hand, i),
            850,
            { kind: "playCard", handIndex: hand, slotIndex: i },
          );
        });
        return;
      }
    }

    // Гонец: приказ союзнику после выбора слота призыва
    if (courierPend && creature) {
      const { hand, slot } = courierPend;
      if (!courierOrderTargetOk(state, slot, i)) {
        pushHint("Приказ: нужен союзник, который уже бил или спит");
        return;
      }
      setCourierPend(null);
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "play",
            toSlot: slot,
            cardId: state.you.hand[hand],
          },
          (s) => playCard(s, hand, slot, i),
          850,
          {
            kind: "playCard",
            handIndex: hand,
            slotIndex: slot,
            orderTarget: i,
          },
        );
      });
      return;
    }

    // Хилл ангела по союзнику
    if (
      state.selectedSlot != null &&
      angelHealReady(state, state.selectedSlot) &&
      creature
    ) {
      const from = state.selectedSlot;
      void runLocked(async () => {
        await playFx(
          { side: "you", kind: "heal", fromSlot: from, toSlot: i },
          (s) => healWithAngel(s, from, i),
          900,
          { kind: "healAngel", fromSlot: from, toSlot: i },
        );
      });
        return;
      }

    // Маг жизни: +1 HP навсегда другому союзнику
    if (
      state.selectedSlot != null &&
      state.selectedSlot !== i &&
      mageFlexReady(state, state.selectedSlot) &&
      creature
    ) {
      const from = state.selectedSlot;
      void runLocked(async () => {
        await playFx(
          { side: "you", kind: "heal", fromSlot: from, toSlot: i },
          (s) => buffWithMage(s, from, i),
          900,
          { kind: "buffMage", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Паладин: щит союзнику
    if (
      state.selectedSlot != null &&
      state.selectedSlot !== i &&
      paladinFlexReady(state, state.selectedSlot) &&
      creature
    ) {
      const from = state.selectedSlot;
      void runLocked(async () => {
        await playFx(
          { side: "you", kind: "heal", fromSlot: from, toSlot: i },
          (s) => shieldWithPaladin(s, from, i),
          900,
          { kind: "shieldPaladin", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Леший: обмен ATK↔HP у союзника
    if (
      state.selectedSlot != null &&
      state.selectedSlot !== i &&
      leshyReady &&
      creature
    ) {
      const from = state.selectedSlot;
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
            hitSlots: [i],
          },
          (s) => swapStatsWithLeshy(s, from, "you", i),
          900,
          { kind: "swapLeshy", fromSlot: from, side: "you", toSlot: i },
        );
      });
      return;
    }

    // Валькирия / Акулит: перемещение на пустой свой слот
    if (
      state.selectedSlot != null &&
      moveFlexReady(state, state.selectedSlot) &&
      !creature
    ) {
      const from = state.selectedSlot;
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "play",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
          },
          (s) => moveUnitToEmptySlot(s, from, i),
          850,
          { kind: "moveUnit", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Тритон: призвать Акулита в пустой слот
    if (
      state.selectedSlot != null &&
      tritonFlexReady(state, state.selectedSlot) &&
      !creature
    ) {
      const from = state.selectedSlot;
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "play",
            fromSlot: from,
            toSlot: i,
            cardId: "aquilite",
            summonCast: true,
          },
          (s) => summonAquiliteWithTriton(s, from, i),
          1000,
          { kind: "summonAquilite", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Некромант: призвать Скелета в пустой слот
    if (
      state.selectedSlot != null &&
      necroFlexReady(state, state.selectedSlot) &&
      !creature
    ) {
      const from = state.selectedSlot;
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "play",
            fromSlot: from,
            toSlot: i,
            cardId: "skeleton",
            summonCast: true,
          },
          (s) => summonSkeletonWithNecro(s, from, i),
          1000,
          { kind: "summonSkeleton", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Матка шершней: создать Шершня-воина в пустой слот
    if (
      state.selectedSlot != null &&
      hornetQueenFlexReady(state, state.selectedSlot) &&
      !creature
    ) {
      const from = state.selectedSlot;
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "play",
            fromSlot: from,
            toSlot: i,
            cardId: "hornet_warrior",
            summonCast: true,
          },
          (s) => summonHornetWithQueen(s, from, i),
          1000,
          { kind: "summonHornet", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Могильщик: выбранная карта грейва → пустой слот
    if (
      state.selectedSlot != null &&
      gravediggerFlexReady(state, state.selectedSlot) &&
      !creature
    ) {
      if (gravePickIdx == null) {
        pushHint("Сначала кликни карту в грейве (слева от руки)");
        return;
      }
      const from = state.selectedSlot;
      const pick = graveEntries.find((e) => e.index === gravePickIdx);
      const gyId = pick?.cardId;
      const gyIdx = gravePickIdx;
      setGravePickIdx(null);
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "play",
            fromSlot: from,
            toSlot: i,
            cardId: gyId ?? "skeleton",
            summonCast: true,
          },
          (s) => reviveWithGravedigger(s, from, i, gyIdx),
          1000,
          {
            kind: "reviveGravedigger",
            fromSlot: from,
            graveIndex: gyIdx,
            toSlot: i,
          },
        );
      });
      return;
    }

    // Арбитр уже выбран → повторный клик = Вердикт (все 1/1 кроме него)
    if (
      creature &&
      state.selectedSlot === i &&
      arbiterFlexReady(state, i)
    ) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: i,
            cardId: creature.cardId,
            hitSlots: [0, 1, 2, 3, 4],
          },
          (s) => verdictWithArbiter(s, i),
          1100,
          { kind: "verdictArbiter", fromSlot: i },
        );
      });
      return;
    }

    // Единорог уже выбран → повторный клик = разбить заклинание врага
    if (
      creature &&
      state.selectedSlot === i &&
      unicornFlexReady(state, i)
    ) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: i,
            cardId: creature.cardId,
          },
          (s) => breakSpellWithUnicorn(s, i),
          700,
          { kind: "breakUnicorn", fromSlot: i },
        );
      });
      return;
    }

    // Маг уже выбран → повторный клик = +1 HP себе навсегда
    if (
      creature &&
      state.selectedSlot === i &&
      mageFlexReady(state, i)
    ) {
      void runLocked(async () => {
        await playFx(
          { side: "you", kind: "heal", fromSlot: i, toSlot: i },
          (s) => buffWithMage(s, i, i),
          900,
          { kind: "buffMage", fromSlot: i, toSlot: i },
        );
      });
      return;
    }

    // Выбор атакующего (сбрасывает карту из руки)
    if (creature?.canAttack) {
      setBalthSwapFrom(null);
      setGravePickIdx(null);
      setFlexIntent("strike");
      setState(selectSlot(state, state.selectedSlot === i ? null : i));
      return;
    }

    if (creature && !creature.canAttack) {
      pushHint(
        `${getCard(creature.cardId).name}: ещё «спит» — атака со следующего хода`,
      );
      return;
    }

    if (state.selectedHand != null) {
      pushHint("Для призыва нужен пустой свой слот");
    }
  };

  const faceEnemyHero = (from: number) => {
    const preview = attackFxPreview(state, from, "hero");
    void runLocked(async () => {
      await playFx(preview, (s) => attackWith(s, from, "hero"), 1000, {
        kind: "attack",
        fromSlot: from,
        target: "hero",
      });
    });
  };

  const fireOracleSkill = (
    skillId: string,
    targetSlot?: number | null,
    extra?: { toSlot?: number | null; healAll?: boolean },
  ) => {
    setSkillAim(null);
    try {
      castOracleSkill(stateRef.current, {
        skillId,
        targetSlot,
        toSlot: extra?.toSlot,
        healAll: extra?.healAll,
      });
    } catch (e) {
      pushHint(e instanceof Error ? e.message : "Умение недоступно");
      return;
    }
    void runLocked(async () => {
      const healAll = !!extra?.healAll;
      const allyOccupied = healAll
        ? stateRef.current.you.slots
            .map((c, i) => (c ? i : -1))
            .filter((i) => i >= 0)
        : undefined;
      const previewFx = buildOracleSkillFx("you", skillId, {
        targetSlot,
        toSlot: extra?.toSlot,
        healAll,
        allyOccupiedSlots: allyOccupied,
        enemyOccupiedSlots: stateRef.current.enemy.slots
          .map((c, i) => (c ? i : -1))
          .filter((i) => i >= 0),
      });
      await playFx(
        previewFx,
        (s) =>
          castOracleSkill(s, {
            skillId,
            targetSlot,
            toSlot: extra?.toSlot,
            healAll: extra?.healAll,
          }),
        ORACLE_CAST_MS + 120,
        {
          kind: "oracleSkill",
          skillId,
          targetSlot: targetSlot ?? null,
          toSlot: extra?.toSlot ?? null,
          healAll: extra?.healAll,
        },
      );
    });
  };

  const onOracleSkillClick = (skillId: string) => {
    if (actionBlocked) return;
    if (skillAim?.skillId === skillId) {
      setSkillAim(null);
      pushHint("Прицел снят");
      return;
    }
    const def = getSkill(skillId);
    if (!def || def.kind !== "active") return;
    if (state.you.oracleSkillUsed?.[skillId]) {
      pushHint("Умение уже использовано");
      return;
    }
    if (state.you.oracleActiveUsedThisTurn) {
      pushHint("За ход — одно активное умение");
      return;
    }
    if (def.target === "none") {
      fireOracleSkill(skillId, null);
      return;
    }
    if (def.target === "enemy_unit" || def.target === "enemy_unit_or_hero") {
      setSkillAim({ skillId, mode: "enemy" });
      pushHint(
        def.target === "enemy_unit_or_hero"
          ? `«${def.name}»: юнит врага или его оракул`
          : `«${def.name}»: кликни существо врага`,
      );
      return;
    }
    if (def.target === "empty_ally_slot") {
      setSkillAim({ skillId, mode: "ally_empty" });
      pushHint(`«${def.name}»: пустая своя клетка`);
      return;
    }
    setSkillAim({ skillId, mode: "ally" });
    pushHint(`«${def.name}»: кликни своё существо`);
  };

  const onEnemySlot = (i: number) => {
    if (actionBlocked) return;

    if (skillAim?.mode === "enemy") {
      if (!state.enemy.slots[i]) {
        pushHint("Нужно существо врага");
      return;
      }
      if (unitImmuneToOracleSkills(state.enemy.slots[i]!)) {
        pushHint("Цель невосприимчива к заклинаниям");
        return;
      }
      fireOracleSkill(skillAim.skillId, i);
      return;
    }
    if (skillAim?.mode === "enemy_shift") {
      // phase 2 unused for now
    }

    // Марионетка: 1) кукла 2) цель удара (сосед / любой для дальних)
    if (state.selectedHand != null && spellMode === "marionette") {
      const hand = state.selectedHand;
      const enemyUnit = state.enemy.slots[i];
      if (marionettePuppet == null) {
        if (!enemyUnit) {
          pushHint("Марионетка: кликни существо врага");
          return;
        }
        setMarionettePuppet(i);
        pushHint(
          `Кукла: ${getCard(enemyUnit.cardId).name} — теперь кликни цель (сосед / враг / герой / свой для лучника)`,
        );
        return;
      }
      if (marionettePuppet === i) {
        setMarionettePuppet(null);
        pushHint("Выбор куклы сброшен");
        return;
      }
      if (!enemyUnit) {
        pushHint("Пустой слот — некого бить");
        return;
      }
      const target = { kind: "enemy_unit" as const, slot: i };
      if (!marionetteTargetOk(state, marionettePuppet, target)) {
        const pup = state.enemy.slots[marionettePuppet];
        pushHint(
          pup && !marionetteIsRanged(pup.cardId)
            ? "Ближник бьёт только соседа слева/справа (или твою карту/оракула)"
            : "Эта цель недоступна",
        );
        return;
      }
      if (!assertHandMana(hand, { clearHand: true })) {
        setMarionettePuppet(null);
        return;
      }
      const puppet = marionettePuppet;
      setMarionettePuppet(null);
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            cardId: state.you.hand[hand],
            hitSlots: [puppet, i],
          },
          (s) => playMarionette(s, hand, puppet, target),
          1600,
          {
            kind: "marionette",
            handIndex: hand,
            puppetSlot: puppet,
            target,
          },
        );
      });
      return;
    }

    if (
      state.selectedHand != null &&
      (spellMode === "enemy" || spellMode === "enemy_or_hero")
    ) {
      const hand = state.selectedHand;
      const spellId = state.you.hand[hand];
      const target = state.enemy.slots[i];
      if (
        spellId &&
        target &&
        spellBlockedByImmunity(getCard(spellId).school, target.cardId, target)
      ) {
        pushHint(`${getCard(target.cardId).name} невосприимчив к этому заклинанию`);
        return;
      }
      if (!assertHandMana(hand, { clearHand: true })) return;
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            cardId: state.you.hand[hand],
            hitSlots: [i],
          },
          (s) => playCard(s, hand, i),
          1400,
          { kind: "playCard", handIndex: hand, slotIndex: i },
        );
      });
      return;
    }

    if (state.selectedSlot == null) {
      pushHint("Сначала кликни своё существо с зелёной рамкой");
      return;
    }
    const from = state.selectedSlot;
    const enemyUnit = state.enemy.slots[i];

    // Леший ур.3: обмен ATK↔HP у врага (не удар напротив без умения)
    if (leshyEnemyReady && enemyUnit && (flexIntent === "skill" || i !== from)) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
            hitSlots: [i],
          },
          (s) => swapStatsWithLeshy(s, from, "enemy", i),
          900,
          { kind: "swapLeshy", fromSlot: from, side: "enemy", toSlot: i },
        );
      });
      return;
    }

    const wantSkill = flexIntent === "skill";

    // Режим «умение»: русалка — усыпить (в т.ч. напротив), не женщину
    if (
      wantSkill &&
      mermaidReady &&
      enemyUnit &&
      !isFemaleWarrior(enemyUnit.cardId)
    ) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
          },
          (s) => sleepWithMermaid(s, from, i),
          900,
          { kind: "sleepMermaid", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Режим «умение»: суккуб — усыпить цель (в т.ч. напротив)
    if (
      wantSkill &&
      succubusReady &&
      enemyUnit
    ) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
          },
          (s) => sleepWithSuccubus(s, from, i),
          900,
          { kind: "sleepSuccubus", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Удильщик: Приманка — враг следующим ударом обязан бить удильщика.
    // «Умение» — в т.ч. напротив; иначе приманка только на не-напротив (там удар).
    if (
      anglerReady &&
      enemyUnit &&
      (wantSkill || i !== from)
    ) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
          },
          (s) => lureWithAngler(s, from, i),
          900,
          { kind: "lureAngler", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Режим «умение»: банши — оглушить любое существо (в т.ч. напротив)
    if (wantSkill && bansheeReady && enemyUnit) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
          },
          (s) => stunWithBanshee(s, from, i),
          900,
          { kind: "stunBanshee", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Режим «умение»: инферно — дыхание (cleave) раз за бой
    if (wantSkill && infernoReady && enemyUnit) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "lunge",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
            vfx: "burn",
          },
          (s) => cleaveBreathWithInferno(s, from, i),
          900,
          { kind: "cleaveInferno", fromSlot: from, toSlot: i },
        );
      });
      return;
    }

    // Режим «удар» или без выбора: старое поведение для НЕ напротив
    if (
      !wantSkill &&
      mermaidReady &&
      enemyUnit &&
      i !== from &&
      !isFemaleWarrior(enemyUnit.cardId)
    ) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
          },
          (s) => sleepWithMermaid(s, from, i),
          900,
          { kind: "sleepMermaid", fromSlot: from, toSlot: i },
        );
      });
      return;
    }
    if (
      !wantSkill &&
      succubusReady &&
      enemyUnit &&
      i !== from &&
      enemyUnit
    ) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
          },
          (s) => sleepWithSuccubus(s, from, i),
          900,
          { kind: "sleepSuccubus", fromSlot: from, toSlot: i },
        );
      });
      return;
    }
    if (!wantSkill && bansheeReady && enemyUnit && i !== from) {
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            fromSlot: from,
            toSlot: i,
            cardId: state.you.slots[from]!.cardId,
          },
          (s) => stunWithBanshee(s, from, i),
          900,
          { kind: "stunBanshee", fromSlot: from, toSlot: i },
        );
      });
      return;
    }
    // В режиме умения не бить — только скилл
    if (
      wantSkill &&
      (bansheeReady ||
        mermaidReady ||
        succubusReady ||
        infernoReady ||
        anglerReady)
    ) {
      pushHint("Режим умения: кликни подходящую цель врага (можно напротив)");
      return;
    }

    // Бальтазар: обмен двух карт врага (напротив без режима обмена = удар)
    if (balthazarReady && enemyUnit) {
      const isFrontAttack =
        balthSwapFrom == null && attackTargets.has(String(i));
      if (!isFrontAttack) {
        if (balthSwapFrom == null) {
          setBalthSwapFrom(i);
          pushHint(
            `Бальтазар: выбрана ${getCard(enemyUnit.cardId).name} — кликни вторую карту врага`,
          );
          return;
        }
        if (balthSwapFrom === i) {
          setBalthSwapFrom(null);
          pushHint("Обмен сброшен");
          return;
        }
        const a = balthSwapFrom;
        setBalthSwapFrom(null);
        void runLocked(async () => {
          await playFx(
            {
              side: "you",
              kind: "spell",
              fromSlot: from,
              cardId: state.you.slots[from]!.cardId,
            },
            (s) => swapEnemyWithBalthazar(s, from, a, i),
            900,
            { kind: "swapBalthazar", fromSlot: from, a, b: i },
          );
        });
        return;
      }
    }

    // Удар по существу
    if (attackTargets.has(String(i)) && enemyUnit) {
      const preview = attackFxPreview(state, from, i);
      void runLocked(async () => {
        await playFx(preview, (s) => attackWith(s, from, i), 1000, {
          kind: "attack",
          fromSlot: from,
          target: i,
        });
      });
      return;
    }

    // Пустой слот / «в лицо»: лучник и ближник без блокера бьют героя
    if (attackTargets.has("hero") && !state.enemy.slots[i]) {
      faceEnemyHero(from);
      return;
    }

    const c = state.you.slots[from];
    const pat = c
      ? PATTERN_LABEL[
          upgradeAttackPattern(
            c.cardId,
            c.upgradeLevel ?? defaultUpgradeLevel(c.cardId),
            getCard(c.cardId).attackPattern ?? "melee",
          )
        ]
      : "";
    pushHint(`Эта цель недоступна (${pat}). Кликни подсвеченную красным`);
  };

  const onEnemyHero = () => {
    if (actionBlocked) return;

    if (skillAim?.mode === "enemy") {
      const def = getSkill(skillAim.skillId);
      if (def?.target === "enemy_unit_or_hero" || def?.target === "none") {
        fireOracleSkill(skillAim.skillId, null);
        return;
      }
      pushHint("Нужно существо врага");
      return;
    }

    if (state.selectedHand != null && spellMode === "enemy_or_hero") {
      const hand = state.selectedHand;
      if (!assertHandMana(hand, { clearHand: true })) return;
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            cardId: state.you.hand[hand],
            hitHero: true,
          },
          (s) => playCard(s, hand, null),
          1400,
          { kind: "playCard", handIndex: hand, slotIndex: null },
        );
      });
      return;
    }

    if (
      state.selectedHand != null &&
      spellMode === "marionette" &&
      marionettePuppet != null
    ) {
      const hand = state.selectedHand;
      const target = { kind: "enemy_hero" as const };
      if (!marionetteTargetOk(state, marionettePuppet, target)) {
        pushHint("Ближник не бьёт героя врага — бей соседа или твою карту/оракула");
        return;
      }
      if (!assertHandMana(hand, { clearHand: true })) {
        setMarionettePuppet(null);
        return;
      }
      const puppet = marionettePuppet;
      setMarionettePuppet(null);
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            cardId: state.you.hand[hand],
            hitHero: true,
          },
          (s) => playMarionette(s, hand, puppet, target),
          1600,
          {
            kind: "marionette",
            handIndex: hand,
            puppetSlot: puppet,
            target,
          },
        );
      });
      return;
    }

    if (state.selectedSlot == null) {
      pushHint("Сначала выбери своё существо для атаки");
      return;
    }
    if (!attackTargets.has("hero")) {
      pushHint("Герой недоступен — бей существо с красной рамкой");
      return;
    }
    faceEnemyHero(state.selectedSlot);
  };

  const onYourHero = () => {
    if (actionBlocked) return;

    if (
      state.selectedHand != null &&
      spellMode === "marionette" &&
      marionettePuppet != null
    ) {
      const hand = state.selectedHand;
      const target = { kind: "ally_hero" as const };
      if (!marionetteTargetOk(state, marionettePuppet, target)) {
        pushHint("Эта цель недоступна для куклы");
        return;
      }
      if (!assertHandMana(hand, { clearHand: true })) {
        setMarionettePuppet(null);
        return;
      }
      const puppet = marionettePuppet;
      setMarionettePuppet(null);
      void runLocked(async () => {
        await playFx(
          {
            side: "you",
            kind: "spell",
            cardId: state.you.hand[hand],
            hitHero: true,
          },
          (s) => playMarionette(s, hand, puppet, target),
          1600,
          {
            kind: "marionette",
            handIndex: hand,
            puppetSlot: puppet,
            target,
          },
        );
      });
      return;
    }

    if (state.selectedSlot == null || !mageFlexReady(state, state.selectedSlot)) {
      return;
    }
    const from = state.selectedSlot;
    void runLocked(async () => {
      await playFx(
        { side: "you", kind: "heal", fromSlot: from, hitHero: true },
        (s) => buffWithMage(s, from, "hero"),
        900,
        { kind: "buffMage", fromSlot: from, toSlot: "hero" },
      );
    });
  };

  const readyForwardCount = useMemo(() => {
    if (state.active !== "you" || state.winner) return 0;
    let n = 0;
    for (let i = 0; i < 5; i++) {
      if (forwardAttackTarget(state, i) != null) n += 1;
    }
    return n;
  }, [state]);

  const onAttackAll = () => {
    if (actionBlocked) return;
    if (readyForwardCount === 0) {
      pushHint("Нет существ, готовых атаковать вперёд");
      return;
    }
    void runLocked(async () => {
      unlockSfx();
      let s = state;
      for (let i = 0; i < 5; i++) {
        s = stateRef.current;
        const target = forwardAttackTarget(s, i);
        if (target == null) continue;
        const preview = attackFxPreview(s, i, target);
        const nextFx = normalizeBattleFx(preview);
        setFx(nextFx);
        playActionSfx(nextFx, s);
        const fly =
          nextFx.motion === "ranged" || nextFx.motion === "bolt"
            ? missileFlightMs(nextFx)
            : 0;
        if (fly) await sleep(fly);
        else await sleep(280);
        const action: PvpAction = {
          kind: "attack",
          fromSlot: i,
          target,
        };
        if (networkRef.current) {
          const stamp = stateRef.current.log[0];
          try {
            skipNextRemoteFxRef.current = true;
            networkRef.current.sendAction(action);
            setPvpAwaiting(true);
          } catch {
            skipNextRemoteFxRef.current = false;
            setFx(null);
            break;
          }
          // Ждём серверный снимок — без локального apply.
          const deadline = Date.now() + 2500;
          while (Date.now() < deadline) {
            await sleep(80);
            if (stateRef.current.log[0] !== stamp) break;
            if (stateRef.current.winner) break;
          }
          await sleep(nextFx.motion === "ranged" ? 700 : 220);
          setFx(null);
          if (stateRef.current.winner || stateRef.current.enemy.hp <= 0) break;
          continue;
        }
        const before = s;
        const after = attackWith(s, i, target);
        const over = Boolean(after.winner) || after.enemy.hp <= 0;
        s = after;
        stateRef.current = s;
        setState(s);
        rememberDeaths(before, s);
        playResultSfx(before, s);
        setFx(null);
        await sleep(180);
        if (over) break;
      }
    });
  };

  const onEndTurn = () => {
    if (actionBlocked) return;
    setGravePickIdx(null);
    void runLocked(async () => {
      unlockSfx();
      setPhase("enemy");
      sfxTurn();

      if (networkRef.current) {
        setPvpAwaiting(true);
        try {
          skipNextRemoteFxRef.current = true;
          networkRef.current.sendAction({ kind: "endTurn" });
        } catch (e) {
          console.error("[battle] endTurn send fail:", e);
          skipNextRemoteFxRef.current = false;
          setPvpAwaiting(false);
        }
        await sleep(400);
        return;
      }

      try {
        let before = stateRef.current;
        let s = endPlayerTurn(stateRef.current);
        stateRef.current = s;
        setState(s);
        playResultSfx(before, s);
        await sleep(450);

        // шаги соперника — по одному, чуть бодрее (раньше было очень томно)
        for (let n = 0; n < 20; n++) {
          let step: ReturnType<typeof takeAiStep>;
          try {
            step = takeAiStep(s);
          } catch (e) {
            console.error("[battle] takeAiStep failed:", e);
            break;
          }
          if (!step) break;
          const stepFx =
            step.fx.kind === "spell"
              ? enrichSpellFx(step.fx, s)
              : normalizeBattleFx(step.fx);
          const isSpellCard = stepFx.kind === "spell" && !!stepFx.cardId;
          const hitFace =
            !!stepFx.hitHero &&
            stepFx.kind !== "heal" &&
            stepFx.side === "enemy";
          const flying =
            (stepFx.kind === "lunge" &&
              (stepFx.motion === "ranged" || stepFx.motion === "bolt")) ||
            (stepFx.kind === "spell" &&
              !!stepFx.vfx &&
              stepFx.vfx !== "burn" &&
              (!!stepFx.hitHero ||
                stepFx.toSlot != null ||
                (Array.isArray(stepFx.hitSlots) &&
                  stepFx.hitSlots.length > 0)));
          // Удар в оракула / спелл чуть дольше — чтобы было ясно, отчего урон.
          const hold = isSpellCard
            ? 2200
            : hitFace
              ? 1400
              : flying
                ? 1100
                : stepFx.kind === "lunge"
                  ? 950
                  : stepFx.kind === "play"
                    ? 850
                    : stepFx.kind === "spell"
                      ? 1100
                      : 650;
          setFx(stepFx);
          try {
            playActionSfx(stepFx, s);
          } catch (e) {
            console.error("[battle] enemy sfx failed:", e);
          }
          if (isSpellCard) {
            // Карта сначала появляется, эффект — после анимации.
            await sleep(900);
            before = s;
            s = step.state;
            stateRef.current = s;
            setState(s);
            rememberDeaths(before, s);
            playResultSfx(before, s);
            await sleep(Math.max(550, hold - 900));
          } else {
            await sleep(Math.floor(hold * 0.35));
            before = s;
            s = step.state;
            stateRef.current = s;
            setState(s);
            rememberDeaths(before, s);
            playResultSfx(before, s);
            await sleep(Math.floor(hold * 0.55));
          }
          setFx(null);
          await sleep(hitFace || isSpellCard ? 280 : 160);
          if (s.winner) break;
        }

        if (!s.winner) {
          before = s;
          s = endEnemyTurn(s);
          stateRef.current = s;
          setState(s);
          playResultSfx(before, s);
          sfxTurn();
        }
      } catch (e) {
        console.error("[battle] enemy turn failed:", e);
        try {
          const cur = stateRef.current;
          if (!cur.winner && cur.active === "enemy") {
            const recovered = endEnemyTurn(cur);
            stateRef.current = recovered;
            setState(recovered);
          }
        } catch (e2) {
          console.error("[battle] enemy turn recovery failed:", e2);
        }
      } finally {
        setFx(null);
        if (!stateRef.current.winner) setPhase("you");
        else setPhase(stateRef.current.active === "you" ? "you" : "enemy");
      }
      await sleep(250);
    });
  };

  const impactOnTarget = (
    slot: number,
    cardSide: "you" | "enemy",
  ): FxImpact | null => {
    if (!fx) return null;
    if (!impactReady && (shouldFlyMissile(fx) || !!fx.oracleCast)) return null;
    const targeted =
      fx.hitSlots?.includes(slot) ||
      fx.toSlot === slot ||
      (fx.kind === "lunge" && fx.hitHero !== true && fx.toSlot === slot);
    if (!targeted) return null;

    const unit =
      cardSide === "you" ? state.you.slots[slot] : state.enemy.slots[slot];
    if (unit && fx.oracleCast && fx.kind !== "heal" && !fx.allyTarget) {
      if (unitImmuneToOracleSkills(unit)) return null;
    }
    if (unit && fx.kind === "spell" && fx.cardId) {
      try {
        if (
          spellBlockedByImmunity(
            getCard(fx.cardId).school,
            unit.cardId,
            unit,
          )
        ) {
          return null;
        }
      } catch {
        /* ignore */
      }
    }

    if (fx.oracleCast) {
      const ally = !!fx.allyTarget || fx.kind === "heal";
      if (ally ? cardSide !== fx.side : cardSide === fx.side) return null;
      if (fx.kind === "heal") return "heal";
      return resolveImpactKind(fx) ?? "magic";
    }

    // Оффенсив всегда на ЧУЖУЮ сторону.
    const offensiveSpell =
      fx.kind === "spell" &&
      (fx.vfx === "poison" ||
        fx.vfx === "burn" ||
        fx.vfx === "water" ||
        fx.vfx === "arrow" ||
        fx.vfx === "shock" ||
        fx.vfx === "magic" ||
        fx.vfx === "slash");
    if (fx.kind === "lunge" || offensiveSpell) {
      if (cardSide === fx.side) return null;
    } else if (fx.kind === "heal" || fx.kind === "spell") {
      if (cardSide !== fx.side) return null;
    }

    if (fx.kind === "heal") return "heal";

    // Стрелы только летят — без «палок» на карте.
    if (fx.kind === "lunge" && (fx.motion ?? "melee") === "ranged") {
      return null;
    }
    if (fx.kind === "spell" && fx.vfx === "arrow") return null;

    const kind = resolveImpactKind(fx);
    if (kind === "arrow") return null;
    return kind;
  };

  const playLandingSlots = (side: "you" | "enemy"): number[] => {
    if (!fx || fx.kind !== "play" || fx.side !== side) return [];
    const out: number[] = [];
    if (fx.toSlot != null) out.push(fx.toSlot);
    if (fx.hitSlots) {
      for (const s of fx.hitSlots) {
        if (!out.includes(s)) out.push(s);
      }
    }
    return out;
  };

  const summonSchoolOf = (side: "you" | "enemy"): Faction | null => {
    if (!fx || fx.kind !== "play" || fx.side !== side) return null;
    return fx.school ?? null;
  };

  /** Призыв умением или выход из руки — не перемещение валькирии. */
  const isSummonPlayFx = (side: "you" | "enemy") =>
    !!fx &&
    fx.kind === "play" &&
    fx.side === side &&
    (!!fx.summonCast || fx.fromSlot == null);

  const oracleTargetsSlot = (side: "you" | "enemy", slot: number) => {
    if (!fx?.oracleCast) return false;
    const unitSide =
      fx.allyTarget || fx.kind === "heal"
        ? fx.side
        : fx.side === "you"
          ? "enemy"
          : "you";
    if (unitSide !== side) return false;
    return fx.toSlot === slot || !!fx.hitSlots?.includes(slot);
  };

  const yourFx = (slot: number) => {
    const attacking =
      fx?.side === "you" && fx.kind === "lunge" && fx.fromSlot === slot;
    const motion = fx?.motion ?? "melee";
    const impact = impactOnTarget(slot, "you");
    const landing = playLandingSlots("you");
    const school = summonSchoolOf("you");
    const summonPlay = isSummonPlayFx("you");
    const oracleTarget = oracleTargetsSlot("you", slot);
    // Красная тряска только когда ВРАГ бьёт эту карту.
    // Не на kind:"play": иначе призыв врага в слот N трясёт твою карту напротив.
    return {
      lunge: !!attacking && motion === "melee",
      nod: !!attacking && motion !== "melee",
      hit:
        !!fx &&
        !fx.oracleCast &&
        fx.side === "enemy" &&
        (fx.kind === "lunge" || fx.kind === "spell") &&
        !fx.allyTarget &&
        (!!fx.hitSlots?.includes(slot) || fx.toSlot === slot) &&
        (fx.kind !== "spell" || impact != null),
      poisonBurst: impact === "poison",
      impact,
      playIn: summonPlay && landing.includes(slot),
      summonCast:
        !!fx?.summonCast &&
        fx.side === "you" &&
        fx.fromSlot === slot,
      summonSchool: school,
      summonTarget: summonPlay && landing.includes(slot),
      oracleTarget,
      bunkerCast:
        !!fx &&
        fx.cardId === "bunker" &&
        fx.side === "you" &&
        (fx.toSlot === slot || !!fx.hitSlots?.includes(slot)),
      heal:
        oracleTarget &&
        (!!fx?.allyTarget || fx?.kind === "heal") ||
        (fx?.side === "you" &&
          fx.kind === "heal" &&
          (fx.fromSlot === slot ||
            fx.toSlot === slot ||
            !!fx.hitSlots?.includes(slot))) ||
        (fx?.side === "you" &&
          fx.kind === "lunge" &&
          !!fx.healSelf &&
          fx.fromSlot === slot) ||
        (fx?.side === "you" &&
          !!fx.allyTarget &&
          fx.kind === "spell" &&
          (fx.toSlot === slot || !!fx.hitSlots?.includes(slot))),
    };
  };

  const enemyFx = (slot: number) => {
    const attacking =
      fx?.side === "enemy" && fx.kind === "lunge" && fx.fromSlot === slot;
    const motion = fx?.motion ?? "melee";
    const impact = impactOnTarget(slot, "enemy");
    const landing = playLandingSlots("enemy");
    const school = summonSchoolOf("enemy");
    const summonPlay = isSummonPlayFx("enemy");
    const oracleTarget = oracleTargetsSlot("enemy", slot);
    return {
      lunge: !!attacking && motion === "melee",
      nod: !!attacking && motion !== "melee",
      // Красная тряска только от ТВОЕГО урона по врагу — не от призыва/бафов.
      hit:
        !!fx &&
        !fx.oracleCast &&
        fx.side === "you" &&
        (fx.kind === "lunge" || fx.kind === "spell") &&
        !fx.allyTarget &&
        (!!fx.hitSlots?.includes(slot) || fx.toSlot === slot) &&
        (fx.kind !== "spell" || impact != null),
      poisonBurst: impact === "poison",
      impact,
      playIn: summonPlay && landing.includes(slot),
      summonCast:
        !!fx?.summonCast &&
        fx.side === "enemy" &&
        fx.fromSlot === slot,
      summonSchool: school,
      summonTarget: summonPlay && landing.includes(slot),
      oracleTarget,
      bunkerCast:
        !!fx &&
        fx.cardId === "bunker" &&
        fx.side === "enemy" &&
        (fx.toSlot === slot || !!fx.hitSlots?.includes(slot)),
      heal:
        oracleTarget &&
        (!!fx?.allyTarget || fx?.kind === "heal") ||
        (fx?.side === "enemy" &&
          fx.kind === "heal" &&
          (fx.fromSlot === slot ||
            fx.toSlot === slot ||
            !!fx.hitSlots?.includes(slot))) ||
        (fx?.side === "enemy" &&
          fx.kind === "lunge" &&
          !!fx.healSelf &&
          fx.fromSlot === slot) ||
        (fx?.side === "enemy" &&
          !!fx.allyTarget &&
          fx.kind === "spell" &&
          (fx.toSlot === slot || !!fx.hitSlots?.includes(slot))),
    };
  };

  // Melee/колющее/режущее — без снаряда. Огонь летит только у огненных болтов/спеллов.
  const missileKind = ((): MissileVisualKind | null => {
    if (!fx || !shouldFlyMissile(fx)) return null;
    return missileVisual(fx);
  })();

  const missileClass = missileKind
    ? [
        "battle-missile",
        `is-${missileKind}`,
        `from-${fx!.side}`,
        schoolTone(fx!.school),
      ].join(" ")
    : null;

  const readyCount = state.you.slots.filter((s) => s?.canAttack).length;

  useEffect(() => {
    const pending = dropAfterSelectRef.current;
    if (!pending || state.selectedHand == null || busy) return;
    dropAfterSelectRef.current = null;
    if (pending.slot === "hero") {
      if (pending.side === "enemy") onEnemyHero();
      else onYourHero();
      return;
    }
    if (pending.side === "you") onYourSlot(pending.slot);
    else onEnemySlot(pending.slot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.selectedHand, busy, dropSeq]);

  const enemyActionLabel =
    fx?.side === "enemy" ? describeBattleAction(fx) : null;
  const youActionLabel =
    fx?.side === "you" ? describeBattleAction(fx) : null;
  const actionBannerLabel =
    enemyActionLabel ??
    (fx?.oracleCast ? youActionLabel : null);

  const hint = (() => {
    if (network && !state.winner && state.active !== "you") {
      return enemyActionLabel
        ? `Соперник: ${enemyActionLabel}`
        : "Ход соперника — жди своей очереди";
    }
    if (busy && phase === "enemy") {
      return enemyActionLabel
        ? `Враг: ${enemyActionLabel}`
        : "Ход соперника…";
    }
    if (busy) return youActionLabel ? youActionLabel : "…";
    if (courierPend)
      return "Гонец: кликни союзника без удара (уже бил / спит) — отдать приказ";
    if (state.selectedHand != null && spellMode === "ally_pair")
      return guardianTankSlot != null
        ? "Взять урон: кликни подопечного (кого защищаем)"
        : "Взять урон: кликни стража (кто принимает урон)";
    if (state.selectedHand != null && spellMode === "marionette")
      return marionettePuppet != null
        ? marionetteRanged
          ? "Марионетка: враг / герой врага = удар; свой / твой оракул = лечение"
          : "Марионетка: сосед врага = удар по нему; свой / твой оракул = удар по тебе"
        : "Марионетка: кликни существо врага (кукла)";
    if (state.selectedHand != null && spellMode === "ally") {
      const sid = state.you.hand[state.selectedHand];
      if (sid === "undead_bonus") {
        return "Бонус нежити: кликни свою нежить (школа смерти)";
      }
      if (sid === "awakening") {
        return "Пробуждение: кликни своё существо — снять сон и снова атаковать";
      }
      return "Заклинание: кликни своё существо";
    }
    if (state.selectedHand != null && spellMode === "enemy")
      return "Заклинание: кликни существо врага";
    if (state.selectedHand != null && spellMode === "enemy_or_hero")
      return "Атака: кликни существо врага или его оракула";
    if (state.selectedHand != null) {
      const sid = state.you.hand[state.selectedHand];
      if (sid && getCard(sid).kind === "spell" && !spellMode) {
        return "Заклинание выбрано — кликни ещё раз, чтобы разыграть (↻ — только описание)";
      }
      return "Призыв: кликни пустой слот (+) в своём ряду";
    }
    if (state.selectedSlot != null) {
      const c = state.you.slots[state.selectedSlot];
      const ab = c && !c.stripped ? getCard(c.cardId).ability : undefined;
      if (ab === "angel_heal") {
        return "Ангел выбран: враг = удар, союзник = +1/+1";
      }
      if (ab === "mage_flex") {
        return "Маг: враг = удар; союзник / свой оракул = +1 HP навсегда; повторный клик по Магу = себе";
      }
      if (ab === "paladin_flex") {
        return "Паладин: враг = удар, союзник = щит (−50% на 2 хода)";
      }
      if (ab === "gravedigger_flex") {
        return gravePickIdx != null
          ? "Могильщик: кликни пустой свой слот (+) — вернуть выбранную карту"
          : "Могильщик: враг напротив = удар; грейв (слева) = выбрать кого поднять, потом пустой слот";
      }
      if (ab === "triton_flex") {
        return "Тритон: враг = удар, пустой свой слот (+) = призвать Акулита";
      }
      if (ab === "mermaid_flex") {
        return flexIntent === "skill"
          ? "Режим умения: кликни врага (не женщину), можно напротив — усыпить"
          : "Режим удара: напротив = бить. Переключи на «Умение», чтобы усыпить напротив";
      }
      if (ab === "angler_lure") {
        return anglerReady
          ? flexIntent === "skill"
            ? "Режим умения: кликни врага (можно напротив) — Приманка: его следующий удар пойдёт в удильщика"
            : "Режим удара: напротив = бить. Другой враг = Приманка (или «Приманка» для напротив)"
          : "Удильщик: бьёт только напротив (Приманка — с ур.2)";
      }
      if (ab === "leviathan_flood") {
        return floodLeft > 0
          ? `Левиафан: напротив = удар; кнопка «Затопление» (осталось ${floodLeft}) — не-водные −2 к удару`
          : "Левиафан: бьёт напротив (Затопление уже использовано)";
      }
      if (ab === "succubus_flex") {
        return flexIntent === "skill"
          ? "Режим умения: кликни мужчину врага (можно напротив) — усыпить"
          : "Режим удара: напротив = бить. «Умение» — усыпить напротив";
      }
      if (infernoReady) {
        return flexIntent === "skill"
          ? "Режим умения: кликни врага — дыхание (cleave) раз за бой"
          : "Режим удара: любой один. «Дыхание» — cleave раз за бой";
      }
      if (ab === "banshee_flex") {
        return flexIntent === "skill"
          ? "Режим умения: кликни любое существо врага (можно напротив) — оглушить"
          : "Режим удара: напротив = бить. Нажми «Оглушить», чтобы ором бить и напротив";
      }
      if (ab === "leshy_flex") {
        return leshyEnemyReady
          ? "Леший: напротив = удар; союзник или враг = навсегда ATK↔HP"
          : "Леший: напротив = удар; кликни союзника — навсегда обменять ему ATK↔HP";
      }
      if (ab === "balthazar_flex") {
        return balthSwapFrom != null
          ? "Бальтазар: кликни вторую карту врага для обмена"
          : "Бальтазар: напротив = удар; клик по врагу, потом по другому = обмен";
      }
      if (ab === "necro_flex") {
        return "Некромант: враг = удар, пустой свой слот (+) = призвать Скелета";
      }
      if (ab === "hornet_queen_flex") {
        return "Матка: враг = удар, пустой свой слот (+) = создать Шершня-воина";
      }
      if (ab === "arbiter_flex") {
        return "Арбитр: враг/герой = удар (любая цель); кликни Арбитра ещё раз = Вердикт (все 1/1, кроме него)";
      }
      if (ab === "unicorn_flex") {
        return "Единорог: напротив = удар; кликни ещё раз = разбить одно заклинание врага";
      }
      if (c?.stripped) {
        return "Ничтожество: супер-умение снято — можно только бить как обычно";
      }
      const pat = c
        ? PATTERN_LABEL[
            upgradeAttackPattern(
              c.cardId,
              c.upgradeLevel ?? defaultUpgradeLevel(c.cardId),
              getCard(c.cardId).attackPattern ?? "melee",
            )
          ]
        : "";
      if (attackTargets.has("hero") && attackTargets.size === 1) {
        return `Атака ${pat}: кликни героя сверху или пустой слот врага`;
      }
      if (attackTargets.has("hero")) {
        return `Атака ${pat}: существо (красная рамка) или герой сверху / пустой слот`;
      }
      return `Атака ${pat}: кликни цель с красной рамкой`;
    }
    if (readyCount > 0) {
      return `Твой ход: кликни существо с зелёной рамкой (${readyCount}), потом цель`;
    }
    return "Существа атакуют со следующего хода после призыва. Поставь карты → «Конец хода».";
  })();

  /** hitHero на своём оракуле (хил/баф себе) vs по врагу. */
  const hitOwnHero =
    !!fx?.hitHero && (!!fx.allyTarget || fx.kind === "heal");
  const hitFoeHero = !!fx?.hitHero && !hitOwnHero;
  const enemyHeroHit =
    !fx?.oracleCast &&
    ((hitFoeHero && fx!.side === "you") ||
      (hitOwnHero && fx!.side === "enemy" && fx!.kind !== "heal"));
  const youHeroHit =
    !fx?.oracleCast &&
    ((hitFoeHero && fx!.side === "enemy") ||
      (hitOwnHero && fx!.side === "you"));
  const enemyHeroHeal =
    (hitOwnHero && fx!.side === "enemy" && fx!.kind === "heal") ||
    (!!fx?.oracleCast &&
      fx.side === "enemy" &&
      !!fx.hitHero &&
      (!!fx.allyTarget || fx.kind === "heal"));
  const youHeroHeal =
    (hitOwnHero && fx!.side === "you" && fx!.kind === "heal") ||
    (!!fx?.oracleCast &&
      fx.side === "you" &&
      !!fx.hitHero &&
      (!!fx.allyTarget || fx.kind === "heal"));
  const youOracleCasting = !!fx?.oracleCast && fx.side === "you";
  const enemyOracleCasting = !!fx?.oracleCast && fx.side === "enemy";
  const heroImpact = ((): FxImpact | null => {
    if (!fx?.hitHero) return null;
    if (!impactReady && (shouldFlyMissile(fx) || !!fx.oracleCast)) return null;
    if (fx.kind === "heal") return "heal";
    if (fx.oracleCast) return resolveImpactKind(fx) ?? "magic";
    const kind = resolveImpactKind(fx);
    if (kind === "arrow") return null;
    return kind;
  })();
  const heroSprite = impactToSprite(heroImpact);

  /** Одна полоса между рядами: моя магия зелёная, вражеская красная. */
  const midSpells = [
    ...state.you.activeSpells.map((sp) => ({
      sp,
      board: "you" as const,
    })),
    ...state.enemy.activeSpells.map((sp) => ({
      sp,
      board: "enemy" as const,
    })),
  ];
  const renderMidSpellStrip = () => {
    if (midSpells.length === 0) return null;
  return (
      <div className="spell-mid-strip" aria-label="Магия на поле">
        <div className="spell-mid-track">
          {midSpells.map(({ sp, board }, i) => {
            const caster: "you" | "enemy" =
              sp.casterSide === "you" || sp.casterSide === "enemy"
                ? sp.casterSide
                : board;
            const active = (sp.mode ?? "active") === "active";
            const card = getCard(sp.cardId);
            return (
              <div
                key={sp.uid}
                className={`linger-item ${active ? "is-active" : "is-echo"} is-cast-${caster}`}
                style={{ ["--linger-i" as string]: i }}
                data-linger-uid={sp.uid}
                data-linger-side={board}
                data-linger-caster={caster}
                title={
                  active
                    ? `На поле: ${card.name}. ${card.text}`
                    : `Сработало в этом ходу: ${card.name}`
                }
              >
                <CardView
                  cardId={sp.cardId}
                  compact
                  flippable
                  upgradeLevel={upgradeLvFor(state, caster, sp.cardId)}
                  hideUpgradePlan
                />
                {active ? (
                  <span className="linger-turns">
                    {sp.turnsLeft == null ? "∞" : `${sp.turnsLeft}х`}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className={`battle ${busy || actionBlocked ? "is-busy" : ""} ${entered ? "is-entered" : ""}`}
      style={{ ["--battle-table" as string]: `url("${tableBg}")` }}
    >
      <header className="battle-bar">
        <button
          type="button"
          className="ghost"
          disabled={busy}
          onClick={() => {
            if (state.winner) {
              onExit();
              return;
            }
            // PvP: leavePvp сам спрашивает и сдаёт бой
            if (network) {
              onExit();
              return;
            }
            if (exitPolicy === "free") {
              onExit();
              return;
            }
            const ok = window.confirm(
              "Покидаете бой?\n\nБудет засчитано поражение. Наград за этот бой не будет (тропа/арена на сегодня могут закрыться).\n\nВыйти и принять поражение?",
            );
            if (!ok) return;
            onForfeitExit?.();
            setState((s) => {
              if (s.winner) return s;
              return {
                ...s,
                winner: "enemy",
                you: { ...s.you, hp: 0 },
                log: ["Ты покинул бой — поражение", ...s.log].slice(0, 12),
              };
            });
          }}
        >
          {network?.exitLabel ? `← ${network.exitLabel}` : "← Меню"}
        </button>
        <div className="battle-bar-right">
          <button
            type="button"
            className="ghost sfx-toggle"
            title={sfxOff ? "Включить звук" : "Выключить звук"}
            onClick={() => {
              const next = !sfxOff;
              setSfxOff(next);
              setSfxMuted(next);
              if (!next) unlockSfx();
            }}
          >
            {sfxOff ? "🔇" : "🔊"}
          </button>
          {network && !state.winner ? (
            <div
              className={`pvp-timer-pill ${
                network.selfOnline === false ? "is-urgent" : ""
              }`}
              title="Твоя связь с сервером"
            >
              {network.selfOnline === false ? "ты: нет связи" : "ты: онлайн"}
        </div>
          ) : null}
          {network && !state.winner ? (
            <div
              className={`pvp-timer-pill ${
                network.foeOnline === false ? "is-urgent is-foe" : "is-foe"
              }`}
              title={
                network.foeOnline === false
                  ? "Соперник без связи — ждём возврата"
                  : "Соперник на связи"
              }
            >
              {network.foeOnline === false
                ? `враг: ждём${
                    network.reconnectDeadline
                      ? ` ${Math.max(
                          0,
                          Math.ceil(
                            (network.reconnectDeadline - Date.now()) / 1000,
                          ),
                        )}с`
                      : ""
                  }`
                : "враг: онлайн"}
            </div>
          ) : null}
          {network && turnLeftSec != null && !state.winner ? (
            <div
              className={`pvp-timer-pill ${
                state.active === "you" && turnLeftSec <= 5 ? "is-urgent" : ""
              } ${state.active !== "you" ? "is-foe" : ""}`}
              title={`Ход ${network.turnLimitSec ?? 60}с. Потом автоматически передаётся.`}
            >
              {state.active === "you"
                ? `ход ${turnLeftSec}с`
                : `враг ${turnLeftSec}с`}
            </div>
          ) : null}
          <div className={`turn-pill ${phase === "enemy" ? "enemy-phase" : ""}`}>
            {phase === "enemy"
              ? `Ход врага ${state.enemy.ownTurnIndex ?? 1}`
              : `Твой ход ${state.you.ownTurnIndex ?? state.turn}`}
          </div>
          {state.bloodFrenzy > 0 ? (
            <div
              className="blood-frenzy-pill is-on"
              title="Оба оракула теряют HP каждый цикл: 1, 2, 3…"
            >
              🩸 Буйство · −{state.bloodFrenzy}
            </div>
          ) : (
            <div
              className="blood-frenzy-pill"
              title={`После ${state.rules?.bloodFrenzyAfter ?? BLOOD_FRENZY_AFTER_TURNS} циклов или когда колоды кончатся`}
            >
              🩸{" "}
              {(() => {
                const thr =
                  state.rules?.bloodFrenzyAfter ?? BLOOD_FRENZY_AFTER_TURNS;
                const left = Math.max(0, thr + 1 - state.turn);
                return left > 0 ? `через ${left}` : "скоро";
              })()}
            </div>
          )}
        </div>
      </header>

      <div className="battle-hint-row">
        <aside className="log log-enemy-panel battle-log" aria-label="Ходы врага">
          <div className="log-title">Враг</div>
          <div className="log-scroll">
            {enemyLog.length === 0 ? (
              <div className="log-empty">—</div>
            ) : (
              enemyLog.map((line, i) => (
                <div key={`e-${i}`} className="log-enemy">
                  {line}
                </div>
              ))
            )}
          </div>
        </aside>
        <div className="battle-hint-stack">
      <p className="battle-hint">{hint}</p>
          {(bansheeReady ||
            mermaidReady ||
            succubusReady ||
            anglerReady ||
            infernoReady ||
            leshyEnemyReady) &&
          !busy &&
          !state.winner ? (
            <div className="flex-intent-bar" role="group" aria-label="Режим действия">
              <button
                type="button"
                className={`ghost ${flexIntent === "strike" ? "is-on" : ""}`}
                onClick={() => setFlexIntent("strike")}
              >
                Удар
              </button>
              <button
                type="button"
                className={`ghost ${flexIntent === "skill" ? "is-on" : ""}`}
                onClick={() => setFlexIntent("skill")}
              >
                {infernoReady
                  ? "Дыхание"
                  : leshyEnemyReady
                    ? "Статы"
                    : bansheeReady
                      ? "Оглушить"
                      : anglerReady
                        ? "Приманка"
                        : "Усыпить"}
              </button>
            </div>
          ) : null}
          {floodSlot >= 0 &&
          !busy &&
          !state.winner &&
          state.active === "you" ? (
            <div className="flex-intent-bar" role="group" aria-label="Затопление">
              <button
                type="button"
                className="ghost is-on"
                title="Все существа не воды (свои и чужие) −2 к удару. Не тратит удар левиафана."
                onClick={() => {
                  const from = floodSlot;
                  const lev = state.you.slots[from];
                  if (!lev) return;
                  void runLocked(async () => {
                    await playFx(
                      {
                        side: "you",
                        kind: "spell",
                        fromSlot: from,
                        cardId: lev.cardId,
                        school: "water",
                      },
                      (s) => floodWithLeviathan(s, from),
                      1100,
                      { kind: "floodLeviathan", fromSlot: from },
                    );
                  });
                }}
              >
                🌊 Затопление ({floodLeft})
              </button>
            </div>
          ) : null}
        </div>
        <aside className="log log-you-panel battle-log" aria-label="Твои ходы">
          <div className="log-title">Ты</div>
          <div className="log-scroll">
            {youLog.length === 0 ? (
              <div className="log-empty">—</div>
            ) : (
              youLog.map((line, i) => (
                <div key={`y-${i}`} className="log-you">
                  {line}
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      <div className="board-shell" ref={boardRef}>
        <div className="oracle-bar enemy-oracle-bar" data-tut="enemy-oracle">
            <button
              type="button"
            data-hero-drop="enemy"
            className={`oracle-block ${
              attackTargets.has("hero") ||
              (!busy && spellMode === "enemy_or_hero") ||
              (!busy &&
                spellMode === "marionette" &&
                marionettePuppet != null &&
                marionetteTargetOk(state, marionettePuppet, {
                  kind: "enemy_hero",
                }))
                  ? "targetable"
                  : ""
            } ${enemyHeroHit ? "is-hit" : ""} ${
              enemyHeroHeal ? "is-heal" : ""
            } ${
              heroImpact === "slash" && enemyHeroHit ? "is-slash-hit" : ""
            } ${enemyOracleCasting ? "is-oracle-casting" : ""} ${
              handDrag?.magnet?.side === "enemy" &&
              handDrag.magnet.slot === "hero"
                ? "is-magnet"
                : ""
            }`}
            style={
              enemyOracleCasting && fx?.school
                ? { ["--oracle-cast" as string]: SCHOOL_COLOR[fx.school] }
                : undefined
            }
            onClick={onEnemyHero}
          >
            <div className="oracle-face">
              <img
                src={orakulArtUrl(enemyHero)}
                alt={enemyHero.name}
                draggable={false}
              />
              {heroSprite && enemyHeroHit ? (
                <FxSpriteBurst
                  key={`enemy-hero-${fx?.cardId}-${heroSprite}`}
                  kind={heroSprite}
                />
              ) : null}
              <BurnFlameCanvas
                active={
                  !!state.enemy.heroBurn ||
                  (enemyHeroHit && heroImpact === "burn")
                }
              />
              {enemyHeroHeal ? (
                <span className="fx-heal-crosses is-hero" aria-hidden>
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              ) : null}
                  </div>
            <div className="hero enemy-hero">
              <strong>
                {enemyHero.name}{" "}
                <span className="orakul-level-badge">ур. {enemyLevelNow}</span>
              </strong>
              <span className="hero-sub inline-icos">
                <SchoolBadge school={state.enemy.faction} size={13} /> ·{" "}
                {state.enemy.name}
              </span>
              <span>HP {state.enemy.hp}/{state.enemy.maxHp}</span>
              <ManaBar
                mana={state.enemy.mana}
                highlight={state.enemy.faction}
                compact
              />
                  </div>
          </button>
          <div
            className="oracle-skill-tray is-enemy"
            aria-label="Умения оракула врага"
          >
            {Array.from({ length: 4 }, (_, i) => {
              const id = (state.enemy.oracleSkillLoadout ?? [])[i] ?? null;
              const def = id ? getSkill(id) : null;
              if (!def) {
                return (
                  <div
                    key={`eosk-empty-${i}`}
                    className="oracle-skill-slot is-empty"
                    title="Пустой слот"
                  />
                );
              }
              const used = Boolean(state.enemy.oracleSkillUsed?.[def.id]);
              const casting =
                !!fx?.oracleCast &&
                fx.side === "enemy" &&
                fx.oracleSkillName === def.name;
              return (
                <button
                  key={def.id}
                  type="button"
                  className={`oracle-skill-slot is-readonly ${
                    def.kind === "active"
                      ? "is-active-skill"
                      : "is-passive-skill"
                  } ${used ? "is-used" : ""} ${casting ? "is-casting" : ""}`}
                  title={`${def.name}: ${def.text}`}
                  aria-label={`${def.name}: ${def.text}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSkillInspect({
                      id: def.id,
                      name: def.name,
                      text: def.text,
                      kind: def.kind,
                      side: "enemy",
                      canCast: false,
                    });
                  }}
                >
                  <SkillIcon icon={def.icon} size={18} />
                </button>
              );
            })}
          </div>
        </div>

      <div className="board">
        {state.you.revealEnemyHandTurns > 0 ? (
          <div className="enemy-hand-reveal" aria-label="Рука врага">
            <div className="enemy-hand-reveal-label">
              Рука врага
              <span>
                ещё {state.you.revealEnemyHandTurns} ход
                {state.you.revealEnemyHandTurns === 1 ? "" : "а"}
                    </span>
                  </div>
            <div className="enemy-hand-reveal-row">
              {state.enemy.hand.length === 0 ? (
                <span className="enemy-hand-reveal-empty">пусто</span>
              ) : (
                state.enemy.hand.map((id, i) =>
                  !id || id === "__hidden__" ? (
                    <div
                      key={`enemy-hand-${i}-back`}
                      className="enemy-hand-reveal-card is-back"
                      aria-label="Скрытая карта"
                    />
                  ) : (
                    <div
                      key={`enemy-hand-${i}-${id}`}
                      className="enemy-hand-reveal-card"
                    >
                      <CardView cardId={id} compact flippable />
                    </div>
                  ),
                )
              )}
        </div>
          </div>
        ) : null}

        <div className="board-lane enemy-lane">
          <div
            className={`row-label enemy-label ${phase === "enemy" ? "has-phase" : ""}`}
            aria-live="polite"
          >
            {phase === "enemy" ? (
              <span className="phase-tag">
                {enemyActionLabel ?? "ходит…"}
              </span>
            ) : null}
          </div>
          <div className="board-lane-main">
            <div className="board-lane-side left" aria-hidden />
            <div className="board-lane-center">
              <div
                className={`row enemy-row ${phase === "enemy" ? "row-active" : ""}`}
              >
                {state.enemy.slots.map((s, i) => {
                  const anim = enemyFx(i);
                  const ghost = !s
                    ? dying.find((g) => g.side === "enemy" && g.slot === i)
                    : undefined;
                  const summonGlow =
                    anim.summonTarget && anim.summonSchool
                      ? anim.summonSchool
                      : null;
                  return (
                    <div
                      key={`eslot-${i}`}
                      className={[
                        "board-slot",
                        handDrag?.magnet?.side === "enemy" &&
                        handDrag.magnet.slot === i
                          ? "is-magnet"
                          : "",
                        summonGlow ? "is-summon-target" : "",
                        summonGlow ? schoolTone(summonGlow) : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={
                        summonGlow
                          ? {
                              ["--summon" as string]: SCHOOL_COLOR[summonGlow],
                            }
                          : undefined
                      }
                      data-board-drop={`enemy:${i}`}
                    >
                      {s ? (
                        <BoardCard
                          key={s.uid}
                          creature={s}
                          selected={
                            !busy &&
                            spellMode === "marionette" &&
                            marionettePuppet === i
                          }
                          targetable={
                            (!busy && attackTargets.has(String(i))) ||
                            (!busy &&
                              spellMode === "enemy" &&
                              state.selectedHand != null &&
                              !spellBlockedByImmunity(
                                getCard(state.you.hand[state.selectedHand]!).school,
                                s.cardId,
                                s,
                              )) ||
                            (!busy &&
                              spellMode === "enemy_or_hero" &&
                              state.selectedHand != null &&
                              !spellBlockedByImmunity(
                                getCard(state.you.hand[state.selectedHand]!).school,
                                s.cardId,
                                s,
                              )) ||
                            (!busy &&
                              spellMode === "marionette" &&
                              (marionettePuppet == null ||
                                (marionettePuppet != null &&
                                  marionetteTargetOk(state, marionettePuppet, {
                                    kind: "enemy_unit",
                                    slot: i,
                                  })))) ||
                            (!busy &&
                              mermaidReady &&
                              state.selectedSlot != null &&
                              (flexIntent === "skill" ||
                                i !== state.selectedSlot) &&
                              !isFemaleWarrior(s.cardId)) ||
                            (!busy &&
                              succubusReady &&
                              state.selectedSlot != null &&
                              (flexIntent === "skill" ||
                                i !== state.selectedSlot)) ||
                            (!busy &&
                              bansheeReady &&
                              state.selectedSlot != null &&
                              (flexIntent === "skill" ||
                                i !== state.selectedSlot)) ||
                            (!busy &&
                              anglerReady &&
                              state.selectedSlot != null &&
                              (flexIntent === "skill" ||
                                i !== state.selectedSlot)) ||
                            (!busy && balthazarReady && !!s) ||
                            (!busy && balthSwapFrom != null && !!s)
                          }
                          lunge={anim.lunge}
                          nod={anim.nod}
                          hit={anim.hit}
                          poisonBurst={anim.poisonBurst}
                          impact={anim.impact}
                          playIn={anim.playIn}
                          summonCast={anim.summonCast}
                          summonSchool={
                            anim.summonCast || anim.playIn
                              ? anim.summonSchool
                              : null
                          }
                          heal={anim.heal}
                          oracleTarget={anim.oracleTarget}
                          bunkerCast={anim.bunkerCast}
                          onClick={() => onEnemySlot(i)}
                        />
                      ) : ghost ? (
                        <BoardCard
                          key={ghost.key}
                          creature={ghost.creature}
                          dying
                          impact={anim.impact}
                          onClick={() => {}}
                        />
                      ) : (
                        <EmptySlot
                          label={
                            !busy &&
                            state.selectedSlot != null &&
                            attackTargets.has("hero")
                              ? "👤"
                              : "·"
                          }
                          highlight={
                            (!busy && spellMode === "enemy") ||
                            (!busy &&
                              state.selectedSlot != null &&
                              attackTargets.has("hero"))
                          }
                          summonSchool={summonGlow}
                          onClick={() => onEnemySlot(i)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="board-lane-side right" aria-hidden />
          </div>
        </div>

        {renderMidSpellStrip()}

        <div className="board-lane your-lane">
          <div
            className={`row-label your-label ${
              phase === "you" && !actionBlocked ? "has-phase" : ""
            }`}
            aria-live="polite"
          >
            {phase === "you" && !actionBlocked ? (
              <span className="phase-tag you">твой ход</span>
            ) : null}
          </div>
          <div className="board-lane-main">
            <div className="board-lane-side left" aria-hidden />
            <div className="board-lane-center">
              <div className="turn-actions">
            <button
              type="button"
                  className="primary end-turn-btn"
                  data-tut="end-turn"
                  disabled={actionBlocked}
                  onClick={onEndTurn}
                >
                  Конец хода
                </button>
                <button
                  type="button"
                  className="ghost attack-all-btn"
                  disabled={actionBlocked || readyForwardCount === 0}
                  onClick={onAttackAll}
                  title="Все готовые бьют клетку напротив; если пусто — героя"
                >
                  Атаковать всеми
                  {readyForwardCount > 0 ? ` (${readyForwardCount})` : ""}
                </button>
              </div>
              <div
                className={`row your-row ${phase === "you" ? "row-active" : ""}`}
                data-tut="your-board"
              >
                {state.you.slots.map((s, i) => {
                  const anim = yourFx(i);
                  const ghost = !s
                    ? dying.find((g) => g.side === "you" && g.slot === i)
                    : undefined;
                  const summonGlow =
                    anim.summonTarget && anim.summonSchool
                      ? anim.summonSchool
                      : null;
                  return (
                    <div
                      key={`yslot-${i}`}
                      className={[
                        "board-slot",
                        handDrag?.magnet?.side === "you" &&
                        handDrag.magnet.slot === i
                          ? "is-magnet"
                          : "",
                        summonGlow ? "is-summon-target" : "",
                        summonGlow ? schoolTone(summonGlow) : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={
                        summonGlow
                          ? {
                              ["--summon" as string]: SCHOOL_COLOR[summonGlow],
                            }
                          : undefined
                      }
                      data-board-drop={`you:${i}`}
            >
              {s ? (
                        <BoardCard
                          key={s.uid}
                          creature={s}
                          selected={!busy && state.selectedSlot === i}
                          ready={
                            !busy && !!s.canAttack && state.active === "you"
                          }
                          sleeping={
                            !busy &&
                            state.active === "you" &&
                            !s.canAttack
                          }
                          targetable={
                            !busy &&
                            ((spellMode === "ally" &&
                              state.selectedHand != null &&
                              allyValidForSpell(
                                state.you.hand[state.selectedHand]!,
                                s.cardId,
                              ) &&
                              !spellBlockedByImmunity(
                                getCard(state.you.hand[state.selectedHand]!).school,
                                s.cardId,
                                s,
                              )) ||
                              spellMode === "ally_pair" ||
                              (spellMode === "marionette" &&
                                marionettePuppet != null &&
                                marionetteTargetOk(state, marionettePuppet, {
                                  kind: "ally_unit",
                                  slot: i,
                                })) ||
                              (!!courierPend &&
                                courierOrderTargetOk(
                                  state,
                                  courierPend.slot,
                                  i,
                                )) ||
                              angelHealing ||
                              mageReady ||
                              paladinReady)
                          }
                          lunge={anim.lunge}
                          nod={anim.nod}
                          hit={anim.hit}
                          poisonBurst={anim.poisonBurst}
                          impact={anim.impact}
                          playIn={anim.playIn}
                          summonCast={anim.summonCast}
                          summonSchool={
                            anim.summonCast || anim.playIn
                              ? anim.summonSchool
                              : null
                          }
                          heal={anim.heal}
                          oracleTarget={anim.oracleTarget}
                          bunkerCast={anim.bunkerCast}
                          onClick={() => onYourSlot(i)}
                        />
                      ) : ghost ? (
                        <BoardCard
                          key={ghost.key}
                          creature={ghost.creature}
                          dying
                          impact={anim.impact}
                          onClick={() => {}}
                        />
                      ) : (
                        <EmptySlot
                          label="+"
                          highlight={
                            (!busy &&
                              state.selectedHand != null &&
                              getCard(state.you.hand[state.selectedHand])
                                .kind === "creature") ||
                            (!!handDrag &&
                              getCard(handDrag.cardId).kind === "creature") ||
                            (!busy && moveReady) ||
                            (!busy && tritonSummoning) ||
                            (!busy && necroReady) ||
                            (!busy && hornetQueenReady) ||
                            (!busy && graveReviveReady)
                          }
                          summonSchool={summonGlow}
                          onClick={() => onYourSlot(i)}
                        />
                      )}
                  </div>
                  );
                })}
                  </div>
                  </div>
            <div className="board-lane-side right" aria-hidden />
        </div>
      </div>
      </div>

        <div className="oracle-bar you-oracle-bar" data-tut="you-oracle">
        <button
          type="button"
          data-hero-drop="you"
            className={`oracle-block ${youHeroHit ? "is-hit" : ""} ${
              youHeroHeal ? "is-heal" : ""
            } ${
              heroImpact === "slash" && youHeroHit && fx?.kind !== "heal"
                ? "is-slash-hit"
                : ""
            } ${youOracleCasting ? "is-oracle-casting" : ""} ${
              mageReady ||
              (!busy &&
                spellMode === "marionette" &&
                marionettePuppet != null &&
                marionetteTargetOk(state, marionettePuppet, {
                  kind: "ally_hero",
                }))
                ? marionetteRanged || mageReady
                  ? "heal-target"
                  : "targetable"
                : ""
            } ${
              handDrag?.magnet?.side === "you" &&
              handDrag.magnet.slot === "hero"
                ? "is-magnet"
                : ""
            }`}
            style={
              youOracleCasting && fx?.school
                ? { ["--oracle-cast" as string]: SCHOOL_COLOR[fx.school] }
                : undefined
            }
            onClick={onYourHero}
          >
            <div className="oracle-face">
              <img
                src={orakulArtUrl(yourHero)}
                alt={yourHero.name}
                draggable={false}
              />
              {heroSprite && youHeroHit && fx?.kind !== "heal" ? (
                <FxSpriteBurst
                  key={`you-hero-${fx?.cardId}-${heroSprite}`}
                  kind={heroSprite}
                />
              ) : null}
              <BurnFlameCanvas
                active={
                  !!state.you.heroBurn || (youHeroHit && heroImpact === "burn")
                }
              />
              {youHeroHeal ||
              (fx?.kind === "heal" && fx.hitHero && fx.side === "you") ? (
                <span className="fx-heal-crosses is-hero" aria-hidden>
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                    </span>
              ) : null}
                  </div>
            <div className="hero you-hero">
              <strong>
                {yourHero.name}{" "}
                <span className="orakul-level-badge">ур. {youLevelNow}</span>
              </strong>
              <span className="hero-sub inline-icos">
                <SchoolBadge school={state.you.faction} size={13} /> ·{" "}
                {state.you.name || yourName}
              </span>
              <span data-tut="you-hp">
                HP {state.you.hp}/{state.you.maxHp}
              </span>
              <div data-tut="you-mana">
                <ManaBar
                  mana={state.you.mana}
                  highlight={state.you.faction}
                  compact
                />
              </div>
            </div>
            </button>
          <div className="oracle-skill-tray" aria-label="Умения оракула">
            {Array.from({ length: 4 }, (_, i) => {
              const id = (state.you.oracleSkillLoadout ?? [])[i] ?? null;
              const def = id ? getSkill(id) : null;
              if (!def) {
                return <div key={`osk-empty-${i}`} className="oracle-skill-slot is-empty" />;
              }
              const used = Boolean(state.you.oracleSkillUsed?.[def.id]);
              const muted = (state.you.oracleSkillsMutedTurns ?? 0) > 0;
              const isActive = def.kind === "active";
              const aiming = skillAim?.skillId === def.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  className={`oracle-skill-slot ${isActive ? "is-active-skill" : "is-passive-skill"} ${used ? "is-used" : ""} ${muted ? "is-used" : ""} ${aiming ? "is-aiming" : ""}`}
                  disabled={false}
                  title={
                    muted
                      ? `${def.name}: умения заглушены (адские наручники)`
                      : `${def.name}: ${def.text}`
                  }
                  onClick={() => {
                    const canCast =
                      isActive &&
                      !used &&
                      !muted &&
                      !actionBlocked;
                    setSkillInspect({
                      id: def.id,
                      name: def.name,
                      text: muted
                        ? "Умения оракула заглушены (адские наручники)."
                        : def.text,
                      kind: def.kind,
                      side: "you",
                      canCast,
                    });
                  }}
                >
                  <SkillIcon icon={def.icon} size={20} />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="battle-footer">
        <div className="grave-zone" aria-label="Кладбище">
          <div
            className="grave-label"
            title={
              graveCreatureTotal > 0
                ? `В сбросе существ: ${graveCreatureTotal}. Если колода кончилась — сброс тасуется обратно в колоду.`
                : "Сброс существ. Пусто — либо никто не умер, либо сброс уже ушёл в колоду."
            }
          >
            Кладбище{graveCreatureTotal > 0 ? ` · ${graveCreatureTotal}` : ""}
          </div>
          <div className={`grave-row ${gravediggerReady ? "is-active" : ""}`}>
            {graveEntries.map((entry) => {
              const pickable = !busy && gravediggerReady;
              const selected = gravePickIdx === entry.index;
              return (
                <div
                  key={`grave-${entry.index}-${entry.cardId}`}
                  className={`grave-card-wrap ${selected ? "is-selected" : ""} ${pickable ? "is-pickable" : ""}`}
                >
                  <CardView
                    cardId={entry.cardId}
                    compact
                    flippable={!pickable}
                    selected={selected}
                    onClick={
                      pickable
                        ? () =>
                            setGravePickIdx(selected ? null : entry.index)
                        : undefined
                    }
                  />
                </div>
              );
            })}
            {Array.from(
              { length: Math.max(0, 5 - graveEntries.length) },
              (_, i) => (
                <div
                  key={`grave-empty-${i}`}
                  className="grave-slot-empty"
                  aria-hidden
                  title="Пустое место в грейве"
                >
                  <span className="grave-skull" />
                </div>
              ),
            )}
          </div>
        </div>
        <div className="hand-zone" data-tut="hand" ref={handZoneRef}>
          <div className={`hand ${actionBlocked ? "hand-locked" : ""}`}>
            {Array.from({ length: 7 }, (_, i) => {
              const id = state.you.hand[i];
              const handBlind = (state.you.handBlindTurns ?? 0) > 0;
              if (!id) {
                return <div key={`empty-hand-${i}`} className="hand-slot-empty" />;
              }
              return (
                <div
                  key={`hand-${i}-${handBlind ? "x" : id}`}
                  data-tut={i === 0 ? "hand-card" : undefined}
                  className={`hand-card-anchor ${handDrag?.index === i ? "is-dragging" : ""}`}
                  onPointerDown={(e) => {
                    if (actionBlocked) return;
                    if (e.button !== 0 && e.pointerType === "mouse") return;
                    const isTouch =
                      e.pointerType === "touch" || e.pointerType === "pen";
                    const anchor = e.currentTarget as HTMLElement;
                    // Тач: сначала ждём направление (вбок=скролл / вверх=выкладка).
                    // Мышь: сразу захват под драг.
                    if (!isTouch) {
                      e.preventDefault();
                      try {
                        anchor.setPointerCapture(e.pointerId);
                      } catch {
                        /* ignore */
                      }
                    }
                    e.stopPropagation();
                    handDragUnbind.current?.();
                    handDragMoved.current = false;
                    handGestureMode.current = "pending";
                    handDragStart.current = {
                      x: e.clientX,
                      y: e.clientY,
                      index: i,
                      cardId: id,
                      pointerId: e.pointerId,
                    };
                    const startScroll = handZoneRef.current?.scrollLeft ?? 0;
                    let lastX = e.clientX;
                    let lastY = e.clientY;
                    let lastMagnetKey = "";

                    const finish = (ev: PointerEvent) => {
                      const start = handDragStart.current;
                      if (!start || start.pointerId !== ev.pointerId) return;
                      const mode = handGestureMode.current;
                      const moved = handDragMoved.current;
                      const x =
                        Number.isFinite(ev.clientX) && ev.clientX !== 0
                          ? ev.clientX
                          : lastX;
                      const y =
                        Number.isFinite(ev.clientY) &&
                        (ev.clientY !== 0 || lastY === 0)
                          ? ev.clientY
                          : lastY;
                      handDragStart.current = null;
                      handDragMoved.current = false;
                      handGestureMode.current = "pending";
                      handDragUnbind.current?.();
                      handDragUnbind.current = null;
                      clearHandDragLock();
                      setHandDrag(null);
                      if (mode === "scroll") return;
                      if (!moved || mode === "pending") {
                        setGravePickIdx(null);
                        onHandClick(start.index);
                        return;
                      }
                      const drop = findBoardDropAt(x, y, start.cardId);
                      if (drop) {
                        dropAfterSelectRef.current = {
                          side: drop.side,
                          slot: drop.slot,
                        };
                        setState((s) => selectHand(s, start.index));
                        setDropSeq((n) => n + 1);
                        return;
                      }
                      pushHint("Поднеси карту ближе к пустому слоту своего ряда");
                    };

                    const beginDrag = (clientX: number, clientY: number) => {
                      handGestureMode.current = "drag";
                      handDragMoved.current = true;
                      try {
                        anchor.setPointerCapture(
                          handDragStart.current?.pointerId ?? e.pointerId,
                        );
                      } catch {
                        /* ignore */
                      }
                      document.documentElement.classList.add("is-hand-dragging");
                      setGravePickIdx(null);
                      lastMagnetKey = "";
                      setHandDrag({
                        index: i,
                        cardId: id,
                        x: clientX,
                        y: clientY,
                        magnet: null,
                      });
                    };

                    const onMove = (ev: PointerEvent) => {
                      const start = handDragStart.current;
                      if (!start || start.pointerId !== ev.pointerId) return;
                      lastX = ev.clientX;
                      lastY = ev.clientY;
                      const dx = ev.clientX - start.x;
                      const dy = ev.clientY - start.y;

                      if (handGestureMode.current === "pending") {
                        const dist2 = dx * dx + dy * dy;
                        if (dist2 < 64) return;
                        if (isTouch) {
                          const absX = Math.abs(dx);
                          const absY = Math.abs(dy);
                          // Вбок по карте — скролл руки (без выкладки)
                          if (absX > absY * 1.05) {
                            handGestureMode.current = "scroll";
                            handDragMoved.current = true;
                            const zone = handZoneRef.current;
                            if (zone) zone.scrollLeft = startScroll - dx;
                            return;
                          }
                          // Вверх к столу — драг
                          if (dy < -4 && absY >= absX * 0.9) {
                            beginDrag(ev.clientX, ev.clientY);
                          } else if (dist2 > 220 && dy > 0) {
                            // вниз / шум — считаем скроллом, не цепляем карту
                            handGestureMode.current = "scroll";
                            handDragMoved.current = true;
                          }
                          return;
                        }
                        beginDrag(ev.clientX, ev.clientY);
                      }

                      if (handGestureMode.current === "scroll") {
                        const zone = handZoneRef.current;
                        if (zone) zone.scrollLeft = startScroll - dx;
                        return;
                      }

                      if (handGestureMode.current !== "drag") return;
                      ev.preventDefault();
                      const ghost = handDragGhostRef.current;
                      if (ghost) {
                        ghost.style.left = `${ev.clientX}px`;
                        ghost.style.top = `${ev.clientY}px`;
                      }
                      const magnet = findBoardDropAt(
                        ev.clientX,
                        ev.clientY,
                        start.cardId,
                      );
                      const key = magnet
                        ? `${magnet.side}:${magnet.slot}`
                        : "";
                      if (key === lastMagnetKey) return;
                      lastMagnetKey = key;
                      setHandDrag((prev) =>
                        prev
                          ? {
                              ...prev,
                              x: ev.clientX,
                              y: ev.clientY,
                              magnet: magnet
                                ? { side: magnet.side, slot: magnet.slot }
                                : null,
                            }
                          : null,
                      );
                    };

                    window.addEventListener("pointermove", onMove, {
                      passive: false,
                    });
                    window.addEventListener("pointerup", finish);
                    window.addEventListener("pointercancel", finish);
                    handDragUnbind.current = () => {
                      window.removeEventListener("pointermove", onMove);
                      window.removeEventListener("pointerup", finish);
                      window.removeEventListener("pointercancel", finish);
                    };
                  }}
                >
                  <CardView
                    cardId={id}
                    compact
                    selected={!busy && state.selectedHand === i}
                    manaCostOverride={
                      handBlind ? undefined : battleManaCost(state, id)
                    }
                    upgradeLevel={
                      handBlind ? null : upgradeLvFor(state, "you", id)
                    }
                    hideUpgradePlan
                    facedown={handBlind}
                    facedownArtCardId="reveal_hand"
                    flippable={!handBlind}
                    tutFlip={
                      handBlind ? undefined : i === 0 ? "card-flip" : undefined
                    }
                  />
                </div>
              );
            })}
          </div>
          <div
            className="hand-scroll-rail"
            role="scrollbar"
            aria-label="Листать руку"
            aria-orientation="horizontal"
            onPointerDown={(e) => {
              if (e.button !== 0 && e.pointerType === "mouse") return;
              const zone = handZoneRef.current;
              if (!zone) return;
              e.preventDefault();
              e.stopPropagation();
              const pointerId = e.pointerId;
              const startX = e.clientX;
              const startScroll = zone.scrollLeft;
              try {
                (e.currentTarget as HTMLElement).setPointerCapture(pointerId);
              } catch {
                /* ignore */
              }
              const onMove = (ev: PointerEvent) => {
                if (ev.pointerId !== pointerId) return;
                zone.scrollLeft = startScroll - (ev.clientX - startX);
              };
              const onUp = (ev: PointerEvent) => {
                if (ev.pointerId !== pointerId) return;
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                window.removeEventListener("pointercancel", onUp);
              };
              window.addEventListener("pointermove", onMove, { passive: true });
              window.addEventListener("pointerup", onUp);
              window.addEventListener("pointercancel", onUp);
            }}
          />
        </div>
        {/* Слой снарядов в конце shell — иначе карты/оверлеи перекрывают стрелу. */}
        {missileClass && missileKind && fx ? (
          <div className="battle-fx-layer" aria-hidden>
            {fx.kind === "spell" &&
            fx.vfx === "arrow" &&
            Array.isArray(fx.hitSlots) &&
            fx.hitSlots.length > 1
              ? fx.hitSlots.map((slot, n) => (
                  <BattleMissile
                    key={`rain-${fx.side}-${slot}-${n}-${fx.cardId ?? ""}`}
                    className={`${missileClass} is-sky-rain`}
                    kind="arrow"
                    boardRef={boardRef}
                    fromSide={fx.side}
                    fromSlot={undefined}
                    toSlot={slot}
                    hitHero={false}
                    hitSlots={[slot]}
                    fromSky
                  />
                ))
              : (
                  <BattleMissile
                    key={`${fx.side}-${fx.kind}-${fx.fromSlot ?? "x"}-${fx.toSlot ?? "t"}-${fx.hitSlots?.join(".") ?? ""}-${fx.hitHero ? "H" : ""}-${fx.vfx ?? ""}-${missileKind}-${fx.cardId ?? ""}`}
                    className={missileClass}
                    kind={missileKind}
                    boardRef={boardRef}
                    fromSide={fx.side}
                    fromSlot={fx.fromSlot}
                    toSlot={fx.toSlot}
                    hitHero={fx.hitHero}
                    hitSlots={fx.hitSlots}
                  />
                )}
          </div>
        ) : null}
        {fx?.oracleCast ? (
          <div className="battle-fx-layer is-oracle-cast" aria-hidden>
            <OracleCastBeam
              key={`ora-${fx.side}-${fx.school ?? "x"}-${fx.toSlot ?? "t"}-${fx.hitSlots?.join(".") ?? ""}-${fx.hitHero ? "H" : ""}`}
              fx={fx}
              boardRef={boardRef}
            />
          </div>
        ) : null}
        {oraclePopups.length > 0 ? (
          <div className="battle-fx-layer is-oracle-popups" aria-hidden>
            <OraclePopupLayer popups={oraclePopups} boardRef={boardRef} />
          </div>
        ) : null}
      </div>

      {skillInspect ? (
        <div
          className={`skill-inspect ${
            skillInspect.side === "enemy" ? "is-enemy" : "is-you"
          }`}
          role="dialog"
          aria-modal="true"
          aria-label={skillInspect.name}
        >
          <button
            type="button"
            className="skill-inspect-backdrop"
            aria-label="Закрыть"
            onClick={() => setSkillInspect(null)}
          />
          <div className="skill-inspect-card">
            <div className="skill-inspect-head">
              <strong>{skillInspect.name}</strong>
              <span className="skill-inspect-tag">
                {skillInspect.side === "enemy" ? "враг · " : ""}
                {skillInspect.kind === "passive" ? "пассив" : "актив"}
        </span>
            </div>
            <p className="skill-inspect-text">{skillInspect.text}</p>
            <div className="skill-inspect-actions">
              {skillInspect.canCast ? (
        <button
          type="button"
          className="primary"
                  onClick={() => {
                    const id = skillInspect.id;
                    setSkillInspect(null);
                    onOracleSkillClick(id);
                  }}
                >
                  Применить
                </button>
              ) : null}
              <button
                type="button"
                className="ghost"
                onClick={() => setSkillInspect(null)}
              >
                Закрыть
        </button>
      </div>
          </div>
        </div>
      ) : null}

      {actionBannerLabel ? (
        <div
          className={`battle-action-banner ${
            fx?.side === "enemy" ? "from-enemy" : "from-you"
          } ${fx?.oracleCast ? "is-oracle" : ""}`}
          role="status"
        >
          <span className="battle-action-banner-who">
            {fx?.side === "enemy"
              ? fx?.oracleCast
                ? "Враг · умение оракула"
                : "Враг"
              : fx?.oracleCast
                ? "Ты · умение оракула"
                : "Ты"}
          </span>
          <span className="battle-action-banner-name">{actionBannerLabel}</span>
        </div>
      ) : null}

      {handDrag ? (
        <div
          ref={handDragGhostRef}
          className="hand-drag-ghost"
          style={{
            left: handDrag.x,
            top: handDrag.y,
          }}
          aria-hidden
        >
          <CardView
            cardId={handDrag.cardId}
            compact
            flippable={false}
            hideUpgradePlan
            upgradeLevel={upgradeLvFor(state, "you", handDrag.cardId)}
            facedown={(state.you.handBlindTurns ?? 0) > 0}
            facedownArtCardId="reveal_hand"
          />
      </div>
      ) : null}

      {fx?.cardId && fx.kind === "spell" && tryGetCard(fx.cardId) && (
        <div
          className={`spell-reveal ${fx.side === "enemy" ? "from-enemy" : "from-you"}`}
        >
          <div className="spell-reveal-label">
            {fx.side === "enemy" ? "Враг колдует" : "Ты колдуешь"}
          </div>
          <CardView
            cardId={fx.cardId}
            compact
            flippable={false}
            hideUpgradePlan
          />
        </div>
      )}

      {showResult && state.winner && (
        <div
          className={`overlay battle-result-overlay ${
            state.winner === "you" ? "is-win" : "is-lose"
          }`}
        >
          <div
            className={`battle-result-panel ${
              state.winner === "you" ? "is-win" : "is-lose"
            }${reward?.celebration ? " is-celebration" : ""}`}
          >
            <p className="battle-result-eyebrow">
              {reward?.resultEyebrow
                ? reward.resultEyebrow
                : state.winner === "you"
                  ? "Дуэль окончена"
                  : "Дуэль проиграна"}
            </p>
            <h2 className="battle-result-title">
              {reward?.resultTitle
                ? reward.resultTitle
                : state.winner === "you"
                  ? "Победа"
                  : "Поражение"}
            </h2>
            {reward?.resultLead ? (
              <p className="battle-result-lead">{reward.resultLead}</p>
            ) : null}
            {reward && (
              <div className="battle-result-rewards" aria-label="Награды">
                {reward.xpGained > 0 ? (
                  <div className="battle-reward-chip xp">
                    <span className="battle-reward-label">Опыт</span>
                    <span className="battle-reward-value">
                      +{reward.xpGained}
                    </span>
                  </div>
                ) : null}
                {reward.gainedLevels > 0 && (
                  <div className="battle-reward-chip lvl">
                    <span className="battle-reward-label">Уровень</span>
                    <span className="battle-reward-value">
                      +{reward.gainedLevels}
                    </span>
                  </div>
                )}
                {reward.goldReward > 0 && (
                  <div className="battle-reward-chip gold">
                    <span className="battle-reward-label inline-icos">
                      <GameIcon name="gold" size={14} /> Золото
                    </span>
                    <span className="battle-reward-value">
                      +{reward.goldReward}
                    </span>
                  </div>
                )}
                {reward.diamondReward > 0 && (
                  <div className="battle-reward-chip dia">
                    <span className="battle-reward-label inline-icos">
                      <GameIcon name="diamond" size={14} /> Кристаллы
                    </span>
                    <span className="battle-reward-value">
                      +{reward.diamondReward}
                    </span>
                  </div>
                )}
                {reward.rewardCardId ? (
                  <div className="battle-reward-card-wrap">
                    <span className="battle-reward-label">Награда</span>
                    <CardView
                      cardId={reward.rewardCardId}
                      compact
                      flippable={false}
                      hideUpgradePlan
                    />
                  </div>
                ) : reward.giftLine ? (
                  <div className="battle-reward-chip gift">
                    <span className="battle-reward-label">
                      {reward.celebration ? "Карта" : "Дар"}
                    </span>
                    <span className="battle-reward-value">
                      {reward.giftLine}
                    </span>
                  </div>
                ) : null}
                {(reward.shardGains?.length ?? 0) > 0 &&
                  reward.shardGains!.map((g) => {
                    let art = "";
                    try {
                      art = cardArtUrl(getCard(g.cardId));
                    } catch {
                      art = "";
                    }
                    return (
                      <div
                        key={`shard-${g.cardId}`}
                        className="battle-reward-chip shard"
                      >
                        <span className="battle-reward-label">Осколок</span>
                        <div className="battle-shard-row">
                          {art ? (
                            <span
                              className="battle-shard-portrait"
                              style={{ backgroundImage: `url("${art}")` }}
                              aria-hidden
                            />
                          ) : null}
                          <span className="battle-reward-value">
                            {g.name}
                            <small> +{g.amount}</small>
                          </span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
            <div className="battle-result-actions">
              {allowRematch ? (
                <button
                  type="button"
                  className="primary large"
                  onClick={() => {
                    if (onRematch) {
                      onRematch();
                      return;
                    }
                    setPhase("you");
                    setFx(null);
                    setReward(null);
                    setShowResult(false);
                    rewarded.current = false;
                    unlockSfx();
                    void startBattleMusic();
                    setState(bootBattle());
                  }}
                >
                  {rematchLabel}
            </button>
              ) : null}
            <button
              type="button"
                className={allowRematch ? "ghost large" : "primary large"}
                onClick={onExit}
              >
                {(() => {
                  const won = state.winner === "you";
                  if (typeof resultExitLabel === "function") {
                    return resultExitLabel(won);
                  }
                  if (resultExitLabel) return resultExitLabel;
                  return "В меню";
                })()}
            </button>
            </div>
          </div>
        </div>
      )}

      {tutorialStep != null &&
        tutorialStep >= 0 &&
        tutorialStep < BATTLE_TUTORIAL_TIPS.length &&
        !state.winner &&
        (() => {
          const tip = BATTLE_TUTORIAL_TIPS[tutorialStep]!;
          const vw = typeof window !== "undefined" ? window.innerWidth : 800;
          const vh = typeof window !== "undefined" ? window.innerHeight : 600;
          const cardW = Math.min(400, vw - 24);
          const cardH = 240;
          const gap = 36;
          let cardTop = vh / 2 - cardH / 2;
          let cardLeft = (vw - cardW) / 2;
          let arrowDir: "up" | "down" | "left" | "right" | null = null;
          let arrowTop = 0;
          let arrowLeft = 0;

          if (tutorialSpot) {
            const cx = tutorialSpot.left + tutorialSpot.width / 2;
            const spaceBelow =
              vh - (tutorialSpot.top + tutorialSpot.height);
            const spaceAbove = tutorialSpot.top;
            if (spaceBelow >= cardH + gap || spaceBelow >= spaceAbove) {
              cardTop = tutorialSpot.top + tutorialSpot.height + gap;
              arrowDir = "up";
              arrowTop = tutorialSpot.top + tutorialSpot.height + 6;
              arrowLeft = cx - 12;
            } else {
              cardTop = tutorialSpot.top - gap - cardH;
              arrowDir = "down";
              arrowTop = tutorialSpot.top - 28;
              arrowLeft = cx - 12;
            }
            cardLeft = Math.max(12, Math.min(cx - cardW / 2, vw - cardW - 12));
            cardTop = Math.max(12, Math.min(cardTop, vh - cardH - 12));
          }

          return (
            <div
              className={`battle-tutorial${tutorialSpot ? " battle-tutorial--guided" : ""}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="battle-tutorial-title"
            >
              {tutorialSpot && (
                <div
                  className="battle-tutorial-spot"
                  style={{
                    top: tutorialSpot.top,
                    left: tutorialSpot.left,
                    width: tutorialSpot.width,
                    height: tutorialSpot.height,
                  }}
                />
              )}
              {tutorialSpot && arrowDir && (
                <div
                  className={`battle-tutorial-arrow battle-tutorial-arrow--${arrowDir}`}
                  style={{ top: arrowTop, left: arrowLeft }}
                  aria-hidden
                />
              )}
              <div
                className="battle-tutorial-card"
                style={
                  tutorialSpot
                    ? {
                        position: "fixed",
                        top: cardTop,
                        left: cardLeft,
                        width: cardW,
                      }
                    : undefined
                }
              >
                <div className="battle-tutorial-step">
                  {tutorialStep + 1} / {BATTLE_TUTORIAL_TIPS.length}
                </div>
                <h2 id="battle-tutorial-title">{tip.title}</h2>
                <p>{tip.body}</p>
                <div className="battle-tutorial-actions">
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      markBattleTutorialSeen();
                      setTutorialStep(null);
                    }}
                  >
                    Пропустить
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      const next = tutorialStep + 1;
                      if (next >= BATTLE_TUTORIAL_TIPS.length) {
                        markBattleTutorialSeen();
                        setTutorialStep(null);
                      } else {
                        setTutorialStep(next);
                      }
                    }}
                  >
                    {tutorialStep + 1 >= BATTLE_TUTORIAL_TIPS.length
                      ? "В бой"
                      : "Далее"}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
