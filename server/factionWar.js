/**
 * Серверная Война фракций: гарнизон, снимки колод, атака → бот, суточный бонус.
 */
import crypto from "node:crypto";
import { pushMail } from "./mailbox.js";
import { isUserOnline } from "./presence.ts";
import {
  WAR_ACTION_MAX,
  WAR_ACTION_REGEN_MS,
  WAR_BATTLE_LOCK_MS,
  WAR_CHALLENGE_MS,
  WAR_DAILY_GOLD_CENTER_NODE,
  WAR_DAILY_GOLD_PER_NODE,
  WAR_NODES,
  getWarNode,
  warGarrisonCap,
} from "./warMapData.js";

function pvpCodeFromBattle(id) {
  const tail = String(id || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-5)
    .toUpperCase();
  return `W${tail || "WAR01"}`;
}

function publicSnapshot(snapshot) {
  return {
    heroId: snapshot.heroId,
    deck: snapshot.deck,
    level: snapshot.level,
    oracleSkills: snapshot.oracleSkills || [],
    cardUpgrades: snapshot.cardUpgrades || {},
    npc: Boolean(snapshot.npc),
  };
}

function resolveChallengeExpiry(b) {
  if (!b || b.challengeStatus !== "pending") return b;
  if (nowMs() < (b.challengeExpiresAt || 0)) return b;
  b.challengeStatus = "expired";
  return b;
}

function nowMs() {
  return Date.now();
}

function battleId() {
  return `wb_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

/** Сила снимка для серверного исхода бота (без доверия клиенту). */
function snapshotFightPower(snap) {
  if (!snap || typeof snap !== "object") return 1;
  const level = Math.max(1, Math.floor(Number(snap.level) || 1));
  const deckN = Array.isArray(snap.deck) ? snap.deck.length : 0;
  const ups =
    snap.cardUpgrades && typeof snap.cardUpgrades === "object"
      ? Object.values(snap.cardUpgrades).reduce(
          (s, n) => s + Math.max(0, Math.floor(Number(n) || 0)),
          0,
        )
      : 0;
  const skills = Array.isArray(snap.oracleSkills)
    ? snap.oracleSkills.filter(Boolean).length
    : 0;
  return Math.max(1, level * 10 + deckN * 2 + ups * 3 + skills * 4);
}

/** Детерминированный исход по id боя — повтор POST не перекидывает победителя. */
function pickBotWinner(battleId, atkPower, defPower) {
  const total = Math.max(1, atkPower + defPower);
  const pAtk = atkPower / total;
  const h = crypto.createHash("sha256").update(String(battleId || "")).digest();
  const roll = (h[0] * 256 + h[1]) / 65535;
  return roll < pAtk ? "attacker" : "defender";
}

function resolveBotWinnerForBattle(db, battle) {
  if (battle.serverWinner === "attacker" || battle.serverWinner === "defender") {
    return battle.serverWinner;
  }
  const atkUser = db.users.find((u) => u.id === battle.attackerId);
  const atkSnap = atkUser
    ? buildDefenseSnapshot(atkUser)
    : { level: 1, deck: [], cardUpgrades: {}, oracleSkills: [] };
  const defSnap = battle.snapshot || {
    level: 1,
    deck: [],
    cardUpgrades: {},
    oracleSkills: [],
  };
  const winner = pickBotWinner(
    battle.id,
    snapshotFightPower(atkSnap),
    snapshotFightPower(defSnap),
  );
  battle.serverWinner = winner;
  return winner;
}

/** Из owned игрока — публичный снимок для честного бота. */
export function buildDefenseSnapshot(user) {
  const owned = user?.owned && typeof user.owned === "object" ? user.owned : {};
  const heroId = String(owned.heroId || user?.heroId || "hero_life").slice(0, 64);
  const level = Math.max(1, Math.min(99, Math.floor(Number(owned.level) || 1)));
  const decks = owned.decks && typeof owned.decks === "object" ? owned.decks : {};
  const activeId = String(owned.activeDeckId || "starter");
  let deck = Array.isArray(decks[activeId]) ? decks[activeId] : null;
  if (!deck || deck.length < 4) {
    const first = Object.values(decks).find((d) => Array.isArray(d) && d.length >= 4);
    deck = Array.isArray(first) ? first : [];
  }
  const cleanDeck = deck
    .map((id) => String(id || "").slice(0, 64))
    .filter(Boolean)
    .slice(0, 40);
  const oracleSkills = Array.isArray(owned.oracleSkillLoadout)
    ? owned.oracleSkillLoadout.map((s) => String(s).slice(0, 64)).filter(Boolean).slice(0, 8)
    : [];
  const cardUpgrades =
    owned.cardUpgrades && typeof owned.cardUpgrades === "object"
      ? Object.fromEntries(
          Object.entries(owned.cardUpgrades)
            .slice(0, 80)
            .map(([k, v]) => [
              String(k).slice(0, 64),
              Math.max(0, Math.min(5, Math.floor(Number(v) || 0))),
            ]),
        )
      : {};
  return {
    heroId,
    deck: cleanDeck,
    level,
    oracleSkills,
    cardUpgrades,
    updatedAt: new Date().toISOString(),
  };
}

function ensureWar(db) {
  if (!db.factionWar || typeof db.factionWar !== "object") {
    db.factionWar = {
      nodes: {},
      garrison: {},
      snapshots: {},
      actions: {},
      battles: {},
      nextDailyAt: nextMidnightMoscowMs(),
    };
  }
  const w = db.factionWar;
  if (!w.nodes) w.nodes = {};
  if (!w.garrison) w.garrison = {};
  if (!w.snapshots) w.snapshots = {};
  if (!w.actions) w.actions = {};
  if (!w.battles) w.battles = {};
  if (!w.nextDailyAt) w.nextDailyAt = nextMidnightMoscowMs();

  for (const [id, meta] of WAR_NODES) {
    if (!w.nodes[id]) {
      w.nodes[id] = { owner: meta.homeFaction, version: 1 };
    }
    if (!Array.isArray(w.garrison[id])) {
      w.garrison[id] = [];
      // Стартовые NPC-стражи только пока нет игроков.
      const seed =
        meta.kind === "citadel" ? 4 : meta.kind === "center" ? 3 : 2;
      const tag = meta.homeFaction ?? "neutral";
      for (let i = 0; i < seed; i++) {
        w.garrison[id].push({
          userId: `npc_${id}_${i}`,
          displayName: meta.homeFaction
            ? `Страж · ${meta.homeFaction}`
            : "Нейтральный страж",
          faction: meta.homeFaction,
          kind: "npc",
          power: 8 + (i % 5) * 2,
          joinedAt: new Date().toISOString(),
          lockedUntil: null,
          lockedBattleId: null,
        });
      }
    }
  }
  return w;
}

function tickUserActions(row) {
  const now = nowMs();
  let actions = Math.max(0, Math.floor(Number(row?.actions) || 0));
  let updatedAt = Math.max(0, Math.floor(Number(row?.actionsUpdatedAt) || now));
  if (actions >= WAR_ACTION_MAX) {
    return { actions: WAR_ACTION_MAX, actionsUpdatedAt: updatedAt };
  }
  const gained = Math.floor(Math.max(0, now - updatedAt) / WAR_ACTION_REGEN_MS);
  if (gained <= 0) return { actions, actionsUpdatedAt: updatedAt };
  actions = Math.min(WAR_ACTION_MAX, actions + gained);
  updatedAt = updatedAt + gained * WAR_ACTION_REGEN_MS;
  return { actions, actionsUpdatedAt: updatedAt };
}

function getActions(w, userId) {
  const row = w.actions[userId] || {
    actions: WAR_ACTION_MAX,
    actionsUpdatedAt: nowMs(),
  };
  const ticked = tickUserActions(row);
  w.actions[userId] = ticked;
  return ticked;
}

function playerFaction(user) {
  const f = user?.owned?.homeFaction;
  if (typeof f === "string" && f) return f;
  const hero = String(user?.owned?.heroId || user?.heroId || "");
  const m = /^hero_(life|water|hell|death|nature)$/.exec(hero);
  return m ? m[1] : null;
}

function sameUserId(a, b) {
  return String(a ?? "") === String(b ?? "");
}

function findMembership(w, userId) {
  const uid = String(userId ?? "");
  for (const [nodeId, list] of Object.entries(w.garrison)) {
    const i = (list || []).findIndex(
      (m) => sameUserId(m.userId, uid) && m.kind !== "npc",
    );
    if (i >= 0) return { nodeId, index: i, member: list[i] };
  }
  return null;
}

/** Снять игрока со всех точек (защита от дублей после багов/переездов). */
function removePlayerEverywhere(w, userId) {
  const uid = String(userId ?? "");
  let removed = 0;
  for (const list of Object.values(w.garrison)) {
    if (!Array.isArray(list)) continue;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].kind === "npc") continue;
      if (!sameUserId(list[i].userId, uid)) continue;
      list.splice(i, 1);
      removed += 1;
    }
  }
  return removed;
}

function clearExpiredLocks(list) {
  const now = nowMs();
  for (const m of list) {
    if (m.lockedUntil && m.lockedUntil <= now) {
      m.lockedUntil = null;
      m.lockedBattleId = null;
    }
  }
}

function canAttackNode(w, nodeId, faction) {
  const st = w.nodes[nodeId];
  if (!st) return false;
  if (st.owner === faction) return false;
  const meta = getWarNode(nodeId);
  if (!meta) return false;
  return meta.connections.some((c) => w.nodes[c]?.owner === faction);
}

/**
 * Атака только со своей точки: стоишь на соседней своей → бьёшь эту.
 * Один слот гарнизона = либо защита, либо удар с неё по соседу.
 */
function canPlayerAttackFromPost(w, userId, nodeId, faction) {
  if (!canAttackNode(w, nodeId, faction)) return false;
  const mem = findMembership(w, userId);
  if (!mem) return false;
  if (w.nodes[mem.nodeId]?.owner !== faction) return false;
  const meta = getWarNode(nodeId);
  if (!meta) return false;
  return meta.connections.includes(mem.nodeId);
}

function npcSnapshot(member) {
  const level = Math.max(1, Math.floor(Number(member.power) || 8));
  return {
    heroId: "hero_life",
    deck: [], // клиент при пустой колоде подставит rollBotOpponent
    level,
    oracleSkills: [],
    cardUpgrades: {},
    updatedAt: new Date().toISOString(),
    npc: true,
  };
}

function publicGarrison(list) {
  clearExpiredLocks(list);
  return list.map((m) => ({
    id: m.userId,
    name: m.displayName,
    kind: m.kind === "npc" ? "ai" : "player",
    faction: m.faction,
    power: m.power ?? 1,
    locked: Boolean(m.lockedUntil && m.lockedUntil > nowMs()),
  }));
}

export function publicWarMap(db, user) {
  const w = ensureWar(db);
  maybeDailyPayout(db, w);
  const faction = playerFaction(user);
  const actions = getActions(w, user.id);
  const nodes = {};
  for (const [id, meta] of WAR_NODES) {
    const st = w.nodes[id] || { owner: meta.homeFaction, version: 1 };
    const list = w.garrison[id] || [];
    nodes[id] = {
      owner: st.owner ?? null,
      version: st.version || 1,
      kind: meta.kind,
      name: meta.name,
      sector: meta.sector,
      garrison: publicGarrison(list),
      count: list.length,
    };
  }
  const mine = findMembership(w, user.id);
  return {
    nodes,
    actions: actions.actions,
    actionsUpdatedAt: actions.actionsUpdatedAt,
    nextDailyAt: w.nextDailyAt,
    yourFaction: faction,
    yourNodeId: mine?.nodeId ?? null,
    actionMax: WAR_ACTION_MAX,
    actionRegenMs: WAR_ACTION_REGEN_MS,
  };
}

export function syncDefenseSnapshot(db, user) {
  if (!user?.id) return;
  const w = ensureWar(db);
  const mem = findMembership(w, user.id);
  if (!mem) return;
  const snap = buildDefenseSnapshot(user);
  if (snap.deck.length < 4) return;
  w.snapshots[user.id] = snap;
  mem.member.power = snap.level;
  mem.member.displayName =
    String(user.displayName || user.login || "Оракул").slice(0, 40);
}

export function warJoin(db, user, nodeId) {
  const w = ensureWar(db);
  const meta = getWarNode(nodeId);
  if (!meta) return { error: "Нет такой точки", status: 404 };
  const faction = playerFaction(user);
  if (!faction) return { error: "Сначала выбери школу", status: 400 };
  const st = w.nodes[nodeId];
  if (!st || st.owner !== faction) {
    return { error: "Точка не вашей фракции", status: 403 };
  }
  const list = w.garrison[nodeId] || (w.garrison[nodeId] = []);
  clearExpiredLocks(list);
  const uid = String(user.id);
  const alreadyHere = list.some(
    (m) => sameUserId(m.userId, uid) && m.kind !== "npc",
  );
  // Всегда чистим дубли на других точках, даже если «уже здесь».
  removePlayerEverywhere(w, uid);
  if (alreadyHere) {
    // Вернули себя только на выбранную точку после полной зачистки.
    const snapHere = buildDefenseSnapshot(user);
    if (snapHere.deck.length >= 4) w.snapshots[uid] = snapHere;
    list.push({
      userId: uid,
      displayName: String(user.displayName || user.login || "Оракул").slice(
        0,
        40,
      ),
      faction,
      kind: "player",
      power: snapHere.level,
      joinedAt: new Date().toISOString(),
      lockedUntil: null,
      lockedBattleId: null,
    });
    return { ok: true, map: publicWarMap(db, user) };
  }
  const cap = warGarrisonCap(meta.kind);
  const players = list.filter((m) => m.kind !== "npc").length;
  if (Number.isFinite(cap) && players >= cap) {
    return { error: `Гарнизон полон (${cap})`, status: 409 };
  }
  const snap = buildDefenseSnapshot(user);
  if (snap.deck.length < 4) {
    return { error: "Собери колоду (минимум 4 карты)", status: 400 };
  }
  // Игроки вытесняют NPC при входе на «живую» точку.
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].kind === "npc") list.splice(i, 1);
  }
  list.push({
    userId: uid,
    displayName: String(user.displayName || user.login || "Оракул").slice(0, 40),
    faction,
    kind: "player",
    power: snap.level,
    joinedAt: new Date().toISOString(),
    lockedUntil: null,
    lockedBattleId: null,
  });
  w.snapshots[uid] = snap;
  return { ok: true, map: publicWarMap(db, user) };
}

export function warLeave(db, user, nodeId) {
  const w = ensureWar(db);
  const uid = String(user.id);
  const mem = findMembership(w, uid);
  // nodeId может быть устаревшим на клиенте — уходим с фактической точки.
  const targetId = mem?.nodeId || nodeId;
  const list = w.garrison[targetId];
  if (!list) return { error: "Нет точки", status: 404 };
  const i = list.findIndex(
    (m) => sameUserId(m.userId, uid) && m.kind !== "npc",
  );
  if (i < 0) {
    removePlayerEverywhere(w, uid);
    return { ok: true, map: publicWarMap(db, user) };
  }
  if (list[i].lockedUntil && list[i].lockedUntil > nowMs()) {
    return { error: "Сейчас идёт бой за твой слот", status: 409 };
  }
  list.splice(i, 1);
  removePlayerEverywhere(w, uid);
  return { ok: true, map: publicWarMap(db, user) };
}

export function warAttack(db, user, nodeId, defenderId) {
  const w = ensureWar(db);
  maybeDailyPayout(db, w);
  const meta = getWarNode(nodeId);
  if (!meta) return { error: "Нет точки", status: 404 };
  const faction = playerFaction(user);
  if (!faction) return { error: "Сначала выбери школу", status: 400 };
  if (!canAttackNode(w, nodeId, faction)) {
    return { error: "Нет линии фронта", status: 403 };
  }
  if (!canPlayerAttackFromPost(w, user.id, nodeId, faction)) {
    return {
      error:
        "Атаковать можно только с соседней своей точки, где ты стоишь. Один слот: либо защита, либо удар оттуда.",
      status: 403,
    };
  }
  const list = w.garrison[nodeId] || [];
  clearExpiredLocks(list);
  const defender = list.find((m) => sameUserId(m.userId, defenderId));
  if (!defender) return { error: "Защитник не найден", status: 404 };
  if (sameUserId(defender.userId, user.id)) {
    return { error: "Нельзя бить себя", status: 400 };
  }
  if (defender.lockedUntil && defender.lockedUntil > nowMs()) {
    return { error: "Этот защитник уже в бою", status: 409 };
  }
  const actions = getActions(w, user.id);
  if (actions.actions < 1) {
    return { error: "Нет ходов атаки", status: 429 };
  }
  let snapshot;
  if (defender.kind === "npc") {
    snapshot = npcSnapshot(defender);
  } else {
    snapshot = w.snapshots[defender.userId] || null;
    if (!snapshot || !Array.isArray(snapshot.deck) || snapshot.deck.length < 4) {
      const defUser = db.users.find((u) => u.id === defender.userId);
      if (defUser) snapshot = buildDefenseSnapshot(defUser);
    }
    if (!snapshot || !Array.isArray(snapshot.deck) || snapshot.deck.length < 4) {
      return { error: "У защитника нет боевой колоды", status: 409 };
    }
  }

  actions.actions -= 1;
  actions.actionsUpdatedAt = nowMs();
  w.actions[user.id] = actions;

  const id = battleId();
  const lockUntil = nowMs() + WAR_BATTLE_LOCK_MS;
  defender.lockedUntil = lockUntil;
  defender.lockedBattleId = id;

  const defenderOnline =
    defender.kind !== "npc" && isUserOnline(defender.userId);
  const challengeExpiresAt = nowMs() + WAR_CHALLENGE_MS;

  const mode = defenderOnline ? "challenge" : "bot";
  const battleRow = {
    id,
    nodeId,
    attackerId: user.id,
    attackerName: String(user.displayName || user.login || "Атакующий").slice(
      0,
      40,
    ),
    defenderId: defender.userId,
    defenderName: defender.displayName,
    defenderKind: defender.kind || "player",
    createdAt: nowMs(),
    expiresAt: lockUntil,
    resolved: false,
    winner: null,
    mode,
    challengeStatus: defenderOnline ? "pending" : "skipped",
    challengeExpiresAt: defenderOnline ? challengeExpiresAt : null,
    pvpCode: null,
    snapshot: publicSnapshot(snapshot),
    serverWinner: null,
  };
  if (mode === "bot") {
    const atkSnap = buildDefenseSnapshot(user);
    battleRow.serverWinner = pickBotWinner(
      id,
      snapshotFightPower(atkSnap),
      snapshotFightPower(battleRow.snapshot),
    );
  }
  w.battles[id] = battleRow;

  if (defenderOnline) {
    const defUser = db.users.find((u) => u.id === defender.userId);
    const place = meta.name || nodeId;
    if (defUser) {
      pushMail(defUser, {
        from: "Война фракций",
        subject: "Вас атакуют!",
        body: `${w.battles[id].attackerName} атакует вас на «${place}». Зайди в Войну фракций: принять бой сам или отказать — тогда за тебя сыграет бот с твоей колодой (30 сек).`,
      });
    }
  }

  return {
    ok: true,
    mode: defenderOnline ? "challenge" : "bot",
    battleId: id,
    nodeId,
    nodeName: meta.name,
    defenderId: defender.userId,
    defenderName: defender.displayName,
    defenderOnline,
    challengeExpiresAt: defenderOnline ? challengeExpiresAt : null,
    snapshot: publicSnapshot(snapshot),
    actions: actions.actions,
    actionsUpdatedAt: actions.actionsUpdatedAt,
  };
}

export function warChallengeStatus(db, user, battleId) {
  const w = ensureWar(db);
  const b = w.battles[battleId];
  if (!b) return { error: "Бой не найден", status: 404 };
  if (b.attackerId !== user.id && b.defenderId !== user.id) {
    return { error: "Не твой бой", status: 403 };
  }
  resolveChallengeExpiry(b);
  const role = b.attackerId === user.id ? "attacker" : "defender";
  let status = b.challengeStatus || "skipped";
  if (b.mode === "bot" || status === "skipped") status = "bot";
  if (status === "expired" || status === "refused") status = "bot";
  return {
    ok: true,
    battleId: b.id,
    role,
    mode: b.mode,
    challengeStatus: b.challengeStatus,
    status, // pending | accepted | bot
    challengeExpiresAt: b.challengeExpiresAt,
    pvpCode: b.pvpCode,
    nodeId: b.nodeId,
    nodeName: getWarNode(b.nodeId)?.name || b.nodeId,
    attackerName: b.attackerName,
    defenderName: b.defenderName,
    snapshot: b.snapshot,
    resolved: Boolean(b.resolved),
  };
}

export function warListChallenges(db, user) {
  const w = ensureWar(db);
  const now = nowMs();
  const out = [];
  for (const b of Object.values(w.battles)) {
    if (b.resolved) continue;
    if (b.defenderId !== user.id) continue;
    resolveChallengeExpiry(b);
    if (b.challengeStatus !== "pending") continue;
    if (now >= (b.challengeExpiresAt || 0)) continue;
    out.push({
      battleId: b.id,
      nodeId: b.nodeId,
      nodeName: getWarNode(b.nodeId)?.name || b.nodeId,
      attackerName: b.attackerName,
      challengeExpiresAt: b.challengeExpiresAt,
    });
  }
  return { ok: true, challenges: out };
}

export function warRespondChallenge(db, user, battleId, accept) {
  const w = ensureWar(db);
  const b = w.battles[battleId];
  if (!b) return { error: "Бой не найден", status: 404 };
  if (b.defenderId !== user.id) return { error: "Отвечать может только защитник", status: 403 };
  if (b.resolved) return { error: "Бой уже завершён", status: 409 };
  resolveChallengeExpiry(b);
  if (b.challengeStatus !== "pending") {
    return {
      ok: true,
      challengeStatus: b.challengeStatus,
      status: b.challengeStatus === "accepted" ? "accepted" : "bot",
      pvpCode: b.pvpCode,
      snapshot: b.snapshot,
      battleId: b.id,
    };
  }
  if (accept) {
    b.challengeStatus = "accepted";
    b.mode = "live";
    b.pvpCode = pvpCodeFromBattle(b.id);
    return {
      ok: true,
      challengeStatus: "accepted",
      status: "accepted",
      pvpCode: b.pvpCode,
      battleId: b.id,
      snapshot: b.snapshot,
    };
  }
  b.challengeStatus = "refused";
  b.mode = "bot";
  b.serverWinner = resolveBotWinnerForBattle(db, b);
  return {
    ok: true,
    challengeStatus: "refused",
    status: "bot",
    battleId: b.id,
    snapshot: b.snapshot,
  };
}

/**
 * Живой PvP войны: исход с комнаты (host/guest), не с клиента.
 * hostUserId/guestUserId — кто сидел в креслах комнаты W…
 */
export function warResolveFromPvpRoom(
  db,
  pvpCode,
  winnerSeat,
  hostUserId,
  guestUserId,
) {
  const code = String(pvpCode || "")
    .trim()
    .toUpperCase();
  if (!code.startsWith("W")) return { ok: false, reason: "not-war" };
  const w = ensureWar(db);
  let battle = null;
  for (const b of Object.values(w.battles || {})) {
    if (!b) continue;
    if (String(b.pvpCode || "").toUpperCase() === code) {
      battle = b;
      break;
    }
  }
  if (!battle) return { ok: false, reason: "no-battle" };
  if (battle.resolved) return { ok: true, already: true };
  if (battle.mode === "bot") return { ok: false, reason: "bot-mode" };

  const winUser =
    winnerSeat === "host"
      ? String(hostUserId || "")
      : winnerSeat === "guest"
        ? String(guestUserId || "")
        : "";
  let winner = null;
  if (winUser && winUser === battle.attackerId) winner = "attacker";
  else if (winUser && winUser === battle.defenderId) winner = "defender";
  if (!winner) return { ok: false, reason: "seat-mismatch" };

  const actor =
    db.users.find((u) => u.id === battle.attackerId) ||
    db.users.find((u) => u.id === battle.defenderId);
  if (!actor) return { ok: false, reason: "no-user" };
  return warBattleResult(db, actor, battle.id, winner, { fromServer: true });
}

export function warBattleResult(db, user, battleId, winner, opts = {}) {
  const w = ensureWar(db);
  const b = w.battles[battleId];
  if (!b) return { error: "Бой не найден", status: 404 };
  const isParty =
    b.attackerId === user.id || b.defenderId === user.id;
  if (!isParty) return { error: "Не твой бой", status: 403 };
  if (b.resolved) {
    return { ok: true, already: true, map: publicWarMap(db, user) };
  }
  if (winner !== "attacker" && winner !== "defender") {
    return { error: "Некорректный исход", status: 400 };
  }
  // Живой бой: клиентский POST не двигает карту — только PvP-комната.
  if (!opts.fromServer && b.mode === "live" && b.pvpCode) {
    return {
      error: "Исход живого боя войны фиксирует сервер комнаты",
      status: 409,
    };
  }
  // Бот: атакующий может дернуть POST, но победителя выбирает сервер.
  if (!opts.fromServer && b.mode === "bot") {
    if (user.id !== b.attackerId) {
      return { error: "Исход бота сдаёт атакующий", status: 403 };
    }
    winner = resolveBotWinnerForBattle(db, b);
  }

  const list = w.garrison[b.nodeId] || [];
  const di = list.findIndex((m) => m.userId === b.defenderId);
  const defender = di >= 0 ? list[di] : null;
  if (defender) {
    defender.lockedUntil = null;
    defender.lockedBattleId = null;
  }

  b.resolved = true;
  b.winner = winner;
  b.resolvedAt = nowMs();

  if (winner === "attacker" && defender) {
    const nodeMeta = getWarNode(b.nodeId);
    const placeName = nodeMeta?.name || b.nodeId;
    const isCitadel = nodeMeta?.kind === "citadel";
    list.splice(di, 1);

    if (defender.kind !== "npc") {
      const defUser = db.users.find((u) => u.id === defender.userId);
      if (defUser) {
        pushMail(defUser, {
          from: "Война фракций",
          subject: isCitadel
            ? "Вас выбили из цитадели"
            : "Вас выбили с точки",
          body: isCitadel
            ? `Вас выбили из цитадели «${placeName}». Вернись на карту войны и встань на защиту снова.`
            : `Вас выбили с точки «${placeName}».`,
        });
      }
    }

    if (list.length === 0) {
      const atkFaction = playerFaction(user);
      w.nodes[b.nodeId] = {
        owner: atkFaction,
        version: (w.nodes[b.nodeId]?.version || 1) + 1,
      };
      // Авто-вход атакующего на захваченную точку.
      if (atkFaction) {
        const atkId = String(user.id);
        removePlayerEverywhere(w, atkId);
        const snap = buildDefenseSnapshot(user);
        list.push({
          userId: atkId,
          displayName: String(user.displayName || user.login || "Оракул").slice(
            0,
            40,
          ),
          faction: atkFaction,
          kind: "player",
          power: snap.level,
          joinedAt: new Date().toISOString(),
          lockedUntil: null,
          lockedBattleId: null,
        });
        if (snap.deck.length >= 4) w.snapshots[atkId] = snap;
      }
    }
  }

  // Чистим старые бои
  const cutoff = nowMs() - 2 * WAR_BATTLE_LOCK_MS;
  for (const [id, row] of Object.entries(w.battles)) {
    if (row.resolved && (row.resolvedAt || 0) < cutoff) delete w.battles[id];
    if (!row.resolved && row.expiresAt < nowMs() - WAR_BATTLE_LOCK_MS) {
      delete w.battles[id];
    }
  }

  return { ok: true, winner, map: publicWarMap(db, user) };
}

/**
 * Live PvP войны: по коду комнаты (W…) найти бой и школу земли точки.
 * Центр / неизвестный код → null (без штрафа зоны).
 */
export function warZoneSchoolForPvpCode(db, pvpCode) {
  const code = String(pvpCode || "")
    .trim()
    .toUpperCase();
  if (!code.startsWith("W")) return null;
  const w = ensureWar(db);
  for (const b of Object.values(w.battles || {})) {
    if (!b || String(b.pvpCode || "").toUpperCase() !== code) continue;
    const meta = getWarNode(b.nodeId);
    return meta?.homeFaction ?? null;
  }
  return null;
}

export function warBuyAction(db, user) {
  const w = ensureWar(db);
  const actions = getActions(w, user.id);
  if (actions.actions >= WAR_ACTION_MAX) {
    return { error: "Ходы уже полные", status: 400 };
  }
  const owned = user.owned && typeof user.owned === "object" ? user.owned : null;
  if (!owned) return { error: "Нет профиля", status: 400 };
  const cost = 5;
  const dia = Math.max(0, Math.floor(Number(owned.diamonds) || 0));
  if (dia < cost) return { error: `Нужно ${cost} алмазов`, status: 402 };
  owned.diamonds = dia - cost;
  actions.actions = Math.min(WAR_ACTION_MAX, actions.actions + 1);
  actions.actionsUpdatedAt = nowMs();
  w.actions[user.id] = actions;
  return {
    ok: true,
    diamonds: owned.diamonds,
    actions: actions.actions,
    actionsUpdatedAt: actions.actionsUpdatedAt,
    map: publicWarMap(db, user),
  };
}

/** Следующая 00:00 по Москве (Europe/Moscow). Без «now+24ч» — иначе таймер уезжает. */
function nextMidnightMoscowMs(from = nowMs()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Moscow",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date(from))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  );
  const y = Number(parts.year);
  const mo = Number(parts.month);
  const da = Number(parts.day);
  // Полдень Москвы сегодня → +12ч = следующая полночь (корректно через конец месяца).
  const noonToday = Date.parse(
    `${y}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}T12:00:00+03:00`,
  );
  if (Number.isFinite(noonToday)) {
    const next = noonToday + 12 * 60 * 60 * 1000;
    if (next > from) return next;
    return next + 24 * 60 * 60 * 1000;
  }
  // Запасной путь: выровнять к шагу 24ч от якоря 00:00 MSK эпохи.
  const MSK = 3 * 60 * 60 * 1000;
  const day = Math.floor((from + MSK) / (24 * 60 * 60 * 1000));
  return day * 24 * 60 * 60 * 1000 - MSK + 24 * 60 * 60 * 1000;
}

/**
 * Казна 00:00 Москва: за каждую точку фракции 50 (центр 100) —
 * каждому игроку, который СЕЙЧАС стоит хоть на одной точке своей фракции.
 * Выбитый / вне карты — 0. Золото в письме (забрать из почты).
 */
function maybeDailyPayout(db, w) {
  const now = nowMs();
  if (!w.nextDailyAt || !Number.isFinite(Number(w.nextDailyAt))) {
    w.nextDailyAt = nextMidnightMoscowMs(now);
  }
  // Сломанный якорь (не около полуночи) — выровнять, не теряя просрочку.
  const anchored = Number(w.nextDailyAt);
  const MSK = 3 * 60 * 60 * 1000;
  const minOfDay = Math.floor(((anchored + MSK) % (24 * 60 * 60 * 1000)) / 60000);
  if (minOfDay > 2) {
    // Было «сейчас+24ч» — ближайшая полночь; если уже просрочено, платим сразу.
    w.nextDailyAt = Math.min(anchored, nextMidnightMoscowMs(now - 1000));
  }
  if (now < w.nextDailyAt) return false;

  // Одна выплата за просрочку; якорь — следующая полночь от now.
  w.nextDailyAt = nextMidnightMoscowMs(now);

  /** @type {Map<string, number>} faction -> gold from nodes */
  const factionGold = new Map();
  /** @type {Map<string, {nodes: number, centers: number}>} */
  const factionStats = new Map();

  for (const [nodeId, st] of Object.entries(w.nodes)) {
    const owner = st?.owner;
    if (!owner) continue;
    const meta = getWarNode(nodeId);
    const isCenter = meta?.kind === "center";
    const add = isCenter ? WAR_DAILY_GOLD_CENTER_NODE : WAR_DAILY_GOLD_PER_NODE;
    factionGold.set(owner, (factionGold.get(owner) || 0) + add);
    const stRow = factionStats.get(owner) || { nodes: 0, centers: 0 };
    if (isCenter) stRow.centers += 1;
    else stRow.nodes += 1;
    factionStats.set(owner, stRow);
  }

  /** Кто реально стоит на карте (не NPC). */
  /** @type {Set<string>} */
  const stationed = new Set();
  for (const list of Object.values(w.garrison)) {
    for (const m of list || []) {
      if (!m || m.kind === "npc") continue;
      const uid = String(m.userId || "");
      if (uid) stationed.add(uid);
    }
  }

  let paid = 0;
  for (const u of db.users) {
    const uid = String(u.id || "");
    if (!uid || !stationed.has(uid)) continue;
    const f = playerFaction(u);
    if (!f) continue;
    const gold = factionGold.get(f) || 0;
    if (gold <= 0) continue;
    if (!u.owned || typeof u.owned !== "object") continue;
    const stats = factionStats.get(f) || { nodes: 0, centers: 0 };
    const bits = [];
    if (stats.nodes) bits.push(`${stats.nodes}×${WAR_DAILY_GOLD_PER_NODE}`);
    if (stats.centers) {
      bits.push(`${stats.centers}×${WAR_DAILY_GOLD_CENTER_NODE} (центр)`);
    }
    pushMail(u, {
      from: "Война фракций",
      subject: "Суточное золото за удержание",
      body:
        `Фракция держит: ${bits.join(" + ") || "0"}. ` +
        `Тебе +${gold} золота — забери из письма. ` +
        `Кто выбит и нигде не стоит — без выплаты.`,
      gold,
    });
    paid += 1;
  }
  if (paid > 0) {
    console.info(
      `[war] daily payout: ${paid} players, next=${new Date(w.nextDailyAt).toISOString()}`,
    );
  }
  return true;
}

/** Тик без открытия карты: иначе просрочка висит сутками. */
export function tickFactionWarDaily(db) {
  const w = ensureWar(db);
  return maybeDailyPayout(db, w);
}

/** Лёгкий снимок для /api/health — война жива, узлы на месте. */
export function warHealthProbe(db) {
  try {
    const w = ensureWar(db);
    let garrisonSlots = 0;
    for (const list of Object.values(w.garrison || {})) {
      if (Array.isArray(list)) garrisonSlots += list.length;
    }
    const nodeCount = Object.keys(w.nodes || {}).length;
    const expected = WAR_NODES.size;
    return {
      ok: nodeCount >= expected && expected > 0,
      nodes: nodeCount,
      expected,
      garrisonSlots,
      nextDailyAt: w.nextDailyAt || null,
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function mountFactionWarRoutes(app, { withDb, persistLiveDb, auth, rateLimitMiddleware }) {
  app.get("/api/war/map", auth, async (req, res) => {
    try {
      const payload = await withDb((db) => {
        const u = db.users.find((x) => x.id === req.user.id);
        if (!u) return null;
        const map = publicWarMap(db, u);
        persistLiveDb();
        return map;
      });
      if (!payload) {
        res.status(401).json({ error: "Нужен вход" });
        return;
      }
      res.json(payload);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Не удалось загрузить карту войны" });
    }
  });

  app.post(
    "/api/war/join",
    auth,
    rateLimitMiddleware({
      name: "war-join",
      maxN: 30,
      windowMs: 60_000,
      keyFn: (req) => `war-join:${req.user?.id}`,
    }),
    async (req, res) => {
      try {
        const nodeId = String(req.body?.nodeId || "").slice(0, 64);
        const result = await withDb((db) => {
          const u = db.users.find((x) => x.id === req.user.id);
          if (!u) return { missing: true };
          const out = warJoin(db, u, nodeId);
          if (!out.error) persistLiveDb();
          return out;
        });
        if (result.missing) {
          res.status(401).json({ error: "Нужен вход" });
          return;
        }
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.json(result);
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось встать в гарнизон" });
      }
    },
  );

  app.post(
    "/api/war/leave",
    auth,
    rateLimitMiddleware({
      name: "war-leave",
      maxN: 30,
      windowMs: 60_000,
      keyFn: (req) => `war-leave:${req.user?.id}`,
    }),
    async (req, res) => {
      try {
        const nodeId = String(req.body?.nodeId || "").slice(0, 64);
        const result = await withDb((db) => {
          const u = db.users.find((x) => x.id === req.user.id);
          if (!u) return { missing: true };
          const out = warLeave(db, u, nodeId);
          if (!out.error) persistLiveDb();
          return out;
        });
        if (result.missing) {
          res.status(401).json({ error: "Нужен вход" });
          return;
        }
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.json(result);
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось покинуть гарнизон" });
      }
    },
  );

  app.post(
    "/api/war/attack",
    auth,
    rateLimitMiddleware({
      name: "war-attack",
      maxN: 40,
      windowMs: 60_000,
      keyFn: (req) => `war-attack:${req.user?.id}`,
    }),
    async (req, res) => {
      try {
        const nodeId = String(req.body?.nodeId || "").slice(0, 64);
        const defenderId = String(req.body?.defenderId || "").slice(0, 80);
        const result = await withDb((db) => {
          const u = db.users.find((x) => x.id === req.user.id);
          if (!u) return { missing: true };
          const out = warAttack(db, u, nodeId, defenderId);
          if (!out.error) persistLiveDb();
          return out;
        });
        if (result.missing) {
          res.status(401).json({ error: "Нужен вход" });
          return;
        }
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.json(result);
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось начать атаку" });
      }
    },
  );

  app.get("/api/war/challenge/:battleId", auth, async (req, res) => {
    try {
      const battleId = String(req.params.battleId || "").slice(0, 80);
      const result = await withDb((db) => {
        const u = db.users.find((x) => x.id === req.user.id);
        if (!u) return { missing: true };
        const out = warChallengeStatus(db, u, battleId);
        if (!out.error) persistLiveDb();
        return out;
      });
      if (result.missing) {
        res.status(401).json({ error: "Нужен вход" });
        return;
      }
      if (result.error) {
        res.status(result.status || 400).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Не удалось проверить вызов" });
    }
  });

  app.get("/api/war/challenges", auth, async (req, res) => {
    try {
      const result = await withDb((db) => {
        const u = db.users.find((x) => x.id === req.user.id);
        if (!u) return { missing: true };
        return warListChallenges(db, u);
      });
      if (result.missing) {
        res.status(401).json({ error: "Нужен вход" });
        return;
      }
      res.json(result);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Не удалось загрузить вызовы" });
    }
  });

  app.post(
    "/api/war/challenge/respond",
    auth,
    rateLimitMiddleware({
      name: "war-challenge",
      maxN: 40,
      windowMs: 60_000,
      keyFn: (req) => `war-chal:${req.user?.id}`,
    }),
    async (req, res) => {
      try {
        const battleId = String(req.body?.battleId || "").slice(0, 80);
        const accept = Boolean(req.body?.accept);
        const result = await withDb((db) => {
          const u = db.users.find((x) => x.id === req.user.id);
          if (!u) return { missing: true };
          const out = warRespondChallenge(db, u, battleId, accept);
          if (!out.error) persistLiveDb();
          return out;
        });
        if (result.missing) {
          res.status(401).json({ error: "Нужен вход" });
          return;
        }
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.json(result);
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось ответить на вызов" });
      }
    },
  );

  app.post(
    "/api/war/battle-result",
    auth,
    rateLimitMiddleware({
      name: "war-result",
      maxN: 60,
      windowMs: 60_000,
      keyFn: (req) => `war-result:${req.user?.id}`,
    }),
    async (req, res) => {
      try {
        const id = String(req.body?.battleId || "").slice(0, 80);
        const winner = String(req.body?.winner || "");
        const result = await withDb((db) => {
          const u = db.users.find((x) => x.id === req.user.id);
          if (!u) return { missing: true };
          const out = warBattleResult(db, u, id, winner);
          if (!out.error) persistLiveDb();
          return out;
        });
        if (result.missing) {
          res.status(401).json({ error: "Нужен вход" });
          return;
        }
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.json(result);
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось зафиксировать бой" });
      }
    },
  );

  app.post(
    "/api/war/buy-action",
    auth,
    rateLimitMiddleware({
      name: "war-buy",
      maxN: 20,
      windowMs: 60_000,
      keyFn: (req) => `war-buy:${req.user?.id}`,
    }),
    async (req, res) => {
      try {
        const result = await withDb((db) => {
          const u = db.users.find((x) => x.id === req.user.id);
          if (!u) return { missing: true };
          const out = warBuyAction(db, u);
          if (!out.error) persistLiveDb();
          return out;
        });
        if (result.missing) {
          res.status(401).json({ error: "Нужен вход" });
          return;
        }
        if (result.error) {
          res.status(result.status || 400).json({ error: result.error });
          return;
        }
        res.json(result);
      } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Не удалось купить ход" });
      }
    },
  );
}
