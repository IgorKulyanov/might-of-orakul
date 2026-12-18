/**
 * Спец-боксы магазина: юнит навсегда + золото/алмазы.
 * Каталог правится из админки (db.shopBoxes).
 */
import crypto from "node:crypto";

/**
 * Спецбоксы: карта навсегда + скромный лут.
 * ₽ ≈ 40–60% от цены разлока осколками (T2≈640💎, T3≈2.5k💎 при ~₽1/💎),
 * чтобы витрина не убивала магазин осколков.
 */
const DEFAULT_BOXES = [
  {
    id: "box_hook",
    title: "Крюк",
    cardId: "orc",
    gold: 400,
    diamonds: 20,
    priceRub: 399,
    enabled: true,
    sort: 10,
  },
  {
    id: "box_hit",
    title: "Хит",
    cardId: "troll",
    gold: 600,
    diamonds: 50,
    priceRub: 999,
    enabled: true,
    sort: 20,
  },
  {
    id: "box_vault",
    title: "Казна",
    cardId: "scorpicora",
    gold: 800,
    diamonds: 70,
    priceRub: 1199,
    enabled: true,
    sort: 30,
  },
];

function nowMs() {
  return Date.now();
}

function clampInt(n, min, max) {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function newBoxId() {
  return `box_${crypto.randomBytes(4).toString("hex")}`;
}

/**
 * @param {any} db
 */
export function ensureShopBoxes(db) {
  if (!Array.isArray(db.shopBoxes) || db.shopBoxes.length === 0) {
    db.shopBoxes = DEFAULT_BOXES.map((b) => ({ ...b }));
  }
  // Разово: старые боксы с арендой → актуальные цены «навсегда».
  if (!db.shopBoxesPermanentV1) {
    const byId = Object.fromEntries(DEFAULT_BOXES.map((b) => [b.id, b]));
    db.shopBoxes = (db.shopBoxes || []).map((raw) => {
      const id = String(raw?.id || "");
      if (byId[id]) return { ...byId[id] };
      const n = normalizeBox(raw);
      if (n.error) return raw;
      const { rentalDays: _drop, ...rest } = n;
      return rest;
    });
    for (const b of DEFAULT_BOXES) {
      if (!db.shopBoxes.some((x) => x && x.id === b.id)) {
        db.shopBoxes.push({ ...b });
      }
    }
    db.shopBoxesPermanentV1 = true;
  }
  // Разово: баланс витрины (дороговизна + меньше лута).
  if (!db.shopBoxesBalanceV2) {
    const byId = Object.fromEntries(DEFAULT_BOXES.map((b) => [b.id, b]));
    db.shopBoxes = (db.shopBoxes || []).map((raw) => {
      const id = String(raw?.id || "");
      if (byId[id]) return { ...byId[id] };
      return raw;
    });
    for (const b of DEFAULT_BOXES) {
      if (!db.shopBoxes.some((x) => x && x.id === b.id)) {
        db.shopBoxes.push({ ...b });
      }
    }
    db.shopBoxesBalanceV2 = true;
  }
  return db.shopBoxes;
}

/**
 * @param {any} raw
 */
export function normalizeBox(raw, { partial = false } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const id =
    typeof src.id === "string" && /^box_[a-z0-9_]{2,32}$/i.test(src.id)
      ? src.id
      : newBoxId();
  const title = String(src.title || "Бокс")
    .replace(/[\u0000-\u001f<>]/g, "")
    .trim()
    .slice(0, 48);
  const cardId = String(src.cardId || "")
    .trim()
    .slice(0, 64);
  if (!partial && !cardId) {
    return { error: "Укажи карту (cardId)" };
  }
  return {
    id,
    title: title || "Бокс",
    cardId,
    gold: clampInt(src.gold, 0, 100_000),
    diamonds: clampInt(src.diamonds, 0, 10_000),
    priceRub: clampInt(src.priceRub, 1, 100_000),
    /** @deprecated аренды больше нет — поле игнорим, оставляем 0 для старых клиентов */
    rentalDays: 0,
    enabled: src.enabled !== false,
    sort: clampInt(src.sort, 0, 10_000),
  };
}

/**
 * @param {any} db
 */
export function listShopBoxes(db, { onlyEnabled = false } = {}) {
  const list = ensureShopBoxes(db)
    .map((b) => normalizeBox(b))
    .filter((b) => !b.error);
  list.sort((a, b) => a.sort - b.sort || a.title.localeCompare(b.title, "ru"));
  if (onlyEnabled) return list.filter((b) => b.enabled);
  return list;
}

/**
 * @param {any} db
 * @param {string} id
 */
export function getShopBox(db, id) {
  const want = String(id || "").trim();
  return listShopBoxes(db).find((b) => b.id === want) || null;
}

/**
 * @param {any} db
 * @param {any} raw
 */
export function upsertShopBox(db, raw) {
  ensureShopBoxes(db);
  const box = normalizeBox(raw);
  if (box.error) return { error: box.error, status: 400 };
  if (!box.cardId) return { error: "Укажи карту", status: 400 };
  const i = db.shopBoxes.findIndex((b) => b && b.id === box.id);
  if (i >= 0) db.shopBoxes[i] = box;
  else db.shopBoxes.push(box);
  return { ok: true, box };
}

/**
 * @param {any} db
 * @param {string} id
 */
export function deleteShopBox(db, id) {
  ensureShopBoxes(db);
  const want = String(id || "").trim();
  const before = db.shopBoxes.length;
  db.shopBoxes = db.shopBoxes.filter((b) => b && b.id !== want);
  if (db.shopBoxes.length === before) {
    return { error: "Бокс не найден", status: 404 };
  }
  return { ok: true };
}

/**
 * Постоянная копия (не аренда).
 * @param {any} owned
 * @param {string} cardId
 */
export function permanentCopies(owned, cardId) {
  if (!owned || typeof owned !== "object") return 0;
  const col = owned.collection;
  if (col && typeof col === "object") {
    const n = Math.floor(Number(col[cardId]) || 0);
    if (n > 0) return n;
  }
  const unlocked = Array.isArray(owned.unlocked) ? owned.unlocked : [];
  return unlocked.includes(cardId) ? 1 : 0;
}

/**
 * Снять истёкшую аренду (старые покупки): юнит из колод убрать.
 * @param {any} owned
 */
export function expireCardRentals(owned) {
  if (!owned || typeof owned !== "object") return owned;
  const rentals =
    owned.cardRentals && typeof owned.cardRentals === "object"
      ? { ...owned.cardRentals }
      : {};
  const now = nowMs();
  const expired = [];
  for (const [id, exp] of Object.entries(rentals)) {
    const t = Math.floor(Number(exp) || 0);
    if (t <= now) {
      expired.push(id);
      delete rentals[id];
    }
  }
  if (expired.length === 0) {
    owned.cardRentals = rentals;
    return owned;
  }
  const decks =
    owned.decks && typeof owned.decks === "object" ? { ...owned.decks } : {};
  for (const [deckId, cards] of Object.entries(decks)) {
    if (!Array.isArray(cards)) continue;
    decks[deckId] = cards.filter((cid) => {
      const id = String(cid || "");
      if (!expired.includes(id)) return true;
      return permanentCopies(owned, id) > 0;
    });
  }
  owned.decks = decks;
  owned.cardRentals = rentals;
  return owned;
}

/**
 * Выдать покупку бокса: 🪙+💎 и юнит в коллекцию навсегда (1 копия).
 * Осколки (cardShards) и уже накопленная прокачка (cardUpgrades) не трогаем;
 * если прокачки ещё нет — карта появляется с ур.1.
 * @param {any} owned
 * @param {{ cardId: string, gold: number, diamonds: number }} box
 */
export function grantShopBoxPurchase(owned, box) {
  if (!owned || typeof owned !== "object") {
    owned = {
      unlocked: [],
      purchased: [],
      collection: {},
      decks: {},
      activeDeckId: "main",
      gold: 0,
      diamonds: 0,
      level: 1,
      xp: 0,
      cardRentals: {},
      cardShards: {},
      cardUpgrades: {},
    };
  }
  expireCardRentals(owned);
  const goldAdd = Math.max(0, Math.floor(Number(box.gold) || 0));
  const diaAdd = Math.max(0, Math.floor(Number(box.diamonds) || 0));
  owned.gold = Math.min(
    5_000_000,
    Math.max(0, (Number(owned.gold) || 0) + goldAdd),
  );
  owned.diamonds = Math.min(
    100_000,
    Math.max(0, (Number(owned.diamonds) || 0) + diaAdd),
  );

  const cardId = String(box.cardId || "").slice(0, 64);
  if (!cardId) return { owned, granted: false, reason: "no_card" };

  // Снять старую аренду этой карты — теперь постоянная (или уже была).
  if (owned.cardRentals && typeof owned.cardRentals === "object") {
    const rentals = { ...owned.cardRentals };
    delete rentals[cardId];
    owned.cardRentals = rentals;
  }

  // Уже есть постоянная копия: только валюта. Осколки/ур. не сбрасываем.
  if (permanentCopies(owned, cardId) > 0) {
    return { owned, granted: false, reason: "already_owned" };
  }

  const unlocked = new Set(
    Array.isArray(owned.unlocked) ? owned.unlocked : [],
  );
  const purchased = new Set(
    Array.isArray(owned.purchased) ? owned.purchased : [],
  );
  const collection =
    owned.collection && typeof owned.collection === "object"
      ? { ...owned.collection }
      : {};
  unlocked.add(cardId);
  purchased.add(cardId);
  // В колоде максимум 1 одинаковая карта.
  collection[cardId] = 1;
  owned.unlocked = [...unlocked].slice(0, 500);
  owned.purchased = [...purchased].slice(0, 500);
  owned.collection = collection;

  // Прокачка: не понижаем и не затираем; без записи — ур.1. Осколки не трогаем.
  const upgrades =
    owned.cardUpgrades && typeof owned.cardUpgrades === "object"
      ? { ...owned.cardUpgrades }
      : {};
  const prevLv = Math.floor(Number(upgrades[cardId]) || 0);
  if (prevLv < 1) upgrades[cardId] = 1;
  owned.cardUpgrades = upgrades;

  return { owned, granted: true };
}
