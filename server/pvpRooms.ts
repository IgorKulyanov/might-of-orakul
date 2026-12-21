import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type { BattleFx } from "../src/game/engine.ts";
import {
  pvpLoadoutFromOwned,
  type PvpLoadout,
} from "../src/game/pvpLoadout.ts";
import type { OwnedState } from "../src/game/types.ts";
import {
  activeSeat,
  applySeatAction,
  flipBattleFx,
  forceWin,
  fxForPvpAction,
  isSeatTurn,
  PVP_MAX_TIMEOUTS,
  PVP_OPENING_MS,
  PVP_RECONNECT_MS,
  PVP_TURN_SEC,
  pvpOpeningView,
  pvpQueueBand,
  pvpQueueDelta,
  startPvpBattle,
  viewForSeat,
  winnerSeat,
  type OpeningDice,
  type PvpAction,
  type PvpClientMsg,
  type PvpEndReason,
  type PvpSeat,
  type PvpServerMsg,
} from "../src/game/pvpProtocol.ts";
import { maskForSeat } from "../src/game/pvpFlip.ts";
import type { BattleState, Faction } from "../src/game/types.ts";
import { rateLimit, sanitizeDisplayName } from "./security.js";

type AuthLookup = (token: string) => { id: string; login: string } | null;

type PvpProfile = {
  owned?: OwnedState | null;
  displayName?: string | null;
  login?: string;
};

type ProfileLookup = (userId: string) => PvpProfile | null;

/** Война фракций: школа земли по коду комнаты W… */
type WarZoneSchoolLookup = (pvpCode: string) => string | null;

/** Живой бой войны закончился — записать захват точки на сервере. */
type WarPvpEnded = (
  pvpCode: string,
  winnerSeat: PvpSeat,
  hostUserId: string | null,
  guestUserId: string | null,
) => void;

type AttachPvpOpts = {
  warZoneSchool?: WarZoneSchoolLookup;
  profileLookup?: ProfileLookup;
  onWarPvpEnded?: WarPvpEnded;
};

/** Ставится из attachPvp — tryStart живёт снаружи замыкания. */
let warZoneSchoolLookup: WarZoneSchoolLookup | null = null;
let profileLookup: ProfileLookup | null = null;
let onWarPvpEnded: WarPvpEnded | null = null;

type SeatPlayer = {
  ws: WebSocket;
  userId: string;
  name: string;
  heroId: string;
  deck: string[];
  level: number;
  skills?: (string | null)[];
  cardUpgrades?: Record<string, number>;
  ready: boolean;
  /** false = сокет умер (свернул вкладку), место держим для reclaim. */
  online: boolean;
  disconnectedAt: number | null;
  /** Сопернику уже сказали «без связи» — тогда и «вернулся» шлём. */
  offlineNotified?: boolean;
};

type Room = {
  /** Исход войны W… уже записан в factionWar. */
  warResolved?: boolean;
  code: string;
  host: SeatPlayer | null;
  guest: SeatPlayer | null;
  battle: BattleState | null;
  createdAt: number;
  turnEndsAt: number | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  timeouts: { host: number; guest: number };
  endReason: PvpEndReason | null;
  openingDice: OpeningDice | null;
  diceRolls: { host: number | null; guest: number | null };
  openingPhase: "wait" | "reveal" | "done";
  endedSent: boolean;
  /** Когда впервые определён победитель — для быстрой уборки RAM. */
  finishedAt: number | null;
  /** До этого момента ходы с кубика не принимаем. */
  openingLockedUntil: number | null;
  /** Повторная рассылка стола, пока крутится жеребьёвка (Telegram глотает пакеты). */
  openingPulse: ReturnType<typeof setInterval> | null;
  /** Подряд пульсов с офлайном — чтобы разовый мигающий WS не рвал матч. */
  openingOfflineStrikes: number;
  /** Номер снимка стола — догоняем клиента, если пакет потерялся. */
  battleSeq: number;
  /** FX последнего хода в координатах seat (для анимации/звука у зрителя). */
  lastFx: { host: BattleFx | null; guest: BattleFx | null; seq: number } | null;
  /** Ход на паузе: игрок свернул игру (звонок) — ждём reconnect. */
  turnPausedForReconnect: boolean;
  /** Сколько мс хода оставалось в момент паузы — после возврата не даём полный ход заново. */
  pausedTurnLeftMs: number | null;
  pausedAt: number | null;
  /** Пауз и мс пауз за текущий ход: мигающая связь не тянет ход бесконечно. */
  turnPauseCount: number;
  turnPauseUsedMs: number;
  /** Недавние actionId по месту — отсекаем двойной клик. */
  seenActions: { host: string[]; guest: string[] };
};

const rooms = new Map<string, Room>();
const MAX_ROOMS = 200;
const MAX_MSG_BYTES = 120_000;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
/** Завершённый бой: сколько держим снимок для экрана результата / late rejoin. */
const FINISHED_ROOM_TTL_MS = 3 * 60 * 1000;
/** Сколько держим место в лобби после обрыва (Telegram / сворачивание). */
const LOBBY_RECONNECT_MS = 5 * 60 * 1000;
/** В бою: звонок/сворачивание — не сдаём сразу, ждём возврата. */
const BATTLE_RECONNECT_MS = PVP_RECONNECT_MS;
const TURN_MS = PVP_TURN_SEC * 1000;
const SEEN_ACTIONS_CAP = 32;
/** После возврата минимум столько на ход, чтобы успеть сориентироваться. */
const MIN_RESUME_TURN_MS = 10_000;
const MAX_PAUSES_PER_TURN = 3;
/** Мобильный flap (свёртка/смена сети) — reclaim за это время сопернику не показываем. */
const SOFT_NOTIFY_GRACE_MS = 3_000;

function makeSeat(
  partial: Omit<SeatPlayer, "online" | "disconnectedAt" | "ready"> & {
    ready?: boolean;
  },
): SeatPlayer {
  return {
    ...partial,
    ready: Boolean(partial.ready),
    online: true,
    disconnectedAt: null,
  };
}

function applyLoadout(seat: SeatPlayer, loadout: PvpLoadout) {
  seat.deck = loadout.deck;
  seat.heroId = loadout.heroId;
  seat.level = loadout.level;
  seat.skills = loadout.skills;
  seat.cardUpgrades = loadout.cardUpgrades;
}

function loadoutForUser(
  userId: string,
): { ok: true; loadout: PvpLoadout; profile: PvpProfile } | { ok: false; error: string } {
  if (!profileLookup) {
    return { ok: false, error: "Сервер не читает сейв — дуэль закрыта" };
  }
  let profile: PvpProfile | null = null;
  try {
    profile = profileLookup(userId);
  } catch (e) {
    console.error("[pvp] profileLookup fail:", e);
    return { ok: false, error: "Не удалось прочитать сейв" };
  }
  if (!profile) {
    return { ok: false, error: "Нет сейва — зайди в игру ещё раз" };
  }
  const built = pvpLoadoutFromOwned(profile.owned);
  if (!built.ok) return built;
  return { ok: true, loadout: built.loadout, profile };
}

function refreshSeatFromSave(
  seat: SeatPlayer,
): { ok: true } | { ok: false; error: string } {
  const built = loadoutForUser(seat.userId);
  if (!built.ok) return built;
  applyLoadout(seat, built.loadout);
  return { ok: true };
}

function battleSeat(seat: SeatPlayer) {
  return {
    deck: seat.deck,
    heroId: seat.heroId,
    name: seat.name,
    level: seat.level,
    skills: seat.skills,
    cardUpgrades: seat.cardUpgrades,
  };
}

type QueueEntry = SeatPlayer & { queuedAt: number };

/** Очередь автопоиска: сначала ±5, потом расширение по времени. */
const matchQueue: QueueEntry[] = [];

function randomMatchCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "Q";
  for (let i = 0; i < 5; i++) {
    s += alphabet[Math.floor(Math.random() * alphabet.length)]!;
  }
  return s;
}

function removeFromQueue(ws: WebSocket) {
  for (let i = matchQueue.length - 1; i >= 0; i--) {
    if (matchQueue[i]!.ws === ws) matchQueue.splice(i, 1);
  }
}

function removeUserFromQueue(userId: string) {
  for (let i = matchQueue.length - 1; i >= 0; i--) {
    if (matchQueue[i]!.userId === userId) matchQueue.splice(i, 1);
  }
}

function isWsOpen(ws: WebSocket) {
  return ws.readyState === ws.OPEN;
}

function pruneQueue() {
  for (let i = matchQueue.length - 1; i >= 0; i--) {
    if (!isWsOpen(matchQueue[i]!.ws)) matchQueue.splice(i, 1);
  }
}

function findMatchFor(entry: QueueEntry): QueueEntry | null {
  pruneQueue();
  const now = Date.now();
  const entryDelta = pvpQueueDelta(now - entry.queuedAt);
  let best: QueueEntry | null = null;
  let bestScore = Infinity;
  for (const other of matchQueue) {
    if (other.ws === entry.ws) continue;
    if (other.userId === entry.userId) continue;
    if (!isWsOpen(other.ws)) continue;
    const diff = Math.abs(other.level - entry.level);
    // Матч, если разницу покрывает хотя бы один (max delta) — не запираем узкой полосой.
    const otherDelta = pvpQueueDelta(now - other.queuedAt);
    const allowed = Math.max(entryDelta, otherDelta);
    if (diff > allowed) continue;
    // Ближе по уровню важнее; при равенстве — кто дольше ждёт
    const score = diff * 1000 - (now - other.queuedAt) / 1000;
    if (score < bestScore) {
      bestScore = score;
      best = other;
    }
  }
  return best;
}

function sendQueueStatus(entry: QueueEntry) {
  const waitMs = Date.now() - entry.queuedAt;
  const band = pvpQueueBand(entry.level, waitMs);
  send(entry.ws, {
    type: "queue_update",
    levelMin: band.levelMin,
    levelMax: band.levelMax,
    delta: band.delta,
    waiting: Math.floor(waitMs / 1000),
  });
}

function requeuePlayer(p: SeatPlayer, queuedAt = Date.now()) {
  if (!isWsOpen(p.ws)) return;
  removeFromQueue(p.ws);
  removeUserFromQueue(p.userId);
  const entry: QueueEntry = {
    ...makeSeat({
      ws: p.ws,
      userId: p.userId,
      name: p.name,
      heroId: p.heroId,
      deck: p.deck,
      level: p.level,
      skills: p.skills,
      cardUpgrades: p.cardUpgrades,
      ready: false,
    }),
    queuedAt,
  };
  const refreshed = refreshSeatFromSave(entry);
  if (!refreshed.ok) {
    send(entry.ws, { type: "error", message: refreshed.error });
    return;
  }
  matchQueue.push(entry);
  const band = pvpQueueBand(entry.level, 0);
  send(entry.ws, {
    type: "queued",
    levelMin: band.levelMin,
    levelMax: band.levelMax,
    delta: band.delta,
    waiting: 0,
  });
}

/** Сломать кривой матч: без победы, живых вернуть в поиск. */
function dissolveMatchRequeue(room: Room, reason: string) {
  clearTurnTimer(room);
  clearOpeningPulse(room);
  const host = room.host;
  const guest = room.guest;
  room.battle = null;
  room.host = null;
  room.guest = null;
  room.endReason = null;
  room.openingPhase = "done";
  room.endedSent = false;
  room.finishedAt = null;
  for (const p of [host, guest]) {
    if (!p) continue;
    bindSocketRoom(p.ws, null);
    if (!isWsOpen(p.ws)) continue;
    send(p.ws, {
      type: "error",
      message: reason,
    });
    requeuePlayer(p);
  }
  rooms.delete(room.code);
  console.warn("[pvp] dissolve match", room.code, reason);
}

function pairIntoRoom(a: QueueEntry, b: QueueEntry): Room | null {
  if (!isWsOpen(a.ws) || !isWsOpen(b.ws)) return null;
  removeFromQueue(a.ws);
  removeFromQueue(b.ws);
  // Случайный код, пока не свободен
  let code = randomMatchCode();
  let guard = 0;
  while (rooms.has(code) && guard < 40) {
    code = randomMatchCode();
    guard++;
  }
  const room = getOrCreate(code);
  if (!room) {
    // Вернуть в очередь, если комнату не создали
    requeuePlayer(a, a.queuedAt);
    requeuePlayer(b, b.queuedAt);
    return null;
  }
  room.host = makeSeat({
    ws: a.ws,
    userId: a.userId,
    name: a.name,
    heroId: a.heroId,
    deck: a.deck,
    level: a.level,
    skills: a.skills,
    cardUpgrades: a.cardUpgrades,
    ready: true,
  });
  room.guest = makeSeat({
    ws: b.ws,
    userId: b.userId,
    name: b.name,
    heroId: b.heroId,
    deck: b.deck,
    level: b.level,
    skills: b.skills,
    cardUpgrades: b.cardUpgrades,
    ready: true,
  });
  room.battle = null;
  room.timeouts = { host: 0, guest: 0 };
  room.endReason = null;
  room.endedSent = false;
  room.finishedAt = null;
  return room;
}

/** Сокет → код комнаты (очередь матчит два разных connection). */
const socketRoom = new Map<WebSocket, string>();

function bindSocketRoom(ws: WebSocket, code: string | null) {
  if (code) socketRoom.set(ws, code);
  else socketRoom.delete(ws);
}

function tryMatchQueue(seed?: QueueEntry) {
  pruneQueue();
  const startWith = seed && matchQueue.includes(seed) ? seed : matchQueue[0];
  if (!startWith) return null;
  const partner = findMatchFor(startWith);
  if (!partner) return null;
  // Ещё раз прямо перед парой — иначе один уже в бою, второй крутит поиск.
  if (!isWsOpen(startWith.ws) || !isWsOpen(partner.ws)) {
    pruneQueue();
    return null;
  }
  const room = pairIntoRoom(startWith, partner);
  if (!room || !room.host || !room.guest) return null;
  if (!isWsOpen(room.host.ws) || !isWsOpen(room.guest.ws)) {
    dissolveMatchRequeue(room, "Связь соперника пропала — ищем снова");
    return null;
  }
  bindSocketRoom(room.host.ws, room.code);
  bindSocketRoom(room.guest.ws, room.code);
  console.warn(
    "[pvp] match",
    room.code,
    room.host.name,
    "vs",
    room.guest.name,
  );
  // Сразу бой — без лобби-экрана, чтобы оба гарантированно получили battle.
  tryStart(room);
  if (
    room.battle &&
    (!isWsOpen(room.host.ws) || !isWsOpen(room.guest.ws))
  ) {
    dissolveMatchRequeue(
      room,
      "Соперник не подключился к бою — ищем снова",
    );
    return null;
  }
  return room;
}

setInterval(() => {
  pruneQueue();
  // Повторные попытки на случай, если второй зашёл раньше и ждёт
  for (const entry of [...matchQueue]) {
    if (tryMatchQueue(entry)) break;
  }
  // Обновить полосу уровней у оставшихся в очереди (расширение)
  for (const entry of matchQueue) {
    if (isWsOpen(entry.ws)) sendQueueStatus(entry);
  }
}, 2000).unref?.();

function send(ws: WebSocket, msg: PvpServerMsg): boolean {
  if (ws.readyState !== ws.OPEN) return false;
  try {
    ws.send(JSON.stringify(msg));
    return true;
  } catch (e) {
    console.error(
      `[pvp:FAIL] code=WS_SEND detail=${JSON.stringify(
        e instanceof Error ? e.message : String(e),
      )}`,
    );
    return false;
  }
}

function pvpFail(code: string, detail: Record<string, unknown>) {
  console.error(`[pvp:FAIL] code=${code} ${JSON.stringify(detail)}`);
}

/** Стол без лога/выделения: flipBattle у гостя всегда даёт новый объект и сбрасывает selected*. */
function boardKey(s: BattleState): string {
  const { log: _log, selectedHand: _h, selectedSlot: _s, ...rest } = s;
  return JSON.stringify({ ...rest, winner: rest.winner ?? null });
}

function clearTurnTimer(room: Room) {
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  room.turnEndsAt = null;
}

function clearOpeningPulse(room: Room) {
  if (room.openingPulse) {
    clearInterval(room.openingPulse);
    room.openingPulse = null;
  }
}

/** Пока кубик — долбим снимок обоим, чтобы один не застрял на «крутится». */
function startOpeningPulse(room: Room) {
  clearOpeningPulse(room);
  room.openingOfflineStrikes = 0;
  room.openingPulse = setInterval(() => {
    if (!room.battle || room.openingPhase === "done") {
      clearOpeningPulse(room);
      return;
    }
    if (!seatOnline(room.host) || !seatOnline(room.guest)) {
      room.openingOfflineStrikes += 1;
      if (room.openingOfflineStrikes >= 3) {
        dissolveMatchRequeue(room, "Соперник не вошёл в бой — ищем снова");
      }
      return;
    }
    room.openingOfflineStrikes = 0;
    broadcastBattle(room);
  }, 1200);
}

function lobbyPayload(room: Room, seat: PvpSeat): PvpServerMsg {
  return {
    type: "lobby",
    code: room.code,
    youAre: seat,
    hostName: room.host?.name ?? null,
    guestName: room.guest?.name ?? null,
    hostReady: Boolean(room.host?.ready),
    guestReady: Boolean(room.guest?.ready),
    hostOnline: seatOnline(room.host),
    guestOnline: seatOnline(room.guest),
  };
}

function broadcastLobby(room: Room) {
  if (room.host?.online && isWsOpen(room.host.ws)) {
    send(room.host.ws, lobbyPayload(room, "host"));
  }
  if (room.guest?.online && isWsOpen(room.guest.ws)) {
    send(room.guest.ws, lobbyPayload(room, "guest"));
  }
}

function seatOnline(p: SeatPlayer | null): boolean {
  return Boolean(p && p.online && isWsOpen(p.ws));
}

/** Обрыв сети: место сохраняем (лобби или бой) — звонок / сворачивание. */
function softDisconnectSeat(room: Room, seat: PvpSeat, ws: WebSocket) {
  const me = seat === "host" ? room.host : room.guest;
  if (!me || me.ws !== ws) return;
  // broadcastBattle мог уже пометить офлайн — окно reconnect не продлеваем.
  if (me.online || me.disconnectedAt == null) me.disconnectedAt = Date.now();
  me.online = false;
  me.ready = false;
  bindSocketRoom(ws, null);
  if (room.battle && !winnerSeat(room.battle)) {
    // Если ход ушедшего — не крутим таймер, пока не вернётся.
    if (isSeatTurn(room.battle, seat)) pauseTurnForReconnect(room);
    const code = room.code;
    setTimeout(() => {
      if (rooms.get(code) !== room || !room.battle) return;
      if (winnerSeat(room.battle)) return;
      const cur = seat === "host" ? room.host : room.guest;
      // Уже вернулся (новый сокет) — сопернику ложный «офлайн» не шлём.
      if (!cur || cur.online || cur.ws !== ws) return;
      const peer = seat === "host" ? room.guest : room.host;
      if (!peer || !isWsOpen(peer.ws)) return;
      cur.offlineNotified = true;
      send(peer.ws, {
        type: "error",
        message: "Соперник без связи — ждём до ~1.5 мин (звонок/свёртка)",
      });
      const peerSeat: PvpSeat = seat === "host" ? "guest" : "host";
      send(peer.ws, battlePayload(room, peerSeat, { includeFx: false }));
    }, SOFT_NOTIFY_GRACE_MS);
    return;
  }
  broadcastLobby(room);
}

/** Если таймер reveal потерялся — не держим стол вечно (без рекурсии broadcast). */
function unlockOpeningIfDue(room: Room) {
  if (!room.battle) return;
  if (room.openingPhase !== "reveal") return;
  if (room.openingLockedUntil == null) return;
  if (Date.now() < room.openingLockedUntil) return;
  room.openingPhase = "done";
  room.openingLockedUntil = null;
  if (!room.turnEndsAt && !winnerSeat(room.battle)) {
    scheduleTurnTimer(room);
  }
}

function battlePayload(
  room: Room,
  seat: PvpSeat,
  opts?: { includeFx?: boolean },
): PvpServerMsg {
  unlockOpeningIfDue(room);
  const battle = room.battle!;
  const yourTimeouts =
    seat === "host" ? room.timeouts.host : room.timeouts.guest;
  const foeTimeouts =
    seat === "host" ? room.timeouts.guest : room.timeouts.host;
  const opening = pvpOpeningView(
    room.openingPhase,
    room.diceRolls,
    seat,
    room.openingDice,
  );
  const win = winnerSeat(battle);
  const matchEnded = Boolean(win) || room.endedSent;
  const reason = room.endReason ?? "combat";
  const endMsg = win
    ? (endMessage(seat, win, reason) as Extract<
        PvpServerMsg,
        { type: "ended" }
      >)
    : null;
  const wantFx = opts?.includeFx !== false;
  const fxPack =
    wantFx && room.lastFx && room.lastFx.seq === room.battleSeq
      ? room.lastFx
      : null;
  const seatFx = fxPack
    ? seat === "host"
      ? fxPack.host
      : fxPack.guest
    : null;
  const me = seat === "host" ? room.host : room.guest;
  const foe = seat === "host" ? room.guest : room.host;
  const foeOnline = seatOnline(foe);
  const foeOfflineSince =
    !foeOnline && foe?.disconnectedAt != null ? foe.disconnectedAt : null;
  const reconnectDeadline =
    foeOfflineSince != null ? foeOfflineSince + BATTLE_RECONNECT_MS : null;
  return {
    type: "battle",
    code: room.code,
    youAre: seat,
    // Маска: чужая рука/колоды не уходят в браузер (F12 не подглядит).
    state: JSON.parse(
      JSON.stringify(maskForSeat(viewForSeat(battle, seat))),
    ) as BattleState,
    yourTurn: isSeatTurn(battle, seat),
    battleSeq: room.battleSeq,
    turnEndsAt: matchEnded ? null : room.turnEndsAt,
    yourTimeouts,
    foeTimeouts,
    maxTimeouts: PVP_MAX_TIMEOUTS,
    turnLimitSec: PVP_TURN_SEC,
    openingDice: opening.openingDice ?? undefined,
    openingLocked: false,
    needRoll: false,
    youRolled: true,
    foeRolled: true,
    matchEnded: matchEnded || undefined,
    youWon: endMsg ? endMsg.youWon : undefined,
    endMessage: endMsg?.message,
    fx: seatFx ?? undefined,
    fxSeq: seatFx && fxPack ? fxPack.seq : undefined,
    youOnline: seatOnline(me),
    foeOnline,
    foeOfflineSince,
    reconnectDeadline,
  };
}

function endMessage(
  seat: PvpSeat,
  win: PvpSeat,
  reason: PvpEndReason,
): PvpServerMsg {
  const messages: Record<PvpEndReason, string> = {
    combat: win === seat ? "Победа!" : "Поражение",
    leave:
      win === seat
        ? "Соперник сдался — победа"
        : "Ты вышел из боя — поражение",
    disconnect:
      win === seat
        ? "Соперник отключился — победа"
        : "Связь оборвалась — поражение",
    timeout:
      win === seat
        ? "Соперник слишком часто пропускал ход — победа"
        : "Слишком много пропусков хода — поражение",
  };
  return {
    type: "ended",
    winnerSeat: win,
    youWon: win === seat,
    reason,
    message: messages[reason],
  };
}

function notifyWarPvpEnded(room: Room, win: PvpSeat) {
  if (!onWarPvpEnded) return;
  if (!String(room.code || "").toUpperCase().startsWith("W")) return;
  if (room.warResolved) return;
  room.warResolved = true;
  try {
    onWarPvpEnded(
      room.code,
      win,
      room.host?.userId ?? null,
      room.guest?.userId ?? null,
    );
  } catch (e) {
    console.warn("[pvp] war resolve:", e instanceof Error ? e.message : e);
  }
}

function broadcastBattle(room: Room) {
  if (!room.battle) return;
  room.battleSeq += 1;
  const win = winnerSeat(room.battle);
  // Метка финала до рассылки — даже если оба сокета уже мертвы.
  if (win) room.finishedAt ??= Date.now();
  const reason = room.endReason ?? "combat";
  const dead: PvpSeat[] = [];
  for (const seat of ["host", "guest"] as const) {
    const p = seat === "host" ? room.host : room.guest;
    if (!p) continue;
    if (!isWsOpen(p.ws)) {
      dead.push(seat);
      continue;
    }
    if (win && !room.endedSent) {
      send(p.ws, endMessage(seat, win, reason));
    }
    send(p.ws, battlePayload(room, seat));
  }
  if (win) {
    room.endedSent = true;
    notifyWarPvpEnded(room, win);
  }
  // Мёртвый сокет больше не = мгновенный forfeit: ждём soft-reconnect (gcRooms).
  if (!win && dead.length === 1 && room.openingPhase === "done") {
    const gone = dead[0]!;
    const p = gone === "host" ? room.host : room.guest;
    if (p && p.online) {
      p.online = false;
      p.disconnectedAt = Date.now();
      if (room.battle && isSeatTurn(room.battle, gone)) {
        pauseTurnForReconnect(room);
      }
      pvpFail("PEER_WS_SOFT", {
        room: room.code,
        dead: gone,
        seq: room.battleSeq,
      });
    }
  }
}

/** Тот же снимок без seq++ и без fx — стол не менялся. */
function resendBattle(room: Room) {
  if (!room.battle) return;
  for (const seat of ["host", "guest"] as const) {
    const p = seat === "host" ? room.host : room.guest;
    if (!p) continue;
    send(p.ws, battlePayload(room, seat, { includeFx: false }));
  }
}

/** Повторная досылка — Telegram/прокси иногда глотают один пакет. */
function broadcastBattleSoon(room: Room, delayMs = 350) {
  const code = room.code;
  const seq = room.battleSeq;
  setTimeout(() => {
    const r = rooms.get(code);
    if (!r?.battle || r.battleSeq !== seq) return;
    if (winnerSeat(r.battle)) return;
    // повторный fxSeq на клиенте срывал выстрелы/магию.
    resendBattle(r);
  }, delayMs);
}

/** Новый ход: полный лимит, счётчики пауз с нуля. */
function scheduleTurnTimer(room: Room) {
  room.turnPausedForReconnect = false;
  room.pausedTurnLeftMs = null;
  room.pausedAt = null;
  room.turnPauseCount = 0;
  room.turnPauseUsedMs = 0;
  startTurnClock(room, TURN_MS);
}

function startTurnClock(room: Room, ms: number) {
  clearTurnTimer(room);
  if (!room.battle || room.battle.winner) return;
  const seat = activeSeat(room.battle);
  if (!seat) return;
  room.turnEndsAt = Date.now() + ms;
  room.turnTimer = setTimeout(() => {
    room.turnTimer = null;
    onTurnTimeout(room);
  }, ms);
}

/** Активный пропал: замораживаем остаток хода, но не больше лимита пауз на ход. */
function pauseTurnForReconnect(room: Room) {
  if (room.turnPausedForReconnect) return;
  if (
    room.turnPauseCount >= MAX_PAUSES_PER_TURN ||
    room.turnPauseUsedMs >= BATTLE_RECONNECT_MS
  ) {
    return;
  }
  const now = Date.now();
  room.pausedTurnLeftMs =
    room.turnEndsAt != null ? Math.max(0, room.turnEndsAt - now) : TURN_MS;
  clearTurnTimer(room);
  room.turnPausedForReconnect = true;
  room.pausedAt = now;
  room.turnPauseCount += 1;
}

/** Снять паузу: ход продолжается с остатком (не меньше MIN_RESUME_TURN_MS). */
function resumePausedTurn(room: Room) {
  if (!room.turnPausedForReconnect) return;
  if (room.pausedAt != null) room.turnPauseUsedMs += Date.now() - room.pausedAt;
  const left = room.pausedTurnLeftMs ?? TURN_MS;
  room.turnPausedForReconnect = false;
  room.pausedAt = null;
  room.pausedTurnLeftMs = null;
  if (!room.battle || winnerSeat(room.battle)) return;
  startTurnClock(
    room,
    Math.min(TURN_MS, Math.max(MIN_RESUME_TURN_MS, left)),
  );
}

function onTurnTimeout(room: Room) {
  if (!room.battle || room.battle.winner) return;
  const seat = activeSeat(room.battle);
  if (!seat) return;

  room.timeouts[seat] += 1;
  const n = room.timeouts[seat];
  const name =
    seat === "host" ? room.host?.name ?? "Хост" : room.guest?.name ?? "Гость";

  if (n >= PVP_MAX_TIMEOUTS) {
    const winner: PvpSeat = seat === "host" ? "guest" : "host";
    room.endReason = "timeout";
    room.battle = forceWin(
      room.battle,
      winner,
      `${name}: ${PVP_MAX_TIMEOUTS} пропусков хода — поражение`,
    );
    clearTurnTimer(room);
    broadcastBattle(room);
    return;
  }

  try {
    room.battle = applySeatAction(room.battle, seat, { kind: "endTurn" });
    room.battle = {
      ...room.battle,
      log: [
        `${name}: время вышло (${n}/${PVP_MAX_TIMEOUTS}) — ход передан`,
        ...(room.battle.log ?? []),
      ].slice(0, 14),
    };
  } catch (e) {
    console.error("[pvp] turn timeout apply fail:", e);
  }

  if (winnerSeat(room.battle)) {
    room.endReason = room.endReason ?? "combat";
    clearTurnTimer(room);
    broadcastBattle(room);
    return;
  }
  scheduleTurnTimer(room);
  broadcastBattle(room);
}

function finishForfeit(room: Room, loser: PvpSeat, reason: PvpEndReason) {
  if (!room.battle || room.battle.winner) return;
  const winner: PvpSeat = loser === "host" ? "guest" : "host";
  const loserName =
    loser === "host" ? room.host?.name ?? "Игрок" : room.guest?.name ?? "Игрок";
  const line =
    reason === "disconnect"
      ? `${loserName} отключился — поражение`
      : `${loserName} вышел из боя — поражение`;
  room.endReason = reason;
  room.battle = forceWin(room.battle, winner, line);
  clearTurnTimer(room);
  clearOpeningPulse(room);
  broadcastBattle(room);
}

function d6(): number {
  return 1 + Math.floor(Math.random() * 6);
}

function finishOpeningDice(room: Room) {
  if (!room.host || !room.guest || room.openingPhase !== "wait") return;
  if (room.diceRolls.host == null || room.diceRolls.guest == null) return;
  let host = room.diceRolls.host;
  let guest = room.diceRolls.guest;
  for (let i = 0; i < 24 && host === guest; i++) {
    host = d6();
    guest = d6();
  }
  if (host === guest) {
    host = 6;
    guest = 1;
  }
  room.diceRolls = { host, guest };
  const dice: OpeningDice = {
    host,
    guest,
    first: host > guest ? "host" : "guest",
  };
  room.openingDice = dice;
  // Стол собираем уже после кубика: иначе гость ходит первым,
  // а счётчик своих ходов и мана остаются от старта хоста.
  const hostSave = refreshSeatFromSave(room.host);
  const guestSave = refreshSeatFromSave(room.guest);
  if (!hostSave.ok || !guestSave.ok) {
    dissolveMatchRequeue(
      room,
      !hostSave.ok ? hostSave.error : guestSave.error,
    );
    return;
  }
  room.battle = startPvpBattle({
    host: battleSeat(room.host),
    guest: battleSeat(room.guest),
    dice,
  }).state;
  room.openingPhase = "reveal";
  room.openingLockedUntil = Date.now() + PVP_OPENING_MS;
  startOpeningPulse(room);
  broadcastBattle(room);
  clearTurnTimer(room);
  room.turnTimer = setTimeout(() => {
    if (!room.battle || winnerSeat(room.battle)) return;
    room.openingPhase = "done";
    room.openingLockedUntil = null;
    clearOpeningPulse(room);
    scheduleTurnTimer(room);
    broadcastBattle(room);
    // Ещё один снимок — у кого кубик «крутился», снимет оверлей.
    const code = room.code;
    setTimeout(() => {
      const r = rooms.get(code);
      if (!r?.battle || r.openingPhase !== "done") return;
      broadcastBattle(r);
    }, 500);
  }, PVP_OPENING_MS);
}

function rollSeatDice(room: Room, seat: PvpSeat) {
  if (room.openingPhase !== "wait") return;
  if (room.diceRolls[seat] != null) return;
  room.diceRolls[seat] = d6();
  if (room.diceRolls.host != null && room.diceRolls.guest != null) {
    finishOpeningDice(room);
    return;
  }
  if (room.battle) broadcastBattle(room);
}

function tryStart(room: Room) {
  if (room.battle) return;
  if (!room.host?.ready || !room.guest?.ready) return;
  if (!seatOnline(room.host) || !seatOnline(room.guest)) {
    dissolveMatchRequeue(room, "Соперник офлайн — ищем снова");
    return;
  }
  try {
    // Жребий мгновенно и без оверлея: иначе один уже ходит, у второго
    // навечно трясутся кубики (пакет reveal/done не дошёл).
    // Стол собираем после кубика, чтобы первый ход совпал со счётчиком и маной.
    let hostRoll = d6();
    let guestRoll = d6();
    for (let i = 0; i < 24 && hostRoll === guestRoll; i++) {
      hostRoll = d6();
      guestRoll = d6();
    }
    if (hostRoll === guestRoll) {
      hostRoll = 6;
      guestRoll = 1;
    }
    const dice: OpeningDice = {
      host: hostRoll,
      guest: guestRoll,
      first: hostRoll > guestRoll ? "host" : "guest",
    };
    const hostSave = refreshSeatFromSave(room.host);
    const guestSave = refreshSeatFromSave(room.guest);
    if (!hostSave.ok || !guestSave.ok) {
      dissolveMatchRequeue(
        room,
        !hostSave.ok ? hostSave.error : guestSave.error,
      );
      return;
    }
    const started = startPvpBattle({
      host: battleSeat(room.host),
      guest: battleSeat(room.guest),
      dice,
    });
    room.diceRolls = { host: hostRoll, guest: guestRoll };
    room.openingDice = dice;
    room.battle = started.state;
    room.openingPhase = "done";
    room.endedSent = false;
    room.finishedAt = null;
    room.timeouts = { host: 0, guest: 0 };
    room.endReason = null;
    room.openingLockedUntil = null;
    room.turnEndsAt = null;
    clearOpeningPulse(room);
    {
      const zoneRaw =
        warZoneSchoolLookup && room.code.startsWith("W")
          ? warZoneSchoolLookup(room.code)
          : null;
      const zone = (zoneRaw || null) as Faction | null;
      const zoneLine = zone
        ? `Земля зоны войны («${zone}»): чужакам мана этой школы не капает.`
        : null;
      room.battle = {
        ...room.battle,
        ...(zone
          ? { rules: { ...(room.battle.rules ?? {}), zoneSchool: zone } }
          : {}),
        log: [
          `Лимит хода: ${PVP_TURN_SEC}с · ${PVP_MAX_TIMEOUTS} пропусков = поражение`,
          ...(zoneLine ? [zoneLine] : []),
          ...(room.battle.log ?? []),
        ].slice(0, 16),
      };
    }
    broadcastBattle(room);
    // Повтор через 0.5с и 1.5с — если первый battle проглотили.
    const code = room.code;
    for (const ms of [500, 1500]) {
      setTimeout(() => {
        const r = rooms.get(code);
        if (!r?.battle || r.openingPhase !== "done" || winnerSeat(r.battle)) {
          return;
        }
        broadcastBattle(r);
      }, ms);
    }
    scheduleTurnTimer(room);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Не удалось начать бой";
    dissolveMatchRequeue(room, message);
  }
}

function seatOf(room: Room, ws: WebSocket): PvpSeat | null {
  if (room.host?.ws === ws) return "host";
  if (room.guest?.ws === ws) return "guest";
  return null;
}

function detach(
  room: Room,
  seat: PvpSeat,
  reason: "leave" | "disconnect" = "leave",
) {
  const hadLiveBattle = Boolean(room.battle && !winnerSeat(room.battle));
  // Кубик / старт: уход ≠ победа сопернику (типичный баг «я в бою, она ещё ищет»).
  if (
    hadLiveBattle &&
    (room.openingPhase === "wait" || room.openingPhase === "reveal")
  ) {
    dissolveMatchRequeue(
      room,
      "Соперник не успел войти в бой — ищем снова",
    );
    return;
  }
  if (hadLiveBattle) {
    finishForfeit(room, seat, reason === "disconnect" ? "disconnect" : "leave");
  }

  const peer = seat === "host" ? room.guest : room.host;
  if (seat === "host") room.host = null;
  else room.guest = null;

  if (!room.battle) {
    if (room.host) room.host.ready = false;
    if (room.guest) room.guest.ready = false;
    if (seatOnline(peer)) {
      send(peer!.ws, {
        type: "peer_left",
        message: "Соперник вышел из комнаты",
      });
      broadcastLobby(room);
    }
  } else if (!hadLiveBattle && peer) {
    // Бой уже был окончен — просто уходим; peer сам выйдет с экрана результата
  }

  if (!room.host && !room.guest) {
    clearTurnTimer(room);
    clearOpeningPulse(room);
    rooms.delete(room.code);
  }
}

function getOrCreate(code: string): Room | null {
  let room = rooms.get(code);
  if (!room) {
    if (rooms.size >= MAX_ROOMS) return null;
    room = {
      code,
      host: null,
      guest: null,
      battle: null,
      createdAt: Date.now(),
      turnEndsAt: null,
      turnTimer: null,
      timeouts: { host: 0, guest: 0 },
      endReason: null,
      openingDice: null,
      diceRolls: { host: null, guest: null },
      openingPhase: "done",
      endedSent: false,
      finishedAt: null,
      openingLockedUntil: null,
      openingPulse: null,
      openingOfflineStrikes: 0,
      battleSeq: 0,
      lastFx: null,
      turnPausedForReconnect: false,
      pausedTurnLeftMs: null,
      pausedAt: null,
      turnPauseCount: 0,
      turnPauseUsedMs: 0,
      seenActions: { host: [], guest: [] },
    };
    rooms.set(code, room);
  }
  return room;
}

function gcRooms() {
  for (const [code, room] of rooms) {
    try {
      gcRoom(code, room);
    } catch (e) {
      pvpFail("GC_ROOM", {
        room: code,
        err: e instanceof Error ? e.message : String(e),
      });
    }
  }
}

function gcRoom(code: string, room: Room) {
  const now = Date.now();
  // Просроченный офлайн в лобби → окончательно освобождаем место
  if (!room.battle) {
    for (const seat of ["host", "guest"] as const) {
      const p = seat === "host" ? room.host : room.guest;
      if (
        p &&
        !p.online &&
        p.disconnectedAt != null &&
        now - p.disconnectedAt > LOBBY_RECONNECT_MS
      ) {
        detach(room, seat, "disconnect");
      }
    }
    if (!rooms.has(code)) return;
  } else if (!winnerSeat(room.battle)) {
    // Бой: слишком долго без связи → поражение тому, кто пропал раньше.
    const timedOut: { seat: PvpSeat; at: number }[] = [];
    for (const seat of ["host", "guest"] as const) {
      const p = seat === "host" ? room.host : room.guest;
      if (
        p &&
        !p.online &&
        p.disconnectedAt != null &&
        now - p.disconnectedAt > BATTLE_RECONNECT_MS
      ) {
        timedOut.push({ seat, at: p.disconnectedAt });
      }
    }
    if (timedOut.length) {
      timedOut.sort((a, b) => a.at - b.at);
      const first = timedOut[0]!;
      pvpFail("BATTLE_RECONNECT_TIMEOUT", {
        room: code,
        seat: first.seat,
        ms: now - first.at,
      });
      finishForfeit(room, first.seat, "disconnect");
    } else if (
      room.turnPausedForReconnect &&
      room.pausedAt != null &&
      room.turnPauseUsedMs + (now - room.pausedAt) >= BATTLE_RECONNECT_MS
    ) {
      // Лимит пауз на этот ход исчерпан — таймер идёт дальше, ход сгорит сам.
      pvpFail("TURN_PAUSE_BUDGET", { room: code });
      resumePausedTurn(room);
      resendBattle(room);
    }
    if (!rooms.has(code)) return;
  } else if (room.battle && winnerSeat(room.battle)) {
    // Завершённый бой: не ждём 2ч — через 3 мин после победителя убираем из RAM.
    const finishedAt = room.finishedAt ?? room.createdAt;
    if (now - finishedAt < FINISHED_ROOM_TTL_MS) return;
    clearTurnTimer(room);
    clearOpeningPulse(room);
    for (const seat of ["host", "guest"] as const) {
      const p = seat === "host" ? room.host : room.guest;
      if (!p) continue;
      if (socketRoom.get(p.ws) === code) bindSocketRoom(p.ws, null);
    }
    rooms.delete(code);
    console.warn(
      `[pvp:GC] reason=finished_ttl room=${code} ageMs=${now - finishedAt} roomsLeft=${rooms.size}`,
    );
    return;
  }

  const alive = seatOnline(room.host) || seatOnline(room.guest);
  const waitingReconnect =
    (room.host && !room.host.online) || (room.guest && !room.guest.online);
  if (!alive && !waitingReconnect && now - room.createdAt > 60_000) {
    clearTurnTimer(room);
    clearOpeningPulse(room);
    rooms.delete(code);
    return;
  }
  if (now - room.createdAt > ROOM_TTL_MS) {
    clearTurnTimer(room);
    clearOpeningPulse(room);
    rooms.delete(code);
  }
}

setInterval(gcRooms, 5_000).unref?.();

export function getPvpLiveStats(): {
  rooms: number;
  players: number;
  inBattle: number;
  inLobby: number;
  inQueue: number;
} {
  pruneQueue();
  let roomsN = 0;
  let inBattle = 0;
  let inLobby = 0;
  for (const room of rooms.values()) {
    roomsN += 1;
    const n = (room.host ? 1 : 0) + (room.guest ? 1 : 0);
    if (room.battle && !room.endReason) inBattle += n;
    else inLobby += n;
  }
  return {
    rooms: roomsN,
    players: inBattle + inLobby + matchQueue.length,
    inBattle,
    inLobby,
    inQueue: matchQueue.length,
  };
}

export function attachPvp(
  authLookup: AuthLookup,
  opts: AttachPvpOpts = {},
): WebSocketServer {
  warZoneSchoolLookup = opts.warZoneSchool ?? null;
  profileLookup = opts.profileLookup ?? null;
  onWarPvpEnded = opts.onWarPvpEnded ?? null;
  // noServer: два WS на одном HTTP иначе бьются (чат ловил 400, PvP жил).
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_MSG_BYTES,
  });

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    const connId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ip =
      String(req.headers["cf-connecting-ip"] || "").trim() ||
      String(req.headers["x-real-ip"] || "").trim() ||
      String(req.headers["x-forwarded-for"] || "")
        .split(",")[0]
        .trim() ||
      req.socket.remoteAddress ||
      "unknown";
    const connRl = rateLimit(`pvp-conn:${ip}`, 40, 60_000);
    if (!connRl.ok) {
      send(ws, { type: "error", message: "Слишком много подключений к PvP" });
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      return;
    }

    // Heartbeat: мёртвый прокси/вкладка — terminate → softDisconnect, не «вечный» онлайн.
    const sock = ws as WebSocket & { isAlive?: boolean };
    sock.isAlive = true;
    sock.on("pong", () => {
      sock.isAlive = true;
    });

    /** Токен из ?token= — запасной канал, если join-пакет потерялся. */
    let queryUser: { id: string; login: string } | null = null;
    try {
      const u = new URL(req.url || "/", "http://localhost");
      const qTok = String(u.searchParams.get("token") || "").trim();
      if (qTok) queryUser = authLookup(qTok);
    } catch {
      /* ignore */
    }

    const resolveUser = (rawToken: unknown) => {
      const t = String(rawToken || "").trim();
      if (t) {
        const u = authLookup(t);
        if (u) return u;
      }
      return queryUser;
    };

    // Сразу подтверждаем канал — иначе клиент может сидеть на «пустом» WS-прокси.
    send(ws, { type: "hello", ok: true });

    const leaveCurrentRoom = (reason: "leave" | "disconnect") => {
      const code = socketRoom.get(ws) ?? null;
      if (!code) return;
      const room = rooms.get(code);
      if (!room) {
        bindSocketRoom(ws, null);
        return;
      }
      const seat = seatOf(room, ws);
      if (!seat) {
        bindSocketRoom(ws, null);
        return;
      }
      // Обрыв сети (звонок/свёртка) — не сдаём сразу ни в лобби, ни в бою.
      if (
        reason === "disconnect" &&
        (!room.battle || !winnerSeat(room.battle))
      ) {
        softDisconnectSeat(room, seat, ws);
        return;
      }
      bindSocketRoom(ws, null);
      detach(room, seat, reason);
    };

    const onMessage = (raw: unknown) => {
      if (typeof raw !== "string" && !Buffer.isBuffer(raw)) {
        send(ws, { type: "error", message: "Битый пакет" });
        return;
      }
      const text = String(raw);
      if (text.length > MAX_MSG_BYTES) {
        send(ws, { type: "error", message: "Слишком большой пакет" });
        return;
      }

      let msg: PvpClientMsg;
      try {
        msg = JSON.parse(text) as PvpClientMsg;
      } catch {
        send(ws, { type: "error", message: "Битый пакет" });
        return;
      }
      if (!msg || typeof msg !== "object") {
        send(ws, { type: "error", message: "Битый пакет" });
        return;
      }

      // sync/roll_dice/ping/rejoin не режем — иначе жеребьёвка/возврат ломаются.
      const skipRl =
        msg.type === "sync" ||
        msg.type === "roll_dice" ||
        msg.type === "ping" ||
        msg.type === "rejoin";
      if (!skipRl) {
        const rl = rateLimit(`ws:${connId}`, 40, 5_000);
        if (!rl.ok) {
          send(ws, { type: "error", message: "Слишком много сообщений" });
          return;
        }
      }

      if (msg.type === "ping") {
        send(ws, { type: "pong", t: msg.t });
        return;
      }

      if (msg.type === "rejoin") {
        const user = resolveUser(msg.token);
        if (!user) {
          send(ws, {
            type: "error",
            message: "Нужен вход — выйди и войди в аккаунт снова",
          });
          return;
        }
        const code = String(msg.code || "")
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "")
          .slice(0, 8);
        if (code.length < 3) {
          send(ws, { type: "error", message: "Код комнаты слишком короткий" });
          return;
        }
        const room = rooms.get(code) ?? null;
        if (!room || !room.battle) {
          send(ws, {
            type: "error",
            message: "Бой уже закончился или комната не найдена",
          });
          return;
        }
        const reclaimSeat: PvpSeat | null =
          room.host?.userId === user.id
            ? "host"
            : room.guest?.userId === user.id
              ? "guest"
              : null;
        if (!reclaimSeat) {
          send(ws, {
            type: "error",
            message: "Это не твой бой — зайди своим аккаунтом",
          });
          return;
        }
        // Повторный rejoin тем же сокетом в ту же комнату ≠ уход (иначе forfeit своего же боя).
        if (socketRoom.get(ws) !== code) leaveCurrentRoom("leave");
        removeFromQueue(ws);
        const old = reclaimSeat === "host" ? room.host! : room.guest!;
        if (old.ws !== ws && isWsOpen(old.ws)) {
          try {
            send(old.ws, {
              type: "error",
              message: "Вход с другого окна — этот канал закрыт",
            });
          } catch {
            /* ignore */
          }
          try {
            old.ws.close();
          } catch {
            /* ignore */
          }
        }
        old.ws = ws;
        old.online = true;
        old.disconnectedAt = null;
        const wasNotified = Boolean(old.offlineNotified);
        old.offlineNotified = false;
        bindSocketRoom(ws, code);
        // Пауза — только за отсутствие активного; возврат пассивного её не снимает.
        if (isSeatTurn(room.battle, reclaimSeat)) resumePausedTurn(room);
        // Без fx: свежая вкладка иначе проиграет прошлый выстрел поверх уже применённого стола.
        send(ws, battlePayload(room, reclaimSeat, { includeFx: false }));
        if (winnerSeat(room.battle) && !room.endedSent) {
          const win = winnerSeat(room.battle)!;
          send(ws, endMessage(reclaimSeat, win, room.endReason ?? "combat"));
          room.endedSent = true;
          notifyWarPvpEnded(room, win);
        }
        const peer = reclaimSeat === "host" ? room.guest : room.host;
        if (peer && isWsOpen(peer.ws)) {
          if (wasNotified) {
            send(peer.ws, {
              type: "error",
              message: "Соперник вернулся в бой",
            });
          }
          const peerSeat: PvpSeat =
            reclaimSeat === "host" ? "guest" : "host";
          send(peer.ws, battlePayload(room, peerSeat, { includeFx: false }));
        }
        return;
      }

      if (msg.type === "cancel_queue") {
        removeFromQueue(ws);
        send(ws, { type: "queue_cancelled" });
        return;
      }

      if (msg.type === "queue") {
        const user = resolveUser(msg.token);
        if (!user) {
          console.warn("[pvp] queue auth fail ip=", ip);
          send(ws, {
            type: "error",
            message: "Нужен вход — выйди и войди в аккаунт снова",
          });
          return;
        }
        const qRl = rateLimit(`ws-queue:${user.id}`, 20, 60_000);
        if (!qRl.ok) {
          send(ws, { type: "error", message: "Слишком много поисков" });
          return;
        }
        const saved = loadoutForUser(user.id);
        if (!saved.ok) {
          send(ws, { type: "error", message: saved.error });
          return;
        }
        const name =
          sanitizeDisplayName(msg.name) ||
          sanitizeDisplayName(saved.profile.displayName) ||
          sanitizeDisplayName(user.login) ||
          "Игрок";
        if (name.length < 2) {
          send(ws, { type: "error", message: "Короткое имя" });
          return;
        }

        // Выйти из комнаты/старой очереди
        leaveCurrentRoom("leave");
        removeFromQueue(ws);
        removeUserFromQueue(user.id);

        const entry: QueueEntry = {
          ws,
          userId: user.id,
          name,
          heroId: saved.loadout.heroId,
          deck: saved.loadout.deck,
          level: saved.loadout.level,
          skills: saved.loadout.skills,
          cardUpgrades: saved.loadout.cardUpgrades,
          ready: false,
          queuedAt: Date.now(),
        };
        matchQueue.push(entry);
        const band = pvpQueueBand(entry.level, 0);
        send(ws, {
          type: "queued",
          levelMin: band.levelMin,
          levelMax: band.levelMax,
          delta: band.delta,
          waiting: 0,
        });
        tryMatchQueue(entry);
        return;
      }

      if (msg.type === "join") {
        const user = resolveUser(msg.token);
        if (!user) {
          console.warn("[pvp] join auth fail ip=", ip, "mode=", msg.mode);
          send(ws, {
            type: "error",
            message: "Нужен вход — выйди и войди в аккаунт снова",
          });
          return;
        }
        const joinRl = rateLimit(`ws-join:${user.id}`, 30, 60_000);
        if (!joinRl.ok) {
          send(ws, {
            type: "error",
            message: "Слишком много входов в комнаты",
          });
          return;
        }
        const mode = msg.mode === "create" ? "create" : "join";
        const name =
          sanitizeDisplayName(msg.name) ||
          sanitizeDisplayName(user.login) ||
          "Игрок";
        if (name.length < 2) {
          send(ws, { type: "error", message: "Короткое имя" });
          return;
        }

        removeFromQueue(ws);
        leaveCurrentRoom("leave");

        let code: string;
        let room: Room | null;
        if (mode === "create") {
          code = randomMatchCode();
          let guard = 0;
          while (rooms.has(code) && guard < 40) {
            code = randomMatchCode();
            guard++;
          }
          room = getOrCreate(code);
          if (!room) {
            send(ws, {
              type: "error",
              message: "Сервер переполнен, попробуй позже",
            });
            return;
          }
        } else {
          code = String(msg.code || "")
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, "")
            .slice(0, 8);
          if (code.length < 3) {
            send(ws, {
              type: "error",
              message: "Код комнаты слишком короткий",
            });
            return;
          }
          room = rooms.get(code) ?? null;
          if (!room) {
            console.warn(
              "[pvp] join miss code=",
              code,
              "rooms=",
              rooms.size,
              "ip=",
              ip,
            );
            send(ws, {
              type: "error",
              message:
                "Комната не найдена. Хост пусть заново нажмёт «Создать комнату» и пришлёт новый код.",
            });
            return;
          }
        }

        const reclaimSeatOf = (): PvpSeat | null =>
          room!.host?.userId === user.id
            ? "host"
            : room!.guest?.userId === user.id
              ? "guest"
              : null;

        /** Новое окно забирает место — старый сокет гасим, не «уже в бою». */
        const takeSeatSocket = (old: SeatPlayer) => {
          if (old.ws !== ws && isWsOpen(old.ws)) {
            try {
              send(old.ws, {
                type: "error",
                message: "Вход с другого окна — этот канал закрыт",
              });
            } catch {
              /* ignore */
            }
            try {
              old.ws.close();
            } catch {
              /* ignore */
            }
          }
          old.ws = ws;
          old.online = true;
          old.disconnectedAt = null;
        };

        // Возврат в свой бой после звонка/свёртки.
        if (room.battle && !winnerSeat(room.battle)) {
          const reclaimSeat = reclaimSeatOf();
          if (!reclaimSeat) {
            send(ws, { type: "error", message: "Бой в этой комнате уже идёт" });
            return;
          }
          const old = reclaimSeat === "host" ? room.host! : room.guest!;
          const wasNotified = Boolean(old.offlineNotified);
          old.offlineNotified = false;
          takeSeatSocket(old);
          bindSocketRoom(ws, code);
          if (isSeatTurn(room.battle, reclaimSeat)) resumePausedTurn(room);
          send(ws, battlePayload(room, reclaimSeat, { includeFx: false }));
          const peer = reclaimSeat === "host" ? room.guest : room.host;
          if (peer && isWsOpen(peer.ws)) {
            if (wasNotified) {
              send(peer.ws, {
                type: "error",
                message: "Соперник вернулся в бой",
              });
            }
            const peerSeat: PvpSeat =
              reclaimSeat === "host" ? "guest" : "host";
            send(peer.ws, battlePayload(room, peerSeat, { includeFx: false }));
          }
          return;
        }
        // Оконченный бой: свой игрок получает финал (не сносим комнату).
        // Чужой / реванш — только после очистки мест.
        if (room.battle && winnerSeat(room.battle)) {
          const reclaimSeat = reclaimSeatOf();
          if (reclaimSeat) {
            const old = reclaimSeat === "host" ? room.host! : room.guest!;
            takeSeatSocket(old);
            bindSocketRoom(ws, code);
            send(ws, battlePayload(room, reclaimSeat));
            if (!room.endedSent) {
              const win = winnerSeat(room.battle)!;
              send(
                ws,
                endMessage(reclaimSeat, win, room.endReason ?? "combat"),
              );
              room.endedSent = true;
              notifyWarPvpEnded(room, win);
            }
            return;
          }
          clearTurnTimer(room);
          room.battle = null;
          room.host = null;
          room.guest = null;
          room.timeouts = { host: 0, guest: 0 };
          room.endReason = null;
          room.endedSent = false;
          room.finishedAt = null;
          room.warResolved = false;
          room.turnPausedForReconnect = false;
          room.pausedTurnLeftMs = null;
          room.pausedAt = null;
        }

        const saved = loadoutForUser(user.id);
        if (!saved.ok) {
          if (mode === "create" && room && !room.host && !room.guest) {
            rooms.delete(code);
          }
          send(ws, { type: "error", message: saved.error });
          return;
        }

        const player = makeSeat({
          ws,
          userId: user.id,
          name,
          heroId: saved.loadout.heroId,
          deck: saved.loadout.deck,
          level: saved.loadout.level,
          skills: saved.loadout.skills,
          cardUpgrades: saved.loadout.cardUpgrades,
          ready: false,
        });

        // Вернулся после сворачивания — забираем своё место по userId.
        if (room.host && room.host.userId === user.id) {
          takeSeatSocket(room.host);
          room.host = { ...player, ws, online: true, disconnectedAt: null };
        } else if (room.guest && room.guest.userId === user.id) {
          takeSeatSocket(room.guest);
          room.guest = { ...player, ws, online: true, disconnectedAt: null };
        } else if (!room.host) {
          room.host = player;
        } else if (!room.guest) {
          room.guest = player;
        } else {
          send(ws, { type: "error", message: "Комната заполнена" });
          return;
        }
        bindSocketRoom(ws, code);
        broadcastLobby(room);
        return;
      }

      const joinedCode = socketRoom.get(ws) ?? null;
      if (!joinedCode) {
        send(ws, { type: "error", message: "Сначала войди в комнату" });
        return;
      }
      const room = rooms.get(joinedCode);
      if (!room) {
        bindSocketRoom(ws, null);
        send(ws, { type: "error", message: "Комната исчезла" });
        return;
      }
      const seat = seatOf(room, ws);
      if (!seat) {
        bindSocketRoom(ws, null);
        send(ws, { type: "error", message: "Ты не в комнате" });
        return;
      }
      const me = seat === "host" ? room.host! : room.guest!;

      if (msg.type === "leave") {
        leaveCurrentRoom("leave");
        return;
      }

      if (msg.type === "ready") {
        if (room.battle) {
          send(ws, { type: "error", message: "Бой уже начат" });
          return;
        }
        me.ready = true;
        broadcastLobby(room);
        tryStart(room);
        return;
      }

      if (msg.type === "roll_dice") {
        if (!room.battle) {
          send(ws, { type: "error", message: "Бой ещё не начат" });
          return;
        }
        rollSeatDice(room, seat);
        return;
      }

      if (msg.type === "sync") {
        if (!room.battle) {
          send(ws, lobbyPayload(room, seat));
          return;
        }
        // Без FX: иначе догон-sync через 400ms заново тычет тот же выстрел
        // и клиент срывает летящую стрелу.
        send(ws, battlePayload(room, seat, { includeFx: false }));
        return;
      }

      if (msg.type === "action") {
        if (!room.battle) {
          send(ws, { type: "error", message: "Бой ещё не начат" });
          return;
        }
        // Отказ в ходе стол не меняет: правду шлём только автору, без seq++
        // (лишний seq у соперника рвал fx и догон-пакеты broadcastBattleSoon).
        const rejectToActor = (message: string) => {
          send(ws, battlePayload(room, seat, { includeFx: false }));
          send(ws, { type: "error", message });
        };
        if (room.battle.winner) {
          rejectToActor("Бой уже окончен");
          return;
        }
        unlockOpeningIfDue(room);
        const action = msg.action as PvpAction;
        const actionId = String(
          (msg as { actionId?: unknown }).actionId || "",
        ).slice(0, 64);
        if (actionId) {
          if (!room.seenActions) room.seenActions = { host: [], guest: [] };
          const seen = room.seenActions[seat];
          if (seen.includes(actionId)) {
            send(ws, battlePayload(room, seat, { includeFx: false }));
            return;
          }
          seen.push(actionId);
          if (seen.length > SEEN_ACTIONS_CAP) {
            seen.splice(0, seen.length - SEEN_ACTIONS_CAP);
          }
        }
        if (room.openingPhase !== "done") {
          rejectToActor("Сначала бросьте кубики");
          return;
        }
        if (!isSeatTurn(room.battle, seat)) {
          pvpFail("ACTION_OUT_OF_TURN", {
            room: room.code,
            seat,
            active: room.battle.active,
            kind:
              action && typeof action === "object" && "kind" in action
                ? (action as { kind?: string }).kind
                : "?",
          });
          // Клиент мог успеть применить ход локально — вернём правду со стола.
          rejectToActor("Сейчас ход соперника");
          return;
        }
        try {
          const beforeActive = room.battle.active;
          const beforeTurn = room.battle.turn;
          const kind =
            action && typeof action === "object" && "kind" in action
              ? String((action as { kind?: string }).kind)
              : "?";
          const before = room.battle;
          const actorView = viewForSeat(before, seat);
          let actorFx: BattleFx | null = null;
          try {
            actorFx = fxForPvpAction(actorView, action);
          } catch {
            actorFx = null;
          }
          const after = applySeatAction(before, seat, action);
          if (after === before || boardKey(after) === boardKey(before)) {
            // Невалидный ход: движок вернул тот же стол (максимум строка в логе).
            // Не бампим seq и не шлём сопернику fx несостоявшегося удара.
            const hint =
              after.log?.[0] && after.log[0] !== before.log?.[0]
                ? after.log[0]
                : "Ход не принят — стол обновлён";
            console.warn(
              `[pvp:OK] code=ACTION_NOOP room=${room.code} seat=${seat} kind=${kind}`,
            );
            rejectToActor(hint);
            return;
          }
          // endTurn обязан сменить активного. Иначе — откат, без seq++ сопернику.
          if (kind === "endTurn" && after.active === beforeActive) {
            pvpFail("ENDTURN_NOOP", {
              room: room.code,
              seat,
              active: beforeActive,
              turn: beforeTurn,
              pvpFirst: after.pvpFirst,
            });
            rejectToActor("Ход не передался — попробуй ещё раз");
            return;
          }
          room.battle = after;
          // seq ещё не ++ — broadcastBattle поднимет; пишем provisional seq+1
          const nextSeq = room.battleSeq + 1;
          room.lastFx = {
            seq: nextSeq,
            host: seat === "host" ? actorFx : actorFx ? flipBattleFx(actorFx) : null,
            guest:
              seat === "guest" ? actorFx : actorFx ? flipBattleFx(actorFx) : null,
          };
          const changed =
            room.battle.active !== beforeActive ||
            room.battle.turn !== beforeTurn ||
            room.battle !== before;
          console.warn(
            `[pvp:OK] code=ACTION room=${room.code} seat=${seat} kind=${kind} ${beforeActive}/${beforeTurn}->${room.battle.active}/${room.battle.turn} changed=${changed}`,
          );
          if (winnerSeat(room.battle)) {
            room.endReason = "combat";
            clearTurnTimer(room);
            broadcastBattle(room);
            return;
          }
          if (
            room.battle.active !== beforeActive ||
            room.battle.turn !== beforeTurn
          ) {
            scheduleTurnTimer(room);
          }
          broadcastBattle(room);
          broadcastBattleSoon(room, 300);
          broadcastBattleSoon(room, 900);
        } catch (e) {
          rejectToActor(e instanceof Error ? e.message : "Ход отклонён");
        }
      }
    };

    ws.on("message", (raw) => {
      try {
        onMessage(raw);
      } catch (e) {
        pvpFail("WS_HANDLER", {
          err: e instanceof Error ? e.message : String(e),
        });
        send(ws, { type: "error", message: "Ошибка сервера — стол обновлён" });
        const code = socketRoom.get(ws);
        const room = code ? rooms.get(code) : undefined;
        const seat = room ? seatOf(room, ws) : null;
        if (room?.battle && seat) {
          try {
            send(ws, battlePayload(room, seat, { includeFx: false }));
          } catch {
            /* ignore */
          }
        }
      }
    });

    ws.on("error", () => {
      /* не роняем процесс */
    });

    ws.on("close", () => {
      removeFromQueue(ws);
      leaveCurrentRoom("disconnect");
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as WebSocket & { isAlive?: boolean };
      if (sock.isAlive === false) {
        try {
          sock.terminate();
        } catch {
          /* ignore */
        }
        continue;
      }
      sock.isAlive = false;
      try {
        sock.ping();
      } catch {
        /* ignore */
      }
    }
  }, 10_000);
  wss.on("close", () => clearInterval(heartbeat));

  console.log(
    "[orakul] PvP WebSocket /ws/pvp (secured + turn timer + matchmaking + heartbeat)",
  );
  return wss;
}
