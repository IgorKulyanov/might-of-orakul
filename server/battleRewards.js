/**
 * Награды боя/обмена на сервере. PUT /api/me валюту больше не минтит.
 */
import { getShopCard } from "./shopCatalog.js";

const MAX_LEVEL = 50;
const GOLD_PER_DIAMOND = 9;

function xpToNextLevel(level) {
  if (level < 1) return xpToNextLevel(1);
  if (level >= MAX_LEVEL) return 0;
  const L = level;
  return Math.round(160 + 72 * L + 8.15 * L * L);
}

function normalizeProgress(owned) {
  let level = Math.min(
    MAX_LEVEL,
    Math.max(1, Math.floor(Number(owned?.level) || 1)),
  );
  let xp = Math.max(0, Math.floor(Number(owned?.xp) || 0));
  while (level < MAX_LEVEL && xp >= xpToNextLevel(level)) {
    xp -= xpToNextLevel(level);
    level += 1;
  }
  if (level >= MAX_LEVEL) xp = 0;
  return { level, xp };
}

function grantXp(progress, amount) {
  let { level, xp } = progress;
  let left = Math.max(0, Math.floor(amount));
  let gainedLevels = 0;
  let totalGold = 0;
  let totalDiamonds = 0;
  while (left > 0 && level < MAX_LEVEL) {
    const need = xpToNextLevel(level) - xp;
    if (left < need) {
      xp += left;
      left = 0;
      break;
    }
    left -= need;
    level += 1;
    xp = 0;
    gainedLevels += 1;
    totalGold += 50;
    totalDiamonds += 1;
  }
  return { level, xp, gainedLevels, totalGold, totalDiamonds };
}

function battleXp(won, playerLevel) {
  const lv = Math.max(1, playerLevel);
  if (won) return 50 + Math.floor(lv * 3.2);
  return 14 + Math.floor(lv * 1.1);
}

function battleXpPvp(won, playerLevel) {
  const base = battleXp(won, playerLevel);
  return Math.max(1, Math.floor(base * (won ? 1.55 : 1.2)));
}

function battleGold(won) {
  return won ? 25 : 10;
}

function battleGoldPvp(won) {
  return won ? 50 : 10;
}

function heroFaction(heroId) {
  const id = String(heroId || "");
  const m = id.match(/^hero_([a-z]+)/i);
  return m ? m[1].toLowerCase() : "";
}

function isEpicHero(heroId) {
  return /_epic$/i.test(String(heroId || ""));
}

function epicGift(won, level, heroId) {
  if (!isEpicHero(heroId) || !won) return { giftGold: 0, giftXp: 0 };
  const lv = Math.max(1, Math.floor(level));
  const faction = heroFaction(heroId);
  if (faction === "life") {
    return { giftGold: lv + Math.floor(lv / 10), giftXp: 0 };
  }
  if (faction === "hell") {
    return { giftGold: 0, giftXp: lv + Math.floor(lv / 5) };
  }
  return { giftGold: 0, giftXp: 0 };
}

function applyShardGains(owned, gains) {
  const shards =
    owned.cardShards && typeof owned.cardShards === "object"
      ? { ...owned.cardShards }
      : {};
  let total = 0;
  const applied = [];
  const list = Array.isArray(gains) ? gains : [];
  for (const row of list.slice(0, 40)) {
    const cardId = String(row?.cardId || "").slice(0, 64);
    if (!cardId || !getShopCard(cardId)) continue;
    const amount = Math.min(15, Math.max(0, Math.floor(Number(row?.amount) || 0)));
    if (amount <= 0) continue;
    if (total + amount > 20) break;
    total += amount;
    shards[cardId] = (Math.floor(Number(shards[cardId])) || 0) + amount;
    applied.push({ cardId, amount });
  }
  owned.cardShards = shards;
  return applied;
}

/**
 * Награда боя. Мутирует owned.
 * @returns {{ ok: true, summary: object } | { ok: false, error: string }}
 */
export function applyBattleReward(owned, opts = {}) {
  if (!owned || typeof owned !== "object") {
    return { ok: false, error: "Нет сейва" };
  }
  const won = Boolean(opts.won);
  const mode = ["bot", "campaign", "arena", "pvp"].includes(opts.mode)
    ? opts.mode
    : "bot";
  const xpOnly = Boolean(opts.xpOnly) || mode === "campaign";
  const pvp = mode === "pvp";
  const progress = normalizeProgress(owned);
  const heroId = String(opts.heroId || owned.heroId || "");
  const gift = epicGift(won, progress.level, heroId);
  const baseXp = pvp
    ? battleXpPvp(won, progress.level)
    : battleXp(won, progress.level);
  const xpGained = baseXp + gift.giftXp;
  const granted = grantXp(progress, xpGained);
  const goldBonus = xpOnly ? 0 : pvp ? battleGoldPvp(won) : battleGold(won);
  const bonusGold = Math.min(
    500,
    Math.max(0, Math.floor(Number(opts.bonusGold) || 0)),
  );
  const bonusDiamonds = Math.min(
    50,
    Math.max(0, Math.floor(Number(opts.bonusDiamonds) || 0)),
  );
  const goldReward =
    (xpOnly ? 0 : granted.totalGold + goldBonus) + gift.giftGold + bonusGold;
  const diamondReward = (xpOnly ? 0 : granted.totalDiamonds) + bonusDiamonds;

  owned.level = granted.level;
  owned.xp = granted.xp;
  owned.gold = Math.min(
    5_000_000,
    Math.max(0, (Math.floor(Number(owned.gold)) || 0) + goldReward),
  );
  owned.diamonds = Math.min(
    100_000,
    Math.max(0, (Math.floor(Number(owned.diamonds)) || 0) + diamondReward),
  );

  let shardGains = [];
  if (won) {
    shardGains = applyShardGains(owned, opts.shardGains);
  }

  return {
    ok: true,
    summary: {
      xpGained,
      gainedLevels: granted.gainedLevels,
      goldReward,
      diamondReward,
      shardGains,
      mode,
      won,
    },
  };
}

/** Обмен алмазов на золото. Мутирует owned. */
export function applyDiamondExchange(owned, amount) {
  if (!owned || typeof owned !== "object") {
    return { ok: false, error: "Нет сейва" };
  }
  const need = Math.min(50_000, Math.max(0, Math.floor(Number(amount) || 0)));
  if (need <= 0) return { ok: false, error: "Сколько меняем?" };
  const dia = Math.floor(Number(owned.diamonds)) || 0;
  if (dia < need) {
    return { ok: false, error: `Нужно ${need} алмазов (есть ${dia})` };
  }
  const goldGain = need * GOLD_PER_DIAMOND;
  owned.diamonds = dia - need;
  owned.gold = Math.min(
    5_000_000,
    (Math.floor(Number(owned.gold)) || 0) + goldGain,
  );
  return { ok: true, goldGain, spent: need };
}

/**
 * Выдача фиксированной награды (дейлик/ачивка) с жёстким потолком.
 * Мутирует owned.
 */
export function applyClaimReward(owned, opts = {}) {
  if (!owned || typeof owned !== "object") {
    return { ok: false, error: "Нет сейва" };
  }
  const gold = Math.min(500, Math.max(0, Math.floor(Number(opts.gold) || 0)));
  const diamonds = Math.min(
    50,
    Math.max(0, Math.floor(Number(opts.diamonds) || 0)),
  );
  const xp = Math.min(2_000, Math.max(0, Math.floor(Number(opts.xp) || 0)));
  if (gold <= 0 && diamonds <= 0 && xp <= 0) {
    return { ok: false, error: "Пустая награда" };
  }
  if (xp > 0) {
    const granted = grantXp(normalizeProgress(owned), xp);
    owned.level = granted.level;
    owned.xp = granted.xp;
    owned.gold = Math.min(
      5_000_000,
      (Math.floor(Number(owned.gold)) || 0) + granted.totalGold + gold,
    );
    owned.diamonds = Math.min(
      100_000,
      (Math.floor(Number(owned.diamonds)) || 0) +
        granted.totalDiamonds +
        diamonds,
    );
  } else {
    owned.gold = Math.min(
      5_000_000,
      (Math.floor(Number(owned.gold)) || 0) + gold,
    );
    owned.diamonds = Math.min(
      100_000,
      (Math.floor(Number(owned.diamonds)) || 0) + diamonds,
    );
  }
  return { ok: true, gold, diamonds, xp };
}
