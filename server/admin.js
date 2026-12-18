import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getChatOnlineCount,
  listChatMutes,
  muteChatUser,
  readTailJsonl,
  unmuteChatUser,
} from "./lobbyChat.ts";
import { getPresenceStats } from "./presence.ts";
import { getPvpLiveStats } from "./pvpRooms.ts";
import { LIMITS, sanitizeDisplayName } from "./security.js";
import {
  pushOwnedSnapshot,
  restoreOwnedFromSnapshot,
  snapshotMeta,
} from "./ownedSnapshots.js";
import { pushMail } from "./mailbox.js";
import {
  deleteShopBox,
  listShopBoxes,
  upsertShopBox,
} from "./shopBoxes.js";
import { appendAdminAudit, readAdminAudit } from "./adminAudit.js";
import { loadFeatureFlags, saveFeatureFlags } from "./featureFlags.js";
import {
  listPaidOrdersForLogin,
  summarizePaymentEconomy,
} from "./paymentsYookassa.js";
import { mailNeedsAttention, normalizeMailbox } from "./mailbox.js";

function safeEqualStr(a, b) {
  // Сравниваем хеши — длина секрета не светится по early-return.
  const ha = crypto.createHash("sha256").update(String(a || ""), "utf8").digest();
  const hb = crypto.createHash("sha256").update(String(b || ""), "utf8").digest();
  return crypto.timingSafeEqual(ha, hb);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORACUL_DATA_DIR
  ? path.resolve(process.env.ORACUL_DATA_DIR)
  : path.join(__dirname, "data");
const FEEDBACK_FILE = path.join(DATA_DIR, "feedback.jsonl");
const REPORT_FILE = path.join(DATA_DIR, "chat-reports.jsonl");
const GRANTS_FILE = path.join(DATA_DIR, "admin-grants.jsonl");

const ADMIN_KEY_FILE = path.join(DATA_DIR, "admin.key");

/**
 * Ключ админки:
 * 1) env ORACUL_ADMIN_KEY
 * 2) иначе файл server/data/admin.key (создаётся сам, ключ только в логе сервера)
 * В UI ключ не светим — случайный игрок форму откроет, но не угадает.
 */
export function resolveAdminKey() {
  if (process.env.ORACUL_ADMIN_KEY) {
    return String(process.env.ORACUL_ADMIN_KEY).trim();
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(ADMIN_KEY_FILE)) {
      const existing = fs.readFileSync(ADMIN_KEY_FILE, "utf8").trim();
      if (existing.length >= 4) return existing;
    }
    const generated = `ora_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 12)}`;
    fs.writeFileSync(ADMIN_KEY_FILE, `${generated}\n`, "utf8");
    console.log(
      `[orakul] Админ-ключ создан → server/data/admin.key\n[orakul] Ключ: ${generated}`,
    );
    return generated;
  } catch (e) {
    console.error("[orakul] admin key fail:", e.message);
    return "";
  }
}

/** Один раз при старте — напомнить, где ключ (не в браузере). */
export function logAdminKeyHint() {
  const key = resolveAdminKey();
  if (!key) {
    console.warn("[orakul] админка выключена — нет ключа");
    return;
  }
  if (process.env.ORACUL_ADMIN_KEY) {
    console.log("[orakul] админка: ключ из ORACUL_ADMIN_KEY");
  } else {
    console.log(
      `[orakul] админка: ключ в server/data/admin.key (смотри лог выше / файл)`,
    );
  }
}

export function adminAuth(req, res, next) {
  const key = resolveAdminKey();
  if (!key) {
    res.status(403).json({ error: "Админка выключена (задай ORACUL_ADMIN_KEY)" });
    return;
  }
  // Только заголовок / body — не query (иначе ключ светится в логах прокси).
  const got = req.headers["x-admin-key"] || req.body?.adminKey || "";
  if (!safeEqualStr(got, key)) {
    res.status(401).json({ error: "Неверный ключ админки" });
    return;
  }
  next();
}

function findUser(db, loginOrId) {
  const q = String(loginOrId || "")
    .trim()
    .toLowerCase();
  if (!q) return null;
  return (
    db.users.find((u) => u.id === loginOrId) ||
    db.users.find((u) => u.login === q) ||
    db.users.find(
      (u) =>
        (u.displayName || "").toLowerCase() ===
        String(loginOrId).trim().toLowerCase(),
    ) ||
    null
  );
}

/**
 * @param {import('express').Express} app
 * @param {{ withDb: Function, persistLiveDb: Function, publicUser: Function, getLiveDb: Function }} deps
 */
/** Код компенсации — только из env (не хранить в git). */
const OWNER_CODE = String(process.env.ORACUL_OWNER_CODE || "")
  .trim()
  .toLowerCase()
  .replace(/\s+/g, "");

export function mountAdminRoutes(app, deps) {
  const { withDb, persistLiveDb, publicUser, getLiveDb, rateLimitMiddleware } =
    deps;

  /** Компенсация по секретному коду. Без ORACUL_OWNER_CODE — выкл. */
  app.post(
    "/api/owner/boost",
    rateLimitMiddleware({ name: "owner-boost", maxN: 8, windowMs: 60 * 60_000 }),
    rateLimitMiddleware({
      name: "owner-boost-burst",
      maxN: 3,
      windowMs: 60_000,
    }),
    async (req, res) => {
      try {
        if (!OWNER_CODE) {
          res.status(503).json({
            error: "Код владельца не настроен на сервере (ORACUL_OWNER_CODE)",
          });
          return;
        }
        const code = String(req.body?.code || "")
          .trim()
          .toLowerCase()
          .replace(/\s+/g, "");
        if (!safeEqualStr(code, OWNER_CODE)) {
          res.status(401).json({ error: "Неверный код" });
          return;
        }
        const login = String(req.body?.login || "").trim();
        const goldAdd = Math.floor(Number(req.body?.gold) || 0);
        const diaAdd = Math.floor(Number(req.body?.diamonds) || 0);
        const cardId = String(req.body?.cardId || "")
          .trim()
          .slice(0, 64);
        const note = String(req.body?.note || "компенсация")
          .slice(0, 120)
          .trim();
        if (!login) {
          res.status(400).json({ error: "Укажи логин игрока" });
          return;
        }
        if (goldAdd <= 0 && diaAdd <= 0 && !cardId) {
          res.status(400).json({ error: "Укажи золото, алмазы или карту" });
          return;
        }
        if (goldAdd > 100_000 || diaAdd > 5_000) {
          res.status(400).json({ error: "Слишком много за раз" });
          return;
        }
        const result = await withDb((db) => {
          const user = findUser(db, login);
          if (!user) return { missing: true };
          const pending = user.pendingGrants || {
            gold: 0,
            diamonds: 0,
            cards: [],
          };
          pending.gold = (Number(pending.gold) || 0) + Math.max(0, goldAdd);
          pending.diamonds =
            (Number(pending.diamonds) || 0) + Math.max(0, diaAdd);
          if (cardId) {
            const cards = Array.isArray(pending.cards) ? pending.cards : [];
            cards.push(cardId);
            pending.cards = cards.slice(0, 50);
          }
          user.pendingGrants = pending;
          persistLiveDb();
          const row = {
            at: new Date().toISOString(),
            login: user.login,
            userId: user.id,
            goldAdd: Math.max(0, goldAdd),
            diamondsAdd: Math.max(0, diaAdd),
            cardId: cardId || null,
            note: note || null,
          };
          try {
            fs.appendFileSync(GRANTS_FILE, `${JSON.stringify(row)}\n`, "utf8");
          } catch {
            /* ignore */
          }
          return { grant: row };
        });
        if (result.missing) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        const parts = [];
        if (result.grant.goldAdd) parts.push(`+${result.grant.goldAdd}🪙`);
        if (result.grant.diamondsAdd)
          parts.push(`+${result.grant.diamondsAdd}💎`);
        if (result.grant.cardId) parts.push(`карта ${result.grant.cardId}`);
        appendAdminAudit({
          action: "owner_boost",
          login: result.grant.login,
          detail: parts.join(" · "),
          meta: {
            gold: result.grant.goldAdd,
            diamonds: result.grant.diamondsAdd,
            cardId: result.grant.cardId,
          },
        });
        res.json({
          ok: true,
          message: `${result.grant.login}: ${parts.join(" · ")} (увидит после входа/сейва)`,
          grant: result.grant,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось выдать" });
      }
    },
  );

  app.post(
    "/api/admin/ping",
    rateLimitMiddleware({ name: "admin-ping", maxN: 30, windowMs: 60_000 }),
    adminAuth,
    (_req, res) => {
      res.json({
        ok: true,
        message: "Админ-ключ принят",
        users: getLiveDb().users.length,
      });
    },
  );

  app.get("/api/admin/inbox", adminAuth, (_req, res) => {
    res.json({
      feedback: readTailJsonl(FEEDBACK_FILE, 50),
      reports: readTailJsonl(REPORT_FILE, 50),
      mutes: listChatMutes(),
    });
  });

  app.get("/api/admin/stats", adminAuth, (_req, res) => {
    const db = getLiveDb();
    const now = Date.now();
    const users = db.users;
    const activeSince = (ms) =>
      users.filter((u) => {
        const t = Date.parse(u.lastLoginAt || u.createdAt || "");
        return Number.isFinite(t) && now - t <= ms;
      }).length;
    const registeredToday = users.filter((u) => {
      const t = Date.parse(u.createdAt || "");
      return Number.isFinite(t) && now - t <= 24 * 60 * 60_000;
    }).length;
    const bannedPvp = users.filter(
      (u) => Number(u.pvpFlee?.bannedUntil) > now,
    ).length;
    const pendingCampaign = users.filter((u) => u.pendingResetCampaign).length;
    const pvp = getPvpLiveStats();
    const presence = getPresenceStats(now);
    const chatOnline = getChatOnlineCount();
    /** В клиенте сейчас + кто в PvP/чате без пульса (перестраховка). */
    const onlineNow = Math.max(presence.online, chatOnline, pvp.players);
    res.json({
      ok: true,
      registered: users.length,
      registeredToday,
      dormant: users.filter((u) => u.dormant).length,
      onlineNow,
      onlineWho: presence.who,
      screens: {
        menu: presence.inMenu,
        battle: presence.inBattle,
        battlePvp: presence.inPvpClient,
        cabinet: presence.inCabinet,
        multi: presence.inMulti,
        other: presence.inOther,
      },
      active15m: activeSince(15 * 60_000),
      active1h: activeSince(60 * 60_000),
      active24h: activeSince(24 * 60 * 60_000),
      chatOnline,
      pvpRooms: pvp.rooms,
      pvpPlayers: pvp.players,
      pvpInBattle: pvp.inBattle,
      pvpInLobby: pvp.inLobby,
      pvpInQueue: pvp.inQueue,
      bannedPvp,
      pendingCampaignResets: pendingCampaign,
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  /** Снять бан за побеги из PvP (сервер + флаг клиенту). */
  app.post(
    "/api/admin/clear-pvp-ban",
    adminAuth,
    rateLimitMiddleware({ name: "admin-unban", maxN: 40, windowMs: 60_000 }),
    async (req, res) => {
      try {
        const login = String(req.body?.login || "").trim();
        if (!login) {
          res.status(400).json({ error: "Укажи логин" });
          return;
        }
        const result = await withDb((db) => {
          const user = findUser(db, login);
          if (!user) return { missing: true };
          user.pvpFlee = {
            day: new Date().toISOString().slice(0, 10),
            fleeCount: 0,
            bannedUntil: 0,
          };
          user.pendingClearPvpBan = true;
          persistLiveDb();
          return { login: user.login };
        });
        if (result.missing) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        appendAdminAudit({
          action: "clear_pvp_ban",
          login: result.login,
          detail: "снят бан PvP",
        });
        res.json({
          ok: true,
          message: `Бан PvP снят: ${result.login} (сработает при следующем входе/сейве)`,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось снять бан" });
      }
    },
  );

  /** Сброс тропы игрока (клиент применит при /api/me). */
  app.post(
    "/api/admin/reset-campaign",
    adminAuth,
    rateLimitMiddleware({ name: "admin-reset-camp", maxN: 40, windowMs: 60_000 }),
    async (req, res) => {
      try {
        const login = String(req.body?.login || "").trim();
        if (!login) {
          res.status(400).json({ error: "Укажи логин" });
          return;
        }
        const result = await withDb((db) => {
          const user = findUser(db, login);
          if (!user) return { missing: true };
          user.pendingResetCampaign = true;
          persistLiveDb();
          return { login: user.login };
        });
        if (result.missing) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        appendAdminAudit({
          action: "reset_campaign",
          login: result.login,
          detail: "сброс тропы/кампании",
        });
        res.json({
          ok: true,
          message: `Кампания сбросится у ${result.login} при следующем входе/обновлении`,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось сбросить кампанию" });
      }
    },
  );

  /** Полный сброс прогресса: ур.1, пустой кейс, старт заново. */
  app.post(
    "/api/admin/wipe-owned",
    adminAuth,
    rateLimitMiddleware({ name: "admin-wipe-owned", maxN: 20, windowMs: 60_000 }),
    async (req, res) => {
      try {
        const login = String(req.body?.login || "").trim();
        if (!login) {
          res.status(400).json({ error: "Укажи логин" });
          return;
        }
        const blankOwned = {
          unlocked: [],
          collection: {},
          decks: { starter: [] },
          activeDeckId: "starter",
          gold: 500,
          diamonds: 25,
          level: 1,
          xp: 0,
          purchased: [],
          unlockedHeroes: [],
          cardUpgrades: {},
          cardShards: {},
        };
        const result = await withDb((db) => {
          const user = findUser(db, login);
          if (!user) return { missing: true };
          // Всегда снимок ДО wipe — иначе прогресс не вернуть.
          const saved = pushOwnedSnapshot(user, "before-wipe");
          user.owned = blankOwned;
          user.heroId = null;
          // Ник тоже сбрасываем — иначе «старый герой» визуально остаётся в шапке.
          user.displayName = null;
          user.pendingGrants = { gold: 0, diamonds: 0, cards: [] };
          user.pendingWipeOwned = true;
          user.pendingResetCampaign = true;
          user.ownedWipeId = Math.max(0, Math.floor(Number(user.ownedWipeId) || 0)) + 1;
          persistLiveDb();
          return {
            login: user.login,
            displayName: user.displayName ?? null,
            snapshotSaved: saved,
            snapshots: snapshotMeta(user).length,
            ownedWipeId: user.ownedWipeId,
          };
        });
        if (result.missing) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        appendAdminAudit({
          action: "wipe_owned",
          login: result.login,
          detail: `полный сброс · snapshots=${result.snapshots}`,
        });
        res.json({
          ok: true,
          message: `Сброс прогресса: ${result.login}${
            result.displayName ? ` (${result.displayName})` : ""
          } — применится при входе/обновлении. Снимок для отката: ${
            result.snapshotSaved ? "сохранён" : "нечего было сохранять"
          } (${result.snapshots} шт.)`,
          snapshotSaved: result.snapshotSaved,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось сбросить прогресс" });
      }
    },
  );

  /**
   * Вернуть в школы: логин/пароль/ник остаются.
   * Мир обнуляется (уровень, оракул, апгрейды, осколки, кейс, тропы) —
   * как будто только вошёл и попал на путь школ.
   */
  app.post(
    "/api/admin/back-to-trails",
    adminAuth,
    rateLimitMiddleware({
      name: "admin-back-to-trails",
      maxN: 30,
      windowMs: 60_000,
    }),
    async (req, res) => {
      try {
        const login = String(req.body?.login || "").trim();
        if (!login) {
          res.status(400).json({ error: "Укажи логин" });
          return;
        }
        const result = await withDb((db) => {
          const user = findUser(db, login);
          if (!user) return { missing: true };
          pushOwnedSnapshot(user, "before-back-to-trails");
          // Чистый искатель: без школы/мира. Логин, пароль, displayName — не трогаем.
          user.owned = {
            unlocked: [],
            collection: {},
            decks: { starter: [] },
            activeDeckId: "starter",
            gold: 500,
            diamonds: 25,
            level: 1,
            xp: 0,
            purchased: [],
            unlockedHeroes: [],
            cardUpgrades: {},
            cardShards: {},
            oracleSkillsOwned: [],
            oracleSkillLoadout: [],
            schoolTrailCleared: {},
            schoolTrailWins: 0,
            schoolTrailDrafts: {},
            schoolTrailGrandRewardClaimed: false,
          };
          user.heroId = null;
          user.pendingGrants = { gold: 0, diamonds: 0, cards: [] };
          user.pendingWipeOwned = false;
          user.pendingBackToTrails = true;
          user.pendingResetCampaign = true;
          user.ownedWipeId =
            Math.max(0, Math.floor(Number(user.ownedWipeId) || 0)) + 1;
          persistLiveDb();
          return {
            login: user.login,
            displayName: user.displayName ?? null,
            homeFaction: null,
            level: 1,
            ownedWipeId: user.ownedWipeId,
          };
        });
        if (result.missing) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        appendAdminAudit({
          action: "back_to_trails",
          login: result.login,
          detail: "возврат в школы с нуля",
        });
        res.json({
          ok: true,
          message: `«${result.login}» снова искатель с нуля (ник/логин сохранены). Мир обнулён — обновить страницу.`,
          ...result,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось вернуть в тропы" });
      }
    },
  );

  /** Откат прогресса из серверного снимка (после wipe / сбоя). */
  app.post(
    "/api/admin/restore-owned",
    adminAuth,
    rateLimitMiddleware({
      name: "admin-restore-owned",
      maxN: 20,
      windowMs: 60_000,
    }),
    async (req, res) => {
      try {
        const login = String(req.body?.login || "").trim();
        const index = Math.floor(Number(req.body?.index) || 0);
        if (!login) {
          res.status(400).json({ error: "Укажи логин" });
          return;
        }
        const result = await withDb((db) => {
          const user = findUser(db, login);
          if (!user) return { missing: true };
          const restored = restoreOwnedFromSnapshot(user, index);
          if (!restored.ok) return restored;
          // Клиент подтянет прогресс при входе (не wipe).
          user.pendingWipeOwned = false;
          persistLiveDb();
          return {
            login: user.login,
            displayName: user.displayName ?? null,
            ...restored,
            snapshots: snapshotMeta(user),
          };
        });
        if (result.missing) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        if (!result.ok) {
          res.status(400).json({ error: result.error || "Нет снимка" });
          return;
        }
        appendAdminAudit({
          action: "restore_owned",
          login: result.login,
          detail: `снимок ${result.at} · ур.${result.level}`,
          meta: { index, reason: result.reason },
        });
        res.json({
          ok: true,
          message: `Откат ${result.login}: ур.${result.level} из снимка ${result.at} (${result.reason}). Игрок — обновить страницу / войти.`,
          snapshots: result.snapshots,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось откатить прогресс" });
      }
    },
  );

  app.get("/api/admin/owned-snapshots", adminAuth, (req, res) => {
    const login = String(req.query?.login || "").trim();
    if (!login) {
      res.status(400).json({ error: "Укажи login" });
      return;
    }
    const user = findUser(getLiveDb(), login);
    if (!user) {
      res.status(404).json({ error: "Игрок не найден" });
      return;
    }
    res.json({ login: user.login, snapshots: snapshotMeta(user) });
  });

  app.get("/api/admin/users", adminAuth, (req, res) => {
    const q = String(req.query?.q || "")
      .trim()
      .toLowerCase();
    const db = getLiveDb();
    let list = db.users;
    if (q) {
      list = list.filter(
        (u) =>
          u.login.includes(q) ||
          (u.displayName || "").toLowerCase().includes(q) ||
          u.id.includes(q),
      );
    }
    const now = Date.now();
    const out = list.slice(0, 40).map((u) => {
      const pg = Number(u.pendingGrants?.gold) || 0;
      const pd = Number(u.pendingGrants?.diamonds) || 0;
      const banUntil = Number(u.pvpFlee?.bannedUntil) || 0;
      return {
        id: u.id,
        login: u.login,
        displayName: u.displayName ?? null,
        lastLoginAt: u.lastLoginAt ?? null,
        dormant: Boolean(u.dormant),
        gold: (Number(u.owned?.gold) || 0) + pg,
        diamonds: (Number(u.owned?.diamonds) || 0) + pd,
        pendingGold: pg,
        pendingDiamonds: pd,
        level: u.owned?.level ?? 1,
        chatMutedUntil:
          listChatMutes().find((m) => m.userId === u.id)?.until ?? null,
        pvpBanned: banUntil > now,
        pvpBannedUntil: banUntil > now ? banUntil : null,
        pendingResetCampaign: Boolean(u.pendingResetCampaign),
        pendingWipeOwned: Boolean(u.pendingWipeOwned),
        pendingBackToTrails: Boolean(u.pendingBackToTrails),
        snapshots: snapshotMeta(u).length,
        lastSnapshotAt: snapshotMeta(u)[0]?.at ?? null,
      };
    });
    res.json({ users: out });
  });

  app.post(
    "/api/admin/mute",
    adminAuth,
    rateLimitMiddleware({ name: "admin-mute", maxN: 40, windowMs: 60_000 }),
    async (req, res) => {
      try {
        const login = String(req.body?.login || "").trim();
        const minutes = Math.max(
          1,
          Math.min(60 * 24 * 30, Math.floor(Number(req.body?.minutes) || 60)),
        );
        const reason = sanitizeDisplayName(req.body?.reason || "mute").slice(
          0,
          80,
        );
        const user = await withDb((db) => findUser(db, login));
        if (!user) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        const until = muteChatUser(user.id, minutes * 60_000, {
          login: user.login,
          reason,
        });
        appendAdminAudit({
          action: "mute",
          login: user.login,
          detail: `${minutes} мин · ${reason || "mute"}`,
          meta: { minutes, until },
        });
        res.json({
          ok: true,
          login: user.login,
          until,
          message: `${user.login} в муте ${minutes} мин`,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось выдать мут" });
      }
    },
  );

  app.post("/api/admin/unmute", adminAuth, async (req, res) => {
    try {
      const login = String(req.body?.login || "").trim();
      const user = await withDb((db) => findUser(db, login));
      if (!user) {
        res.status(404).json({ error: "Игрок не найден" });
        return;
      }
      unmuteChatUser(user.id);
      appendAdminAudit({
        action: "unmute",
        login: user.login,
        detail: "мут снят",
      });
      res.json({ ok: true, message: `Мут снят: ${user.login}` });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Не удалось снять мут" });
    }
  });

  /** Письмо в игровую почту (с опциональными золотом/алмазами). */
  app.post(
    "/api/admin/mail",
    adminAuth,
    rateLimitMiddleware({ name: "admin-mail", maxN: 40, windowMs: 60_000 }),
    async (req, res) => {
      try {
        const login = String(req.body?.login || "").trim();
        const toAll = Boolean(req.body?.all);
        let subject = String(req.body?.subject || "").trim();
        const body = String(req.body?.body || "").trim();
        const goldAdd = Math.floor(Number(req.body?.gold) || 0);
        const diaAdd = Math.floor(Number(req.body?.diamonds) || 0);
        const kind = String(req.body?.kind || "custom")
          .trim()
          .toLowerCase();
        const KIND_PREFIX = {
          maintenance: "[Техработы]",
          promo: "[Акция]",
          update: "[Обновление]",
          custom: "",
        };
        const prefix = KIND_PREFIX[kind] ?? "";
        if (prefix && subject && !subject.startsWith(prefix)) {
          subject = `${prefix} ${subject}`.trim();
        } else if (prefix && !subject) {
          subject = prefix;
        }
        if (!toAll && !login) {
          res.status(400).json({ error: "Укажи логин или all=true" });
          return;
        }
        if (!subject && !body && goldAdd <= 0 && diaAdd <= 0) {
          res.status(400).json({ error: "Пустое письмо" });
          return;
        }
        if (goldAdd > 500_000 || diaAdd > 50_000) {
          res.status(400).json({ error: "Слишком жирный вложение" });
          return;
        }
        const result = await withDb((db) => {
          const targets = toAll
            ? db.users
            : (() => {
                const u = findUser(db, login);
                return u ? [u] : [];
              })();
          if (!targets.length) return { missing: true, sent: 0 };
          let sent = 0;
          for (const user of targets) {
            const item = pushMail(user, {
              subject,
              body,
              gold: goldAdd,
              diamonds: diaAdd,
              from: "Оракул",
            });
            if (item) sent += 1;
          }
          persistLiveDb();
          return { sent, total: targets.length };
        });
        if (result.missing) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        console.log(
          `[admin-mail] kind=${kind} all=${toAll} sent=${result.sent} subject=${subject.slice(0, 60)}`,
        );
        appendAdminAudit({
          action: "mail",
          login: toAll ? null : login,
          detail: toAll
            ? `всем · ${result.sent} · ${subject.slice(0, 80)}`
            : `${subject.slice(0, 80)}`,
          meta: {
            all: toAll,
            sent: result.sent,
            kind,
            gold: goldAdd,
            diamonds: diaAdd,
          },
        });
        res.json({
          ok: true,
          message: toAll
            ? `Письмо ушло ${result.sent} игрокам`
            : `Письмо отправлено (${result.sent})`,
          sent: result.sent,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось отправить письмо" });
      }
    },
  );

  /** Поощрение: золото и/или алмазы на аккаунт. */
  app.post(
    "/api/admin/grant",
    adminAuth,
    rateLimitMiddleware({ name: "admin-grant", maxN: 40, windowMs: 60_000 }),
    async (req, res) => {
      try {
        const login = String(req.body?.login || "").trim();
        const goldAdd = Math.floor(Number(req.body?.gold) || 0);
        const diaAdd = Math.floor(Number(req.body?.diamonds) || 0);
        const note = String(req.body?.note || "")
          .slice(0, 120)
          .trim();
        if (!login || (goldAdd <= 0 && diaAdd <= 0)) {
          res.status(400).json({
            error: "Укажи логин и сумму gold и/или diamonds (>0)",
          });
          return;
        }
        if (goldAdd > 500_000 || diaAdd > 50_000) {
          res.status(400).json({ error: "Слишком жирный грант за раз" });
          return;
        }
        const result = await withDb((db) => {
          const user = findUser(db, login);
          if (!user) return { missing: true };
          // Только pending: применится на /api/me или PUT сейва — локальный сейв не сотрёт.
          const pending = user.pendingGrants || { gold: 0, diamonds: 0 };
          pending.gold = (Number(pending.gold) || 0) + Math.max(0, goldAdd);
          pending.diamonds =
            (Number(pending.diamonds) || 0) + Math.max(0, diaAdd);
          user.pendingGrants = pending;
          persistLiveDb();
          const curG = Number(user.owned?.gold) || 0;
          const curD = Number(user.owned?.diamonds) || 0;
          const row = {
            at: new Date().toISOString(),
            login: user.login,
            userId: user.id,
            goldAdd: Math.max(0, goldAdd),
            diamondsAdd: Math.max(0, diaAdd),
            goldAfter: Math.min(LIMITS.MAX_GOLD, curG + pending.gold),
            diamondsAfter: Math.min(LIMITS.MAX_DIAMONDS, curD + pending.diamonds),
            pendingGold: pending.gold,
            pendingDiamonds: pending.diamonds,
            note: note || null,
          };
          try {
            fs.appendFileSync(GRANTS_FILE, `${JSON.stringify(row)}\n`, "utf8");
          } catch {
            /* ignore */
          }
          return { user: publicUser(user), grant: row };
        });
        if (result.missing) {
          res.status(404).json({ error: "Игрок не найден" });
          return;
        }
        appendAdminAudit({
          action: "grant",
          login: result.grant.login,
          detail: `+${result.grant.goldAdd}🪙 +${result.grant.diamondsAdd}💎`,
          meta: {
            gold: result.grant.goldAdd,
            diamonds: result.grant.diamondsAdd,
            note: result.grant.note,
          },
        });
        res.json({
          ok: true,
          message: `Начислено ${result.grant.login}: +${result.grant.goldAdd}🪙 +${result.grant.diamondsAdd}💎`,
          user: result.user,
          grant: result.grant,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось начислить" });
      }
    },
  );

  /** Спец-боксы магазина (юнит навсегда + золото/алмазы). */
  app.get("/api/admin/shop-boxes", adminAuth, async (_req, res) => {
    try {
      const boxes = await withDb((db) => listShopBoxes(db));
      res.json({ ok: true, boxes });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Не удалось загрузить боксы" });
    }
  });

  app.put("/api/admin/shop-boxes", adminAuth, async (req, res) => {
    try {
      const result = await withDb((db) => {
        const out = upsertShopBox(db, req.body || {});
        if (!out.error) persistLiveDb();
        return out;
      });
      if (result.error) {
        res.status(result.status || 400).json({ error: result.error });
        return;
      }
      appendAdminAudit({
        action: "shop_box_upsert",
        detail: result.box?.title || result.box?.id || "box",
        meta: { id: result.box?.id, enabled: result.box?.enabled },
      });
      res.json({ ok: true, box: result.box, boxes: await withDb((db) => listShopBoxes(db)) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Не удалось сохранить бокс" });
    }
  });

  app.delete("/api/admin/shop-boxes/:id", adminAuth, async (req, res) => {
    try {
      const id = String(req.params.id || "").trim();
      const result = await withDb((db) => {
        const out = deleteShopBox(db, id);
        if (!out.error) persistLiveDb();
        return out;
      });
      if (result.error) {
        res.status(result.status || 400).json({ error: result.error });
        return;
      }
      appendAdminAudit({
        action: "shop_box_delete",
        detail: id,
        meta: { id },
      });
      res.json({ ok: true, boxes: await withDb((db) => listShopBoxes(db)) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Не удалось удалить бокс" });
    }
  });

  /** Скачать users.json (сейвы всех игроков) — потом залить на платный хост. */
  app.get("/api/admin/backup", adminAuth, (_req, res) => {
    const file = path.join(DATA_DIR, "users.json");
    if (!fs.existsSync(file)) {
      res.status(404).json({ error: "users.json ещё нет" });
      return;
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="orakul-users-${stamp}.json"`,
    );
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.send(fs.readFileSync(file, "utf8"));
  });

  /** Залить users.json на этот сервер (миграция с домашнего ПК → Render). */
  app.post(
    "/api/admin/restore",
    rateLimitMiddleware({ name: "admin-restore", maxN: 3, windowMs: 60_000 }),
    adminAuth,
    async (req, res) => {
      try {
        const body = req.body;
        if (!body || typeof body !== "object" || !Array.isArray(body.users)) {
          res.status(400).json({
            error: "Нужен JSON вида { \"users\": [ ... ] } как в users.json",
          });
          return;
        }
        if (body.users.length > 50_000) {
          res.status(400).json({ error: "Слишком много пользователей" });
          return;
        }
        const result = await withDb((db) => {
          db.users = body.users;
          persistLiveDb();
          return { n: db.users.length };
        });
        appendAdminAudit({
          action: "restore_db",
          detail: `users=${result.n}`,
          meta: { users: result.n },
        });
        res.json({
          ok: true,
          message: `Восстановлено игроков: ${result.n}`,
          users: result.n,
        });
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось восстановить" });
      }
    },
  );

  /** Журнал админ-действий. */
  app.get("/api/admin/audit", adminAuth, (req, res) => {
    const limit = Math.floor(Number(req.query?.limit) || 80);
    res.json({ ok: true, entries: readAdminAudit(limit) });
  });

  /** Карточка игрока: прогресс, флаги, почта, оплаты. */
  app.get("/api/admin/player", adminAuth, (req, res) => {
    const login = String(req.query?.login || "").trim();
    if (!login) {
      res.status(400).json({ error: "Укажи login" });
      return;
    }
    const user = findUser(getLiveDb(), login);
    if (!user) {
      res.status(404).json({ error: "Игрок не найден" });
      return;
    }
    const now = Date.now();
    const owned = user.owned && typeof user.owned === "object" ? user.owned : {};
    const pending = user.pendingGrants || {};
    const mailbox = normalizeMailbox(user.mailbox);
    const mute = listChatMutes().find((m) => m.userId === user.id) || null;
    const banUntil = Number(user.pvpFlee?.bannedUntil) || 0;
    const payments = listPaidOrdersForLogin(user.login, { days: 90 });
    const trails =
      owned.schoolTrailCleared && typeof owned.schoolTrailCleared === "object"
        ? owned.schoolTrailCleared
        : {};
    res.json({
      ok: true,
      player: {
        id: user.id,
        login: user.login,
        displayName: user.displayName ?? null,
        createdAt: user.createdAt ?? null,
        lastLoginAt: user.lastLoginAt ?? null,
        dormant: Boolean(user.dormant),
        heroId: user.heroId ?? null,
        homeFaction: owned.homeFaction ?? user.homeFaction ?? null,
        level: Number(owned.level) || 1,
        xp: Number(owned.xp) || 0,
        gold: Number(owned.gold) || 0,
        diamonds: Number(owned.diamonds) || 0,
        pendingGold: Number(pending.gold) || 0,
        pendingDiamonds: Number(pending.diamonds) || 0,
        pendingCards: Array.isArray(pending.cards) ? pending.cards.length : 0,
        unlockedCount: Array.isArray(owned.unlocked) ? owned.unlocked.length : 0,
        collectionCount:
          owned.collection && typeof owned.collection === "object"
            ? Object.keys(owned.collection).length
            : 0,
        schoolTrailWins: Number(owned.schoolTrailWins) || 0,
        trailsCleared: Object.keys(trails).filter((k) => trails[k]),
        chatMutedUntil: mute?.until ?? null,
        chatMuteReason: mute?.reason ?? null,
        pvpBanned: banUntil > now,
        pvpBannedUntil: banUntil > now ? banUntil : null,
        pvpFleeCount: Number(user.pvpFlee?.fleeCount) || 0,
        pendingResetCampaign: Boolean(user.pendingResetCampaign),
        pendingWipeOwned: Boolean(user.pendingWipeOwned),
        pendingBackToTrails: Boolean(user.pendingBackToTrails),
        pendingClearPvpBan: Boolean(user.pendingClearPvpBan),
        ownedWipeId: Number(user.ownedWipeId) || 0,
        mailTotal: mailbox.length,
        mailAttention: mailbox.filter((m) => mailNeedsAttention(m)).length,
        snapshots: snapshotMeta(user),
        paidCount90d: payments.count,
        paidRub90d: payments.rub,
        paidDiamonds90d: payments.diamonds,
        recentPayments: payments.recent,
      },
    });
  });

  /** Экономика: оплаты + гранты + валюта в мире. */
  app.get("/api/admin/economy", adminAuth, (req, res) => {
    const hours = Math.floor(Number(req.query?.hours) || 24);
    const payments = summarizePaymentEconomy({ hours });
    const since = Date.now() - Math.max(1, Math.min(168, hours)) * 3600_000;
    let grantGold = 0;
    let grantDia = 0;
    let grantCount = 0;
    try {
      if (fs.existsSync(GRANTS_FILE)) {
        const lines = fs.readFileSync(GRANTS_FILE, "utf8").split("\n").filter(Boolean);
        for (const line of lines) {
          try {
            const row = JSON.parse(line);
            const t = Date.parse(row.at || "");
            if (!Number.isFinite(t) || t < since) continue;
            grantCount += 1;
            grantGold += Number(row.goldAdd) || 0;
            grantDia += Number(row.diamondsAdd) || 0;
          } catch {
            /* skip */
          }
        }
      }
    } catch {
      /* ignore */
    }
    const users = getLiveDb().users;
    let goldInWorld = 0;
    let diaInWorld = 0;
    let pendingGold = 0;
    let pendingDia = 0;
    for (const u of users) {
      goldInWorld += Number(u.owned?.gold) || 0;
      diaInWorld += Number(u.owned?.diamonds) || 0;
      pendingGold += Number(u.pendingGrants?.gold) || 0;
      pendingDia += Number(u.pendingGrants?.diamonds) || 0;
    }
    res.json({
      ok: true,
      hours: payments.hours,
      payments,
      grants: {
        count: grantCount,
        gold: grantGold,
        diamonds: grantDia,
      },
      circulation: {
        gold: goldInWorld,
        diamonds: diaInWorld,
        pendingGold,
        pendingDiamonds: pendingDia,
        accounts: users.length,
      },
    });
  });

  /** Live-ops флаги. */
  app.get("/api/admin/flags", adminAuth, (_req, res) => {
    res.json({ ok: true, flags: loadFeatureFlags() });
  });

  app.put("/api/admin/flags", adminAuth, (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const flags = saveFeatureFlags(body);
      appendAdminAudit({
        action: "flags_update",
        detail: Object.keys(body).join(",").slice(0, 120) || "update",
        meta: flags,
      });
      res.json({ ok: true, flags });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Не удалось сохранить флаги" });
    }
  });
}
