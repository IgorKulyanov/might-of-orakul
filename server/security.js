/**
 * Защита API: лимиты, санитизация сейва, антибрутфорс.
 * Не панацея от читов в соло (клиентский движок), но режет тупые атаки и накрутку на сервере.
 * Рост коллекции/эпиков через PUT запрещён — только POST /api/shop/*.
 */
import { clampOwnedShopGains } from "./shopCatalog.js";

const loginFails = new Map(); // ip|login -> { n, until }
const hitBuckets = new Map(); // key -> { n, reset }

const MAX_GOLD = 5_000_000;
const MAX_DIAMONDS = 100_000;
const MAX_LEVEL = 50;
const MAX_XP = 2_000_000;
const DECK_MAX = 40;
const DECK_MIN = 1;

export function clientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length) return xf.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

/** Простой sliding window: maxN запросов за windowMs. */
export function rateLimit(key, maxN, windowMs) {
  const now = Date.now();
  let b = hitBuckets.get(key);
  if (!b || now > b.reset) {
    b = { n: 0, reset: now + windowMs };
    hitBuckets.set(key, b);
  }
  b.n += 1;
  if (b.n > maxN) {
    return { ok: false, retryAfterMs: Math.max(0, b.reset - now) };
  }
  return { ok: true };
}

export function rateLimitMiddleware(opts) {
  const {
    name,
    maxN = 60,
    windowMs = 60_000,
    keyFn = (req) => `${name}:${clientIp(req)}`,
  } = opts;
  // QA/нагрузочный прогон с одного IP — иначе 8 рег/мин режут тест.
  const relax =
    process.env.ORACUL_QA_RELAX === "1"
      ? Math.max(1, Number(process.env.ORACUL_QA_RELAX_MUL) || 80)
      : 1;
  const cap = Math.max(1, Math.floor(maxN * relax));
  return (req, res, next) => {
    const r = rateLimit(keyFn(req), cap, windowMs);
    if (!r.ok) {
      res.status(429).json({
        error: "Слишком много запросов, подожди немного",
        retryAfterMs: r.retryAfterMs,
      });
      return;
    }
    next();
  };
}

export function checkLoginThrottle(ip, login) {
  const key = `${ip}|${login}`;
  const row = loginFails.get(key);
  const now = Date.now();
  if (row?.until && now < row.until) {
    return {
      ok: false,
      error: "Слишком много неверных попыток. Подожди минуту.",
    };
  }
  return { ok: true, key };
}

export function noteLoginFail(key) {
  const now = Date.now();
  const row = loginFails.get(key) || { n: 0, until: 0 };
  row.n += 1;
  if (row.n >= 8) {
    row.until = now + 60_000;
    row.n = 0;
  }
  loginFails.set(key, row);
}

export function noteLoginOk(key) {
  loginFails.delete(key);
}

/** Логин аккаунта: латиница/цифры, без пробелов и кириллицы. */
export function sanitizeLogin(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_\-.]/g, "")
    .slice(0, 24);
}

export function sanitizeDisplayName(raw) {
  return String(raw || "")
    .replace(/[\u0000-\u001f<>]/g, "")
    .trim()
    .slice(0, 24);
}

/** Текст чата / фидбека: без HTML-управляющих, длина ограничена. */
export function sanitizeChatText(raw, maxLen = 200) {
  return String(raw || "")
    .replace(/[\u0000-\u001f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeHeroId(raw) {
  const id = String(raw || "");
  if (!/^hero_[a-z0-9_]{2,32}$/i.test(id)) return null;
  return id;
}

function isPlainObj(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

const OWNED_OBJ_KEYS = [
  "collection",
  "decks",
  "cardUpgrades",
  "cardShards",
  "schoolTrailCleared",
  "schoolTrailDrafts",
  "cardRentals",
];
const OWNED_ARR_KEYS = [
  "unlocked",
  "purchased",
  "unlockedHeroes",
  "oracleSkillsOwned",
];

/** Ложная школа life на чистом ур.1 (баг старого merge) — её можно снять. */
function accidentalHomeFaction(o) {
  if (o.homeFaction !== "life") return false;
  if ((o.heroId ?? "hero_life") !== "hero_life") return false;
  if ((Number(o.level) || 1) > 1) return false;
  if (Array.isArray(o.purchased) && o.purchased.length) return false;
  if (
    Array.isArray(o.unlockedHeroes) &&
    o.unlockedHeroes.some((id) => /_epic$/i.test(String(id)))
  ) {
    return false;
  }
  const cleared = Math.floor(Number(o.schoolTrailCleared?.life) || 0);
  const draft = o.schoolTrailDrafts?.life;
  if (cleared >= 5 && Array.isArray(draft) && draft.length) return false;
  return true;
}

/**
 * Аренда только с сервера (оплата бокса). Клиент не может себе накинуть срок.
 * Истёкшие — выкидываем; осколки/апгрейды не трогаем.
 */
function sanitizeCardRentals(base, next) {
  const prevR =
    base.cardRentals && typeof base.cardRentals === "object"
      ? base.cardRentals
      : {};
  const rentals = {};
  const now = Date.now();
  const expired = [];
  for (const [k, v] of Object.entries(prevR)) {
    const t = Math.floor(Number(v) || 0);
    const id = String(k).slice(0, 64);
    if (t > now) rentals[id] = t;
    else if (t > 0) expired.push(id);
  }
  next.cardRentals = rentals;
  if (expired.length === 0 || !next.decks || typeof next.decks !== "object") {
    return;
  }
  const col =
    next.collection && typeof next.collection === "object"
      ? next.collection
      : {};
  const unlocked = Array.isArray(next.unlocked) ? next.unlocked : [];
  const expSet = new Set(expired);
  for (const [deckId, cards] of Object.entries(next.decks)) {
    if (!Array.isArray(cards)) continue;
    next.decks[deckId] = cards.filter((cid) => {
      const id = String(cid || "");
      if (!expSet.has(id)) return true;
      const n = Math.floor(Number(col[id]) || 0);
      if (n > 0) return true;
      return unlocked.includes(id);
    });
  }
}

/**
 * Урезать owned: потолки валюты/уровня, колоды только строками-id.
 * opts.allowDiamondDrop=false — клиент не видел текущих алмазов сервера
 * (старая вкладка/кэш): списать алмазы ему нельзя.
 * opts.allowGoldMutate=false — то же для золота: старый сейв не откатывает
 * покупку осколков и не возвращает списанное золото.
 */
export function sanitizeOwned(raw, prev, opts = {}) {
  if (!isPlainObj(raw)) return prev ?? null;
  const allowDiamondDrop = opts.allowDiamondDrop !== false;
  const allowGoldMutate = opts.allowGoldMutate !== false;
  const base = isPlainObj(prev) ? { ...prev } : {};
  const next = { ...base, ...raw };
  // Битый тип поля (строка/массив вместо карты) не должен обнулять прогресс.
  for (const k of OWNED_OBJ_KEYS) {
    if (k in raw && !isPlainObj(raw[k])) next[k] = base[k];
  }
  for (const k of OWNED_ARR_KEYS) {
    if (k in raw && !Array.isArray(raw[k])) next[k] = base[k];
  }

  next.gold = clampInt(next.gold, 0, MAX_GOLD, base.gold ?? 0);
  next.diamonds = clampInt(next.diamonds, 0, MAX_DIAMONDS, base.diamonds ?? 0);
  next.level = clampInt(next.level, 1, MAX_LEVEL, base.level ?? 1);
  next.xp = clampInt(next.xp, 0, MAX_XP, base.xp ?? 0);
  sanitizeCardRentals(base, next);

  // Анти-накрутка: клиент не может резко накинуть валюту.
  // Алмазы с ЮKassa/админки приходят через pendingGrants ПОСЛЕ sanitizeOwned.
  const prevGold = Number(base.gold) || 0;
  const prevDia = Number(base.diamonds) || 0;
  if (!allowGoldMutate) {
    // Старая вкладка после shop/buy иначе возвращает золото и путает витрину.
    next.gold = prevGold;
  } else {
    // Обмен 💎→🪙 и награды боя — до ~5–10к за сейв; 15к с запасом.
    if (next.gold > prevGold + 15_000) next.gold = prevGold + 15_000;
    // Золото через PUT нельзя СНИЖАТЬ. Списание — только shop/buy|buy-hero.
    if (next.gold < prevGold) {
      console.warn(
        "[orakul] blocked gold drop via PUT owned",
        prevGold,
        "→",
        next.gold,
      );
      next.gold = prevGold;
    }
  }
  // Дейлики/арена/апы — единицы алмазов. +40/сейв режет «телепорт пакета» с клиента.
  if (next.diamonds > prevDia + 40) next.diamonds = prevDia + 40;
  if (!allowDiamondDrop && next.diamonds < prevDia) {
    console.warn(
      "[orakul] blocked stale diamonds drop via PUT owned",
      prevDia,
      "→",
      next.diamonds,
    );
    next.diamonds = prevDia;
  }

  if (typeof next.heroId === "string") {
    const h = sanitizeHeroId(next.heroId);
    if (h) next.heroId = h;
    else delete next.heroId;
  }

  if (next.decks && typeof next.decks === "object") {
    const decks = {};
    for (const [k, v] of Object.entries(next.decks)) {
      if (!Array.isArray(v)) continue;
      const id = String(k).slice(0, 32);
      decks[id] = v
        .map((c) => String(c).slice(0, 64))
        .filter(Boolean)
        .slice(0, DECK_MAX);
    }
    next.decks = decks;
  }

  if (Array.isArray(next.unlocked)) {
    next.unlocked = [
      ...new Set(next.unlocked.map((c) => String(c).slice(0, 64))),
    ].slice(0, 500);
  }

  if (next.collection && typeof next.collection === "object") {
    const col = {};
    for (const [k, v] of Object.entries(next.collection)) {
      const n = Math.floor(Number(v));
      if (!Number.isFinite(n) || n <= 0) continue;
      col[String(k).slice(0, 64)] = Math.min(20, n);
    }
    next.collection = col;
  }

  if (Array.isArray(next.purchased)) {
    next.purchased = [
      ...new Set(next.purchased.map((c) => String(c).slice(0, 64))),
    ].slice(0, 500);
  }

  if (Array.isArray(next.unlockedHeroes)) {
    next.unlockedHeroes = [
      ...new Set(next.unlockedHeroes.map((c) => String(c).slice(0, 64))),
    ].slice(0, 50);
  }

  // Прокачка карт: max(клиент, сервер) — телефон с пустым {} не затирает покупки с ПК.
  {
    const prevUp =
      base.cardUpgrades && typeof base.cardUpgrades === "object"
        ? base.cardUpgrades
        : {};
    const nextUp =
      next.cardUpgrades && typeof next.cardUpgrades === "object"
        ? next.cardUpgrades
        : {};
    const up = {};
    for (const src of [prevUp, nextUp]) {
      for (const [k, v] of Object.entries(src)) {
        const n = Math.floor(Number(v));
        if (!Number.isFinite(n) || n < 1) continue;
        const id = String(k).slice(0, 64);
        up[id] = Math.min(3, Math.max(up[id] || 1, n));
      }
    }
    next.cardUpgrades = up;
  }
  {
    // Осколки меняют только shop/buy и shop/unlock. PUT сейва их не трогает:
    // иначе старая вкладка откатывает или накручивает счётчик любой карты.
    const prevSh =
      base.cardShards && typeof base.cardShards === "object"
        ? base.cardShards
        : {};
    const sh = {};
    for (const [k, v] of Object.entries(prevSh)) {
      const n = Math.floor(Number(v));
      if (!Number.isFinite(n) || n <= 0) continue;
      const id = String(k).slice(0, 64);
      sh[id] = Math.min(50_000, n);
    }
    next.cardShards = sh;
  }

  // Умения оракула: union — ПК со старым сейвом не затирает покупки с телефона.
  {
    const prevSk = Array.isArray(base.oracleSkillsOwned)
      ? base.oracleSkillsOwned.map((c) => String(c).slice(0, 64))
      : [];
    const nextSk = Array.isArray(next.oracleSkillsOwned)
      ? next.oracleSkillsOwned.map((c) => String(c).slice(0, 64))
      : [];
    const union = [...new Set([...prevSk, ...nextSk])].slice(0, 40);
    next.oracleSkillsOwned = union;
    const ownedSet = new Set(union);
    const filled = (lo) =>
      Array.isArray(lo)
        ? lo.filter((id) => typeof id === "string" && ownedSet.has(id)).length
        : 0;
    const prevLo = base.oracleSkillLoadout;
    const nextLo = next.oracleSkillLoadout;
    const pick =
      filled(nextLo) >= filled(prevLo) ? nextLo : (prevLo ?? nextLo);
    if (Array.isArray(pick)) {
      next.oracleSkillLoadout = pick
        .slice(0, 4)
        .map((id) =>
          id && ownedSet.has(String(id)) ? String(id).slice(0, 64) : null,
        );
      while (next.oracleSkillLoadout.length < 4) {
        next.oracleSkillLoadout.push(null);
      }
    }
    const prevPts = Math.max(0, Math.floor(Number(base.willPoints) || 0));
    const nextPts = Math.max(0, Math.floor(Number(next.willPoints) || 0));
    if (nextSk.length < union.length) {
      // Клиент без части умений — не возвращаем очки чужих покупок.
      next.willPoints = Math.min(prevPts, nextPts || prevPts);
    } else if (Number.isFinite(Number(next.willPoints))) {
      next.willPoints = Math.min(1000, nextPts);
    } else if (Number.isFinite(Number(base.willPoints))) {
      next.willPoints = Math.min(1000, prevPts);
    }
  }

  // Тропы школ: max по школе — пустой/старый клиент не откатывает 5/5.
  {
    const prevCleared =
      base.schoolTrailCleared && typeof base.schoolTrailCleared === "object"
        ? base.schoolTrailCleared
        : {};
    const nextCleared =
      next.schoolTrailCleared && typeof next.schoolTrailCleared === "object"
        ? next.schoolTrailCleared
        : {};
    const cleared = {};
    for (const src of [prevCleared, nextCleared]) {
      for (const [k, v] of Object.entries(src)) {
        const n = Math.max(0, Math.min(5, Math.floor(Number(v) || 0)));
        if (!n) continue;
        const id = String(k).slice(0, 24);
        cleared[id] = Math.max(cleared[id] || 0, n);
      }
    }
    next.schoolTrailCleared = cleared;
    next.schoolTrailWins = Math.max(
      Math.floor(Number(base.schoolTrailWins) || 0),
      Math.floor(Number(next.schoolTrailWins) || 0),
    );
    const prevDrafts =
      base.schoolTrailDrafts && typeof base.schoolTrailDrafts === "object"
        ? base.schoolTrailDrafts
        : {};
    const nextDrafts =
      next.schoolTrailDrafts && typeof next.schoolTrailDrafts === "object"
        ? next.schoolTrailDrafts
        : {};
    const draftKeys = new Set([
      ...Object.keys(prevDrafts),
      ...Object.keys(nextDrafts),
    ]);
    const drafts = {};
    const asList = (v) => (Array.isArray(v) ? v : []);
    for (const k of draftKeys) {
      const id = String(k).slice(0, 24);
      drafts[id] = [
        ...new Set(
          [...asList(prevDrafts[k]), ...asList(nextDrafts[k])]
            .map((c) => String(c).slice(0, 64))
            .filter(Boolean),
        ),
      ].slice(0, 12);
    }
    next.schoolTrailDrafts = drafts;
    next.schoolTrailGrandRewardClaimed = Boolean(
      base.schoolTrailGrandRewardClaimed || next.schoolTrailGrandRewardClaimed,
    );
  }

  // Клиент после ложного онбординга шлёт «чистый лист» — не затирать прогресс.
  const prevHome = base.homeFaction;
  const nextHome = next.homeFaction;
  const prevColN = Object.values(
    base.collection && typeof base.collection === "object"
      ? base.collection
      : {},
  ).reduce((s, n) => s + (Math.floor(Number(n)) || 0), 0);
  const nextColN = Object.values(next.collection || {}).reduce(
    (s, n) => s + (Math.floor(Number(n)) || 0),
    0,
  );
  const prevTrailN = Object.values(
    base.schoolTrailCleared && typeof base.schoolTrailCleared === "object"
      ? base.schoolTrailCleared
      : {},
  ).reduce((s, n) => s + (Math.floor(Number(n)) || 0), 0);
  const looksFresh =
    !nextHome &&
    (Number(next.level) || 1) <= 1 &&
    nextColN === 0 &&
    !(Array.isArray(next.purchased) && next.purchased.length);
  // Старая вкладка «ещё на тропах» без школы — не снимать уже выбранную школу.
  const lostHome = Boolean(prevHome) && !nextHome && !accidentalHomeFaction(base);
  const switchedHome =
    Boolean(prevHome) &&
    Boolean(nextHome) &&
    String(nextHome) !== String(prevHome) &&
    !accidentalHomeFaction(base);
  if (switchedHome) {
    console.warn(
      "[orakul] blocked homeFaction switch via PUT /api/me",
      prevHome,
      "→",
      nextHome,
    );
    next.homeFaction = base.homeFaction;
    next.heroId = base.heroId ?? next.heroId;
    next.collection = base.collection;
    next.purchased = base.purchased;
    next.unlocked = base.unlocked;
    next.unlockedHeroes = base.unlockedHeroes;
    next.decks = base.decks;
    next.activeDeckId = base.activeDeckId;
    next.schoolTrailDrafts = base.schoolTrailDrafts;
  }
  if (
    ((prevHome || prevColN >= 4 || (Number(base.level) || 1) > 1 || prevTrailN > 0) &&
      looksFresh) ||
    lostHome
  ) {
    console.warn(
      lostHome
        ? "[orakul] blocked homeFaction drop via PUT /api/me"
        : "[orakul] blocked wipe of progressed owned via PUT /api/me",
    );
    next.homeFaction = base.homeFaction;
    next.heroId = base.heroId ?? next.heroId;
    next.collection = base.collection;
    next.purchased = base.purchased;
    next.unlocked = base.unlocked;
    next.unlockedHeroes = base.unlockedHeroes;
    next.decks = base.decks;
    next.level = base.level;
    next.xp = base.xp;
    next.gold = base.gold;
    next.diamonds = base.diamonds;
    next.schoolTrailCleared = base.schoolTrailCleared;
    next.schoolTrailWins = base.schoolTrailWins;
    next.schoolTrailDrafts = base.schoolTrailDrafts;
    next.schoolTrailGrandRewardClaimed = base.schoolTrailGrandRewardClaimed;
  }

  // Монотонно: старая вкладка/кэш не откатывает уровень и купленное.
  // Законный сброс (wipe / в тропы) делает только админка на сервере.
  {
    const prevLevel = clampInt(base.level, 1, MAX_LEVEL, 1);
    const prevXp = clampInt(base.xp, 0, MAX_XP, 0);
    if (next.level < prevLevel) {
      console.warn(
        "[orakul] blocked level drop via PUT owned",
        prevLevel,
        "→",
        next.level,
      );
      next.level = prevLevel;
      next.xp = prevXp;
    } else if (next.level === prevLevel && next.xp < prevXp) {
      next.xp = prevXp;
    }

    const prevPurchased = Array.isArray(base.purchased)
      ? base.purchased.map((c) => String(c).slice(0, 64))
      : [];
    if (prevPurchased.length) {
      next.purchased = [
        ...new Set([
          ...prevPurchased,
          ...(Array.isArray(next.purchased) ? next.purchased : []),
        ]),
      ].slice(0, 500);
      const prevCol = isPlainObj(base.collection) ? base.collection : {};
      const col = isPlainObj(next.collection) ? { ...next.collection } : {};
      for (const id of prevPurchased) {
        const n = Math.min(20, Math.floor(Number(prevCol[id])) || 0);
        if (n > (col[id] || 0)) col[id] = n;
      }
      next.collection = col;
      if (Array.isArray(next.unlocked)) {
        next.unlocked = [
          ...new Set([
            ...next.unlocked,
            ...prevPurchased.filter((id) => (col[id] || 0) > 0),
          ]),
        ].slice(0, 500);
      }
    }

    if (Array.isArray(base.unlockedHeroes) && base.unlockedHeroes.length) {
      next.unlockedHeroes = [
        ...new Set([
          ...base.unlockedHeroes.map((c) => String(c).slice(0, 64)),
          ...(Array.isArray(next.unlockedHeroes) ? next.unlockedHeroes : []),
        ]),
      ].slice(0, 50);
    }
  }

  const clamped = clampOwnedShopGains(base, next);
  /* Открытие в оракул — только POST /api/shop/unlock (кнопка осколков). */
  return clamped;
}

function clampInt(v, min, max, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function validateDeckIds(deck, knownIds) {
  if (!Array.isArray(deck)) return { ok: false, error: "Колода битая" };
  if (deck.length < DECK_MIN || deck.length > DECK_MAX) {
    return { ok: false, error: `В колоде нужно от ${DECK_MIN} до ${DECK_MAX} карт` };
  }
  for (const id of deck) {
    const s = String(id);
    if (!knownIds.has(s)) {
      return { ok: false, error: `Неизвестная карта: ${s.slice(0, 40)}` };
    }
  }
  return { ok: true };
}

export const LIMITS = {
  MAX_GOLD,
  MAX_DIAMONDS,
  MAX_LEVEL,
  DECK_MAX,
};

/** Периодическая уборка карт лимитов. */
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of hitBuckets) {
    if (now > b.reset) hitBuckets.delete(k);
  }
  for (const [k, row] of loginFails) {
    if (row.until && now > row.until + 60_000) loginFails.delete(k);
  }
}, 120_000).unref?.();
