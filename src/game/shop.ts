export type DiamondPack = {
  id: string;
  title: string;
  diamonds: number;
  priceLabel: string;
  note: string;
};

export type GoldExchange = {
  id: string;
  title: string;
  diamonds: number;
  gold: number;
};

/** Пакеты 💎 за рубли (оплата через ЮKassa на сервере). */
export const DIAMOND_PACKS: DiamondPack[] = [
  {
    id: "dia_60",
    title: "Пакет искателя",
    diamonds: 60,
    priceLabel: "₽99",
    note: "Старт для магазина",
  },
  {
    id: "dia_180",
    title: "Пакет воина",
    diamonds: 180,
    priceLabel: "₽249",
    note: "+20 алмазов бонусом в цене",
  },
  {
    id: "dia_500",
    title: "Пакет оракула",
    diamonds: 500,
    priceLabel: "₽599",
    note: "Лучшее соотношение",
  },
  {
    id: "dia_2000",
    title: "Пакет эпика",
    diamonds: 2000,
    priceLabel: "₽1990",
    note: "Хватает на эпического оракула сразу",
  },
];

/**
 * Обмен кристалл→золото нарочно невыгодный (кристаллы дороже карт).
 * Пакеты ниже — быстрые пресеты; свободный обмен идёт по GOLD_PER_DIAMOND.
 */
export const GOLD_EXCHANGES: GoldExchange[] = [
  { id: "g_700", title: "Мешок монет", diamonds: 80, gold: 700 },
  { id: "g_2000", title: "Сундук казны", diamonds: 200, gold: 2000 },
  { id: "g_4800", title: "Сокровищница", diamonds: 420, gold: 4800 },
];

/** Сколько 🪙 даёт 1💎 при свободном обмене. */
export const GOLD_PER_DIAMOND = 9;

/** Быстрые шаги счётчика обмена. */
export const EXCHANGE_QUICK_AMOUNTS = [5, 10, 25, 50] as const;

export function goldForDiamonds(diamonds: number): number {
  return Math.max(0, Math.floor(diamonds)) * GOLD_PER_DIAMOND;
}

export const DIAMOND_PACK_MAP = Object.fromEntries(
  DIAMOND_PACKS.map((p) => [p.id, p]),
);

export const GOLD_EXCHANGE_MAP = Object.fromEntries(
  GOLD_EXCHANGES.map((e) => [e.id, e]),
);

/** Визуал набора валюты на витрине. */
export type ShopLootTier = "pouch" | "chest" | "chests3";

const SHOP_LOOT_ART_VER = "20261218shop1";

export const SHOP_LOOT_ART: Record<ShopLootTier, string> = {
  pouch: `/shop/pouch.jpg?v=${SHOP_LOOT_ART_VER}`,
  chest: `/shop/chest.jpg?v=${SHOP_LOOT_ART_VER}`,
  chests3: `/shop/chests3.jpg?v=${SHOP_LOOT_ART_VER}`,
};

/** По цене ₽: мешок → сундук → три сундука. */
export function shopLootTierByRub(priceRub: number): ShopLootTier {
  const rub = Math.floor(Number(priceRub) || 0);
  if (rub >= 500) return "chests3";
  if (rub >= 200) return "chest";
  return "pouch";
}

/** Запасной расчёт по сумме лута, если цены нет. */
export function shopLootTierByLoot(gold: number, diamonds: number): ShopLootTier {
  const score =
    Math.max(0, Math.floor(Number(gold) || 0)) +
    Math.max(0, Math.floor(Number(diamonds) || 0)) * 12;
  if (score >= 4000) return "chests3";
  if (score >= 1500) return "chest";
  return "pouch";
}

export function shopLootArtUrl(tier: ShopLootTier): string {
  return SHOP_LOOT_ART[tier];
}
