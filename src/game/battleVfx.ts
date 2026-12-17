/**
 * Боевые VFX: физика vs магия.
 * Мечи / шипы / укол / разрез — слэш и искры, без огня и «магических болтов».
 * Огонь — только у явного burn / огненных кастеров.
 */
import type { BattleFx, BattleFxMotion, BattleFxVfx } from "./engine";
import { attackMotionFor } from "./engine";
import { isFireBoltCard, rangedShotStyle } from "./rangedStyle";
import type { Faction } from "./types";

export {
  buildOracleSkillFx,
  collectOraclePopups,
  ORACLE_CAST_IMPACT_MS,
  ORACLE_CAST_MS,
  type OraclePopup,
  type OraclePopupTone,
} from "./oracleSkillCombat";

export { FIRE_BOLT_IDS, isFireBoltCard } from "./rangedStyle";

export type FxSpriteKind =
  | "slash"
  | "spark"
  | "flame"
  | "explosion"
  | "flash"
  | "smoke"
  | "white_puff"
  | "muzzle"
  | "water"
  | "lightning"
  | "arcane"
  | "heal";

const FX_BASE = "/fx";

const SEQ: Record<FxSpriteKind, string[]> = {
  slash: [1, 2, 3, 4].map((i) => `${FX_BASE}/slash/slash_0${i}.png`),
  spark: [1, 2, 3, 4, 5, 6, 7].map(
    (i) => `${FX_BASE}/spark/spark_0${i}.png`,
  ),
  /** Горение / языки — из PNG (Transparent): flame + fire. */
  flame: [
    `${FX_BASE}/flame/flame_01.png`,
    `${FX_BASE}/flame/flame_02.png`,
    `${FX_BASE}/flame/flame_03.png`,
    `${FX_BASE}/flame/flame_04.png`,
    `${FX_BASE}/flame/flame_05.png`,
    `${FX_BASE}/flame/flame_06.png`,
    `${FX_BASE}/flame/fire_01.png`,
    `${FX_BASE}/flame/fire_02.png`,
    `${FX_BASE}/flame/flame_03.png`,
    `${FX_BASE}/flame/flame_01.png`,
  ],
  muzzle: [1, 2, 3, 4, 5].map(
    (i) => `${FX_BASE}/muzzle/muzzle_0${i}.png`,
  ),
  explosion: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(
    (i) => `${FX_BASE}/explosion/explosion0${i}.png`,
  ),
  flash: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(
    (i) => `${FX_BASE}/flash/flash0${i}.png`,
  ),
  smoke: Array.from({ length: 25 }, (_, i) =>
    `${FX_BASE}/smoke/blackSmoke${String(i).padStart(2, "0")}.png`,
  ),
  white_puff: Array.from({ length: 25 }, (_, i) =>
    `${FX_BASE}/white_puff/whitePuff${String(i).padStart(2, "0")}.png`,
  ),
  water: [
    `${FX_BASE}/water/01_Water__01.png`,
    `${FX_BASE}/water/01_Water__02.png`,
    `${FX_BASE}/water/01_Water__03.png`,
    `${FX_BASE}/water/01_Water__04.png`,
    `${FX_BASE}/water/01_Water__05.png`,
    `${FX_BASE}/water/05_Water__03.png`,
    `${FX_BASE}/water/05_Water__05.png`,
  ],
  /** Горизонтальная дуга «замыкания» по карте (0…10 из архива lightning). */
  lightning: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(
    (i) => `${FX_BASE}/lightning/${i}.png`,
  ),
  arcane: [1, 2, 3, 4, 5, 6, 7].map(
    (i) => `${FX_BASE}/arcane/01_Arcane_Effect_${i}.png`,
  ),
  /** Зелёные крестики лечения (спрайт из pixel_art_heal_skill_icons). */
  heal: [0, 1, 2, 3, 4].map((i) => `${FX_BASE}/heal/cross_${i}.png`),
};

/** Короткая дуга-молния (полёт жреца тризны и т.п.). */
export const MAGIC_ARC_FRAMES = [
  `${FX_BASE}/lightning_arc/lightning.png`,
  `${FX_BASE}/lightning_arc/lightning_1.png`,
  `${FX_BASE}/lightning_arc/lightning_2.png`,
  `${FX_BASE}/lightning_arc/lightning1_b.png`,
  `${FX_BASE}/lightning_arc/lightning2_b.png`,
  `${FX_BASE}/lightning_arc/lightning3.png`,
  `${FX_BASE}/lightning_arc/lightning3_b.png`,
  `${FX_BASE}/lightning_arc/lightning_b.png`,
] as const;

/** Слои попадания огнём: взрыв → вспышка → дым. Языки — только мягкий CSS-хвост. */
export function burnImpactLayers(): Array<{
  kind: FxSpriteKind;
  delayMs: number;
  className: string;
  stepMs: number;
}> {
  return [
    { kind: "explosion", delayMs: 0, className: "layer-explosion", stepMs: 70 },
    { kind: "flash", delayMs: 70, className: "layer-flash", stepMs: 60 },
    { kind: "smoke", delayMs: 140, className: "layer-smoke", stepMs: 55 },
  ];
}

/** Удар током: дуги по всей карте (короткое замыкание). */
export function shockImpactLayers(): Array<{
  kind: FxSpriteKind;
  delayMs: number;
  className: string;
  stepMs: number;
}> {
  return [
    { kind: "flash", delayMs: 0, className: "layer-shock-flash", stepMs: 50 },
    { kind: "lightning", delayMs: 30, className: "layer-shock-a", stepMs: 42 },
    { kind: "lightning", delayMs: 90, className: "layer-shock-b", stepMs: 48 },
    { kind: "lightning", delayMs: 140, className: "layer-shock-c", stepMs: 52 },
  ];
}

/** Короткий остаточный жар после фаербола (без тяжёлого loop-огня). */
export const BURN_LINGER_MS = 1300;

/** Запасной хвост дыма яда, если статус ещё не успел записаться. */
export const POISON_LINGER_MS = 2800;

export function fxSequence(kind: FxSpriteKind): string[] {
  return SEQ[kind] ?? SEQ.flash;
}

/** Физическая атака (не магический болт/стрела). */
export function isPhysicalMeleeMotion(motion: BattleFxMotion | undefined): boolean {
  return (motion ?? "melee") === "melee";
}

/**
 * Тема попадания для UI.
 * Меlee → slash (не burn/magic).
 * Огонь только при vfx=burn или огненном болте.
 */
export function resolveImpactKind(
  fx: BattleFx | null | undefined,
): BattleFxVfx | "slash" | "heal" | null {
  if (!fx) return null;
  if (fx.kind === "heal") return "heal";

  if (fx.kind === "lunge") {
    const motion = fx.motion ?? (fx.cardId ? attackMotionFor(fx.cardId) : "melee");
    if (motion === "melee") {
      // Явный поджог от способности — вспышка огня на цели, без «выстрела».
      if (fx.vfx === "burn") return "burn";
      return "slash";
    }
    if (motion === "ranged") return "arrow";
    // bolt — по стилю карты, не «стрела по умолчанию»
    const shot = rangedShotStyle(fx.cardId);
    if (fx.vfx === "burn" || shot === "fire" || isFireBoltCard(fx.cardId)) {
      return "burn";
    }
    if (shot === "water" || fx.school === "water" || fx.vfx === "water") {
      return "water";
    }
    if (shot === "poison" || fx.vfx === "poison") return "poison";
    // Нежить / жрец тризны — фиолетовая магия на карте; маг жизни / арбитр — ток.
    if (shot === "magic" || fx.vfx === "magic") {
      if (fx.school === "death" || fx.cardId === "funeral_priest") {
        return "magic";
      }
      return "shock";
    }
    return "shock";
  }

  if (fx.kind === "spell") {
    if (fx.vfx === "slash") return "slash";
    if (fx.vfx === "poison") return "poison";
    if (fx.vfx === "burn") return "burn";
    if (fx.vfx === "water") return "water";
    if (fx.vfx === "arrow") return "arrow";
    if (fx.vfx === "shock") return "shock";
    if (fx.vfx === "magic") return "magic";
    // Школа ада сама по себе не делает любое заклинание огнём —
    // только если spellProjectileVfx уже выставил burn.
    if (fx.school === "water") return "water";
    return fx.vfx ?? null;
  }
  return null;
}

export function impactToSprite(
  impact: BattleFxVfx | "slash" | "heal" | null | undefined,
): FxSpriteKind | null {
  switch (impact) {
    case "slash":
      return "slash";
    case "burn":
      return "explosion";
    case "water":
      return "water";
    case "shock":
      return "lightning";
    case "magic":
      return "arcane";
    case "poison":
      return "smoke";
    case "heal":
      return "heal";
    case "arrow":
      return "spark";
    default:
      return null;
  }
}

/** Снаряд летит только у дальних/магии; melee — никогда. */
export function shouldFlyMissile(fx: BattleFx | null | undefined): boolean {
  if (!fx) return false;
  if (fx.kind === "lunge") {
    const motion = fx.motion ?? "melee";
    return motion === "ranged" || motion === "bolt";
  }
  if (fx.kind !== "spell") return false;
  // Физический клинок — только вспышка на цели, без огненного «плевка».
  if (fx.vfx === "slash") return false;
  const hasAim =
    !!fx.hitHero ||
    fx.toSlot != null ||
    (Array.isArray(fx.hitSlots) && fx.hitSlots.length > 0);
  if (!hasAim) return false;
  return (
    fx.vfx === "poison" ||
    fx.vfx === "magic" ||
    fx.vfx === "arrow" ||
    fx.vfx === "shock" ||
    fx.vfx === "water" ||
    fx.vfx === "burn"
  );
}

export type MissileVisualKind =
  | "arrow"
  | "sling"
  | "bolt"
  | "magic"
  | "arc"
  | "poison"
  | "fire"
  | "water";

export function missileVisual(fx: BattleFx): MissileVisualKind {
  if (fx.kind === "spell") {
    if (fx.vfx === "poison") return "poison";
    if (fx.vfx === "arrow") return "arrow";
    if (fx.vfx === "burn") return "fire";
    if (fx.vfx === "water") return "water";
    if (fx.vfx === "slash") return "arrow";
    return "magic";
  }
  // Жрец тризны: короткая PNG-дуга, не шар.
  if (fx.cardId === "funeral_priest") return "arc";
  const shot = rangedShotStyle(fx.cardId);
  if (shot === "sling") return "sling";
  const motion = fx.motion ?? "melee";
  if (motion === "ranged") return "arrow";
  if (fx.vfx === "burn" || shot === "fire" || isFireBoltCard(fx.cardId)) {
    return "fire";
  }
  if (shot === "water" || fx.school === "water") return "water";
  if (shot === "poison") return "poison";
  // Маг: светлый шар. Нежить: тёмный/фиолетовый шар.
  if (shot === "magic" || fx.school === "death") {
    return fx.school === "death" ? "magic" : "bolt";
  }
  return "bolt";
}

export function schoolTone(school: Faction | undefined): string {
  return school ? `school-${school}` : "school-neutral";
}
