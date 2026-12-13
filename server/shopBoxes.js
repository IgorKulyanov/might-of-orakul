/**
 * Спец-боксы магазина: 1 юнит в аренду + золото/алмазы навсегда.
 * Каталог правится из админки (db.shopBoxes).
 */
import crypto from "node:crypto";

/** Стартовые 3 бокса — админ потом меняет как хочет. */
const DEFAULT_BOXES = [
  {
    id: "box_hook",
    title: "Крюк",
    cardId: "orc",
    gold: 800,
    diamonds: 30,
    priceRub: 99,
    rentalDays: 7,
    enabled: true,
    sort: 10,
  },
  {
    id: "box_hit",
    title: "Хит",
    cardId: "troll",
    gold: 1500,
    diamonds: 60,
    priceRub: 249,
    rentalDays: 14,
    enabled: true,
    sort: 20,
  },
  {
    id: "box_vault",
    title: "Казна",
    cardId: "scorpicora",
    gold: 3000,
    diamonds: 150,
    priceRub: 599,
    rentalDays: 30,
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
    rentalDays: clampInt(src.rentalDays, 1, 365),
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
 * Снять истёкшую аренду: юнит из колод убрать, осколки/апгрейды не трогать.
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
 * Выдать покупку бокса: 🪙+💎 навсегда, юнит в аренду (если нет постоянной копии).
 * @param {any} owned
 * @param {{ cardId: string, gold: number, diamonds: number, rentalDays: number }} box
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
  const days = Math.max(1, Math.floor(Number(box.rentalDays) || 1));
  if (!cardId) return { owned, rented: false, reason: "no_card" };

  // Постоянный владелец: только валюта, аренду не вешаем.
  if (permanentCopies(owned, cardId) > 0) {
    return { owned, rented: false, reason: "already_owned" };
  }

  const rentals =
    owned.cardRentals && typeof owned.cardRentals === "object"
      ? { ...owned.cardRentals }
      : {};
  const prev = Math.floor(Number(rentals[cardId]) || 0);
  const base = Math.max(nowMs(), prev);
  rentals[cardId] = base + days * 24 * 60 * 60 * 1000;
  owned.cardRentals = rentals;
  return { owned, rented: true, expiresAt: rentals[cardId] };
}
