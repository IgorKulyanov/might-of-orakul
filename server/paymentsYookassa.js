/**
 * ЮKassa REST: покупка пакетов алмазов.
 * Env: YOOKASSA_SHOP_ID, YOOKASSA_SECRET_KEY
 * Optional: YOOKASSA_RETURN_URL, YOOKASSA_SEND_RECEIPT=1
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { v4 as uuid } from "uuid";
import { getShopBox, grantShopBoxPurchase } from "./shopBoxes.js";
import { loadFeatureFlags } from "./featureFlags.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORACUL_DATA_DIR
  ? path.resolve(process.env.ORACUL_DATA_DIR)
  : path.join(__dirname, "data");
const ORDERS_FILE = path.join(DATA_DIR, "payment-orders.json");

/** Серверная витрина — клиенту не доверяем. */
export const DIAMOND_PACKS_SERVER = {
  dia_60: {
    id: "dia_60",
    title: "Пакет искателя",
    diamonds: 60,
    amountRub: 99,
  },
  dia_180: {
    id: "dia_180",
    title: "Пакет воина",
    diamonds: 180,
    amountRub: 249,
  },
  dia_500: {
    id: "dia_500",
    title: "Пакет оракула",
    diamonds: 500,
    amountRub: 599,
  },
  dia_2000: {
    id: "dia_2000",
    title: "Пакет эпика",
    diamonds: 2000,
    amountRub: 1990,
  },
};

const YK_API = "https://api.yookassa.ru/v3";

function shopId() {
  return String(process.env.YOOKASSA_SHOP_ID || "").trim();
}

function secretKey() {
  return String(process.env.YOOKASSA_SECRET_KEY || "").trim();
}

export function isYookassaConfigured() {
  return shopId().length > 0 && secretKey().length >= 8;
}

/** Сводка оплат за окно (для админки). */
export function summarizePaymentEconomy(opts = {}) {
  const hours = Math.max(1, Math.min(168, Math.floor(Number(opts.hours) || 24)));
  const since = Date.now() - hours * 3600_000;
  const store = loadStore();
  const orders = Object.values(store.orders || {});
  let paidRub = 0;
  let paidDiamonds = 0;
  let paidGold = 0;
  let paidCount = 0;
  let pendingCount = 0;
  /** @type {Record<string, number>} */
  const byOffer = {};
  /** @type {Array<object>} */
  const recent = [];

  for (const row of orders) {
    if (!row || typeof row !== "object") continue;
    const status = String(row.status || "");
    if (status === "pending" || status === "pending_payment" || status === "created") {
      pendingCount += 1;
    }
    if (status !== "paid") continue;
    const t = Date.parse(row.paidAt || row.createdAt || "");
    if (!Number.isFinite(t) || t < since) continue;
    paidCount += 1;
    const rub = Number(row.amountRub ?? row.amount) || 0;
    const dia = Number(row.diamonds) || 0;
    const gold = Number(row.gold) || 0;
    paidRub += rub;
    paidDiamonds += dia;
    paidGold += gold;
    const offerKey = String(row.boxId || row.packId || row.kind || "other").slice(
      0,
      48,
    );
    byOffer[offerKey] = (byOffer[offerKey] || 0) + 1;
    recent.push({
      orderId: row.orderId || null,
      login: row.login || null,
      packId: row.packId || null,
      boxId: row.boxId || null,
      amountRub: rub,
      diamonds: dia,
      gold,
      paidAt: row.paidAt || null,
    });
  }

  recent.sort((a, b) => {
    const ta = Date.parse(a.paidAt || "") || 0;
    const tb = Date.parse(b.paidAt || "") || 0;
    return tb - ta;
  });

  return {
    hours,
    paidCount,
    paidRub: Math.round(paidRub * 100) / 100,
    paidDiamonds,
    paidGold,
    pendingCount,
    byOffer,
    recent: recent.slice(0, 25),
    yookassaConfigured: isYookassaConfigured(),
  };
}

/** Оплаты конкретного логина (для карточки игрока). */
export function listPaidOrdersForLogin(login, opts = {}) {
  const q = String(login || "")
    .trim()
    .toLowerCase();
  if (!q) return { count: 0, rub: 0, diamonds: 0, recent: [] };
  const days = Math.max(1, Math.min(365, Math.floor(Number(opts.days) || 90)));
  const since = Date.now() - days * 24 * 3600_000;
  const store = loadStore();
  const recent = [];
  let rub = 0;
  let diamonds = 0;
  for (const row of Object.values(store.orders || {})) {
    if (!row || String(row.status) !== "paid") continue;
    if (String(row.login || "").toLowerCase() !== q) continue;
    const t = Date.parse(row.paidAt || row.createdAt || "");
    if (!Number.isFinite(t) || t < since) continue;
    const amountRub = Number(row.amountRub) || 0;
    const dia = Number(row.diamonds) || 0;
    rub += amountRub;
    diamonds += dia;
    recent.push({
      orderId: row.orderId || null,
      packId: row.packId || null,
      boxId: row.boxId || null,
      amountRub,
      diamonds: dia,
      gold: Number(row.gold) || 0,
      paidAt: row.paidAt || null,
    });
  }
  recent.sort(
    (a, b) =>
      (Date.parse(b.paidAt || "") || 0) - (Date.parse(a.paidAt || "") || 0),
  );
  return {
    count: recent.length,
    rub: Math.round(rub * 100) / 100,
    diamonds,
    recent: recent.slice(0, 15),
  };
}

function returnUrl() {
  return (
    String(process.env.YOOKASSA_RETURN_URL || "").trim() ||
    "https://might-of-orakul.pages.dev/?paid=1"
  );
}

function authHeader() {
  const token = Buffer.from(`${shopId()}:${secretKey()}`).toString("base64");
  return `Basic ${token}`;
}

function emptyStore() {
  return { orders: {}, byPaymentId: {} };
}

function loadStore() {
  try {
    if (!fs.existsSync(ORDERS_FILE)) return emptyStore();
    const raw = JSON.parse(fs.readFileSync(ORDERS_FILE, "utf8"));
    if (!raw || typeof raw !== "object") return emptyStore();
    return {
      orders: raw.orders && typeof raw.orders === "object" ? raw.orders : {},
      byPaymentId:
        raw.byPaymentId && typeof raw.byPaymentId === "object"
          ? raw.byPaymentId
          : {},
    };
  } catch (e) {
    console.warn("[pay] load orders fail:", e.message);
    return emptyStore();
  }
}

function saveStore(store) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${ORDERS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), "utf8");
    fs.renameSync(tmp, ORDERS_FILE);
  } catch (e) {
    console.error("[pay] save orders fail:", e.message);
  }
}

let fulfillChain = Promise.resolve();

async function ykRequest(method, pathName, body, idempotenceKey) {
  const headers = {
    Authorization: authHeader(),
    "Content-Type": "application/json",
  };
  if (idempotenceKey) {
    headers["Idempotence-Key"] = String(idempotenceKey).slice(0, 64);
  }
  let res;
  try {
    res = await fetch(`${YK_API}${pathName}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25000),
    });
  } catch (e) {
    const timedOut =
      e?.name === "TimeoutError" ||
      e?.name === "AbortError" ||
      /aborted|timeout/i.test(String(e?.message || e));
    throw new Error(
      timedOut
        ? "ЮKassa долго не отвечает — нажми оплату ещё раз"
        : e?.message || "Нет связи с ЮKassa",
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data?.description || data?.message || `YooKassa ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

/**
 * @param {{ withDb: Function, persistLiveDb: Function, flushPendingGrants: Function, rateLimitMiddleware: Function, auth: Function }} deps
 */
export function mountPaymentRoutes(app, deps) {
  const {
    withDb,
    persistLiveDb,
    flushPendingGrants,
    rateLimitMiddleware,
    auth,
  } = deps;

  app.get("/api/payments/packs", (_req, res) => {
    const flags = loadFeatureFlags();
    res.json({
      ok: true,
      configured: isYookassaConfigured() && flags.shopEnabled,
      shopEnabled: flags.shopEnabled,
      packs: flags.shopEnabled
        ? Object.values(DIAMOND_PACKS_SERVER).map((p) => ({
            id: p.id,
            title: p.title,
            diamonds: p.diamonds,
            amountRub: p.amountRub,
            priceLabel: `₽${p.amountRub}`,
          }))
        : [],
    });
  });

  app.post(
    "/api/payments/create",
    auth,
    rateLimitMiddleware({
      name: "pay-create",
      maxN: 12,
      windowMs: 60_000,
      keyFn: (req) => `pay:${req.user?.id || "x"}`,
    }),
    async (req, res) => {
      try {
        if (!loadFeatureFlags().shopEnabled) {
          res.status(503).json({ error: "Магазин временно закрыт" });
          return;
        }
        if (!isYookassaConfigured()) {
          res.status(503).json({
            error:
              "Оплата временно недоступна (ЮKassa не настроена на сервере)",
          });
          return;
        }
        const packId = String(req.body?.packId || "").trim();
        const boxId = String(req.body?.boxId || "").trim();

        /** @type {{ kind: 'pack'|'box', id: string, title: string, diamonds: number, gold: number, amountRub: number, cardId?: string }} */
        let offer = null;
        if (boxId) {
          const box = await withDb((db) => getShopBox(db, boxId));
          if (!box || !box.enabled) {
            res.status(400).json({ error: "Бокс недоступен" });
            return;
          }
          offer = {
            kind: "box",
            id: box.id,
            title: box.title,
            diamonds: box.diamonds,
            gold: box.gold,
            amountRub: box.priceRub,
            cardId: box.cardId,
          };
        } else {
          const pack = DIAMOND_PACKS_SERVER[packId];
          if (!pack) {
            res.status(400).json({ error: "Неизвестный пакет" });
            return;
          }
          offer = {
            kind: "pack",
            id: pack.id,
            title: pack.title,
            diamonds: pack.diamonds,
            gold: 0,
            amountRub: pack.amountRub,
          };
        }

        const orderId = uuid();
        const value = offer.amountRub.toFixed(2);
        const desc =
          offer.kind === "box"
            ? `Might of Orakul: бокс «${offer.title}» (карта навсегда)`
            : `Might of Orakul: ${offer.title} (${offer.diamonds}💎)`;
        const payload = {
          amount: { value, currency: "RUB" },
          capture: true,
          description: desc.slice(0, 128),
          confirmation: {
            type: "redirect",
            return_url: `${returnUrl()}${returnUrl().includes("?") ? "&" : "?"}order=${orderId}`,
          },
          metadata: {
            orderId,
            userId: req.user.id,
            login: req.user.login,
            packId: offer.kind === "pack" ? offer.id : "",
            boxId: offer.kind === "box" ? offer.id : "",
            kind: offer.kind,
            diamonds: String(offer.diamonds),
            gold: String(offer.gold),
          },
        };

        // Чек 54-ФЗ — при YOOKASSA_SEND_RECEIPT=1; контакт из тела или с аккаунта.
        if (process.env.YOOKASSA_SEND_RECEIPT === "1") {
          let email = String(req.body?.email || "")
            .trim()
            .toLowerCase()
            .slice(0, 120);
          const phone = String(req.body?.phone || "")
            .trim()
            .replace(/[^\d+]/g, "")
            .slice(0, 20);
          if (!email && req.user?.email) {
            email = String(req.user.email).trim().toLowerCase().slice(0, 120);
          }
          if (email || phone) {
            payload.receipt = {
              customer: {
                ...(email ? { email } : {}),
                ...(phone ? { phone } : {}),
              },
              items: [
                {
                  description: desc.slice(0, 128),
                  quantity: "1.00",
                  amount: { value, currency: "RUB" },
                  vat_code: 1,
                  payment_mode: "full_payment",
                  payment_subject: "service",
                },
              ],
            };
          }
        }

        const payment = await ykRequest(
          "POST",
          "/payments",
          payload,
          orderId,
        );
        const confirmationUrl = payment?.confirmation?.confirmation_url;
        if (!confirmationUrl || !payment.id) {
          res.status(502).json({ error: "ЮKassa не вернула ссылку оплаты" });
          return;
        }

        const store = loadStore();
        const row = {
          orderId,
          paymentId: payment.id,
          userId: req.user.id,
          login: req.user.login,
          kind: offer.kind,
          packId: offer.kind === "pack" ? offer.id : "",
          boxId: offer.kind === "box" ? offer.id : "",
          diamonds: offer.diamonds,
          gold: offer.gold,
          cardId: offer.cardId || "",
          amountRub: offer.amountRub,
          status: "pending",
          createdAt: new Date().toISOString(),
          paidAt: null,
        };
        store.orders[orderId] = row;
        store.byPaymentId[payment.id] = orderId;
        saveStore(store);

        console.log(
          `[pay] create ${orderId} ${req.user.login} ${offer.kind}:${offer.id} ${offer.amountRub}₽`,
        );
        res.json({
          ok: true,
          orderId,
          paymentId: payment.id,
          confirmationUrl,
          amountRub: offer.amountRub,
          diamonds: offer.diamonds,
          gold: offer.gold,
          kind: offer.kind,
        });
      } catch (e) {
        console.error("[pay] create fail:", e.message, e.body || "");
        res.status(502).json({
          error: e.message || "Не удалось создать платёж",
        });
      }
    },
  );

  app.get(
    "/api/payments/order/:orderId",
    auth,
    rateLimitMiddleware({ name: "pay-status", maxN: 60, windowMs: 60_000 }),
    async (req, res) => {
      try {
        const orderId = String(req.params.orderId || "").trim();
        const store = loadStore();
        const row = store.orders[orderId];
        if (!row || row.userId !== req.user.id) {
          res.status(404).json({ error: "Заказ не найден" });
          return;
        }
        // Если ещё pending — спросим ЮKassa (на случай если webhook задержался)
        if (row.status === "pending" && row.paymentId && isYookassaConfigured()) {
          try {
            const payment = await ykRequest(
              "GET",
              `/payments/${row.paymentId}`,
            );
            if (payment.status === "succeeded") {
              await fulfillOrder(row.orderId, payment, {
                withDb,
                persistLiveDb,
                flushPendingGrants,
              });
              const fresh = loadStore().orders[orderId];
              res.json({ ok: true, order: publicOrder(fresh) });
              return;
            }
            if (payment.status === "canceled") {
              row.status = "canceled";
              store.orders[orderId] = row;
              saveStore(store);
            }
          } catch (e) {
            console.warn("[pay] status poll fail:", e.message);
          }
        }
        res.json({ ok: true, order: publicOrder(loadStore().orders[orderId]) });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Ошибка статуса" });
      }
    },
  );

  app.post(
    "/api/payments/yookassa/webhook",
    rateLimitMiddleware({ name: "pay-hook", maxN: 120, windowMs: 60_000 }),
    async (req, res) => {
      try {
        const event = req.body || {};
        const obj = event.object || {};
        const paymentId = String(obj.id || "").trim();
        if (!paymentId) {
          res.status(400).json({ error: "no payment id" });
          return;
        }
        if (!isYookassaConfigured()) {
          res.status(503).json({ error: "payments off" });
          return;
        }
        let payment;
        try {
          payment = await ykRequest("GET", `/payments/${paymentId}`);
        } catch (e) {
          console.warn("[pay] webhook fetch fail:", e.message);
          res.status(502).json({ error: "payment lookup fail" });
          return;
        }
        if (payment.status === "succeeded") {
          const store = loadStore();
          const orderId =
            store.byPaymentId[paymentId] ||
            payment.metadata?.orderId ||
            null;
          if (orderId) {
            await fulfillOrder(orderId, payment, {
              withDb,
              persistLiveDb,
              flushPendingGrants,
            });
          } else {
            console.warn("[pay] webhook: unknown payment", paymentId);
          }
        }
        res.status(200).json({ ok: true });
      } catch (e) {
        console.error("[pay] webhook error:", e);
        res.status(500).json({ error: "webhook fail" });
      }
    },
  );

  if (isYookassaConfigured()) {
    console.log("[orakul] ЮKassa: оплата алмазов включена");
  } else {
    console.warn(
      "[orakul] ЮKassa выкл — задай YOOKASSA_SHOP_ID и YOOKASSA_SECRET_KEY",
    );
  }
}

function publicOrder(row) {
  if (!row) return null;
  return {
    orderId: row.orderId,
    packId: row.packId,
    diamonds: row.diamonds,
    amountRub: row.amountRub,
    status: row.status,
    paidAt: row.paidAt,
    createdAt: row.createdAt,
  };
}

async function fulfillOrder(orderId, payment, deps) {
  const run = fulfillChain.then(() => fulfillOrderLocked(orderId, payment, deps));
  fulfillChain = run.catch(() => {});
  return run;
}

async function fulfillOrderLocked(orderId, payment, deps) {
  const { withDb, persistLiveDb, flushPendingGrants } = deps;
  const store = loadStore();
  const row = store.orders[orderId];
  if (!row) {
    console.warn("[pay] fulfill: no order", orderId);
    return;
  }
  // Уже выдали — стоп. paid без granted = дожать выдачу после сбоя.
  if (row.status === "paid" && row.granted) {
    return;
  }

  if (String(payment?.status || "") !== "succeeded") {
    console.warn("[pay] fulfill skip: payment not succeeded", orderId);
    return;
  }

  const isBox = row.kind === "box" || Boolean(row.boxId);
  let expected = row.amountRub;
  let diamonds = Math.floor(Number(row.diamonds) || 0);
  let gold = Math.floor(Number(row.gold) || 0);
  let boxSnap = null;

  if (isBox) {
    await withDb((db) => {
      boxSnap = getShopBox(db, row.boxId);
    });
    if (boxSnap) {
      expected = boxSnap.priceRub;
      diamonds = boxSnap.diamonds;
      gold = boxSnap.gold;
    }
  } else {
    const pack = DIAMOND_PACKS_SERVER[row.packId];
    if (pack) {
      expected = pack.amountRub;
      diamonds = pack.diamonds;
      gold = 0;
    }
  }

  const paid = Number(payment?.amount?.value);
  if (expected != null && (!Number.isFinite(paid) || Math.abs(paid - expected) > 0.01)) {
    console.error(
      `[pay] amount mismatch order=${orderId} expected=${expected} got=${paid}`,
    );
    return;
  }
  if (payment?.metadata?.userId && payment.metadata.userId !== row.userId) {
    console.error(`[pay] user mismatch order=${orderId}`);
    return;
  }

  // Сначала фиксируем оплату, потом выдаём — иначе повтор webhook даёт двойной грант.
  if (row.status !== "paid") {
    row.status = "paid";
    row.paidAt = new Date().toISOString();
    row.paymentId = payment.id || row.paymentId;
    row.granted = false;
    store.orders[orderId] = row;
    if (row.paymentId) store.byPaymentId[row.paymentId] = orderId;
    saveStore(store);
  }

  if (row.granted) return;

  await withDb((db) => {
    const user = db.users.find((u) => u.id === row.userId);
    if (!user) {
      console.error("[pay] user missing", row.userId);
      return;
    }
    if (isBox) {
      const box = boxSnap || getShopBox(db, row.boxId);
      if (!box) {
        console.error("[pay] box missing", row.boxId);
        return;
      }
      if (!user.owned || typeof user.owned !== "object") {
        user.owned = {
          unlocked: [],
          purchased: [],
          collection: {},
          decks: {},
          activeDeckId: "main",
          gold: 0,
          diamonds: 0,
          level: 1,
          xp: 0,
        };
      }
      const out = grantShopBoxPurchase(user.owned, box);
      user.owned = out.owned;
      console.log(
        `[pay] BOX ${orderId} ${row.login} +${box.gold}🪙 +${box.diamonds}💎 card=${out.granted ? "granted" : out.reason} ${box.cardId}`,
      );
    } else {
      const pending = user.pendingGrants || {
        gold: 0,
        diamonds: 0,
        cards: [],
      };
      pending.diamonds = (Number(pending.diamonds) || 0) + diamonds;
      pending.gold = Number(pending.gold) || 0;
      if (!Array.isArray(pending.cards)) pending.cards = [];
      user.pendingGrants = pending;
      flushPendingGrants(user);
      console.log(
        `[pay] PAID ${orderId} ${row.login} +${diamonds}💎 (${row.packId})`,
      );
    }
    persistLiveDb();
  });

  const fresh = loadStore();
  const locked = fresh.orders[orderId];
  if (locked) {
    locked.granted = true;
    locked.status = "paid";
    locked.paidAt = locked.paidAt || new Date().toISOString();
    locked.paymentId = payment.id || locked.paymentId;
    fresh.orders[orderId] = locked;
    if (locked.paymentId) fresh.byPaymentId[locked.paymentId] = orderId;
    saveStore(fresh);
  }
}
