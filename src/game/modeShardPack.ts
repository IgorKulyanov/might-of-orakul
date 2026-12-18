/**
 * Пакеты осколков за полное прохождение тропы / арены.
 * Полный рандом с весом: ниже unitLevel → чаще.
 */
import { CARDS } from "./cards";
import { getCard } from "./cards";
import {
  grantCardShards,
  isUpgradeableCard,
  shardDropPoolForLevel,
} from "./cardUpgrades";
import { shopTierOf } from "./cardEconomy";
import type { OwnedState } from "./types";
import { getLiveOpsFlags } from "./liveOps";

export const CAMPAIGN_SHARD_PACK: Record<
  "easy" | "medium" | "hard",
  number
> = {
  easy: 10,
  medium: 15,
  hard: 20,
};

/** Арена 5/5. */
export const ARENA_CLEAR_SHARD_PACK = 15;

function homeBoost(owned: OwnedState, cardId: string): number {
  const home = owned.homeFaction ? String(owned.homeFaction) : null;
  if (!home) return 1;
  try {
    const school = getCard(cardId).school;
    if (school === home) return 1.4;
    if (school === "neutral") return 1.1;
  } catch {
    /* ignore */
  }
  return 0.85;
}

/** Вес: T1≫T5. */
function tierWeight(cardId: string): number {
  try {
    const t = shopTierOf(getCard(cardId));
    return Math.max(1, (6 - t) ** 2);
  } catch {
    return 4;
  }
}

function pickOne(ids: string[], owned: OwnedState, rng: () => number): string | null {
  if (!ids.length) return null;
  let sum = 0;
  const weights = ids.map((id) => {
    const w = tierWeight(id) * homeBoost(owned, id);
    sum += w;
    return w;
  });
  let r = rng() * sum;
  for (let i = 0; i < ids.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return ids[i]!;
  }
  return ids[ids.length - 1]!;
}

/**
 * Выдать ровно `count` осколков (с повторами карт).
 * Пул — карты, уже доступные уровню игрока в магазине.
 */
export function grantModeShardPack(
  owned: OwnedState,
  count: number,
  rng: () => number = Math.random,
): {
  owned: OwnedState;
  gains: Array<{ cardId: string; amount: number; name: string }>;
} {
  if (!getLiveOpsFlags().shardPacksEnabled) return { owned, gains: [] };
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n <= 0) return { owned, gains: [] };

  const level = Math.max(1, Math.floor(Number(owned.level) || 1));
  let pool = shardDropPoolForLevel(level).filter(isUpgradeableCard);
  if (!pool.length) {
    pool = CARDS.filter(
      (c) => c.kind === "creature" && isUpgradeableCard(c.id),
    ).map((c) => c.id);
  }
  if (!pool.length) return { owned, gains: [] };

  const amounts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const id = pickOne(pool, owned, rng);
    if (!id) break;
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

export function formatShardPackLine(
  gains: Array<{ cardId: string; amount: number; name: string }>,
): string {
  if (!gains.length) return "";
  const total = gains.reduce((s, g) => s + g.amount, 0);
  const top = gains
    .slice(0, 4)
    .map((g) => `${g.name}×${g.amount}`)
    .join(", ");
  const more = gains.length > 4 ? "…" : "";
  return `Пакет осколков: ${total} (${top}${more})`;
}
