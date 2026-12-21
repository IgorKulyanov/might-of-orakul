import http from "node:http";
import { logAdminKeyHint } from "./admin.js";
import {
  app,
  PORT,
  findByToken,
  forceUsersBackup,
  getLiveDb,
  hydrateUsersFromRemote,
  markDormantUsers,
  persistLiveDb,
  pruneEmptyShellAccounts,
  tickFactionWarDaily,
  withDb,
} from "./index.js";
import {
  warResolveFromPvpRoom,
  warZoneSchoolForPvpCode,
} from "./factionWar.js";
import { attachLobbyChat, pruneChatLog } from "./lobbyChat.ts";
import { startPvpCanaryWatchdog } from "./pvpCanary.ts";
import { attachPvp } from "./pvpRooms.ts";

logAdminKeyHint();

/** Не роняем процесс из‑за одной кривой комнаты / промиса. */
process.on("uncaughtException", (err) => {
  console.error("[orakul] uncaughtException (живём дальше):", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[orakul] unhandledRejection:", reason);
});

await hydrateUsersFromRemote();
try {
  pruneEmptyShellAccounts();
} catch (e) {
  console.error("[orakul] prune empty on boot:", e);
}

const server = http.createServer(app);
server.keepAliveTimeout = 65_000;
server.headersTimeout = 70_000;
server.requestTimeout = 120_000;
server.maxHeadersCount = 50;

const authUser = (token: string) => {
  try {
    const db = getLiveDb();
    const u = findByToken(db, token);
    if (!u) return null;
    return {
      id: u.id,
      login: u.login,
      displayName: u.displayName ?? null,
    };
  } catch (e) {
    console.error("[orakul] authLookup fail:", e);
    return null;
  }
};

const wssPvp = attachPvp(
  (token) => {
    const u = authUser(token);
    if (!u) return null;
    return { id: u.id, login: u.login };
  },
  {
    warZoneSchool: (code) => {
      try {
        return warZoneSchoolForPvpCode(getLiveDb(), code);
      } catch (e) {
        console.error("[orakul] warZoneSchool lookup:", e);
        return null;
      }
    },
    profileLookup: (userId) => {
      try {
        const db = getLiveDb();
        const u = db.users.find((x: { id: string }) => x.id === userId);
        if (!u) return null;
        return {
          owned: u.owned ?? null,
          displayName: u.displayName ?? null,
          login: u.login,
        };
      } catch (e) {
        console.error("[orakul] pvp profileLookup:", e);
        return null;
      }
    },
    onWarPvpEnded: (pvpCode, winnerSeat, hostUserId, guestUserId) => {
      void withDb((db) => {
        const out = warResolveFromPvpRoom(
          db,
          pvpCode,
          winnerSeat,
          hostUserId,
          guestUserId,
        );
        if (out?.error) {
          console.warn("[orakul] war pvp resolve error:", out.error, pvpCode);
          return out;
        }
        if (out?.ok === false) {
          console.warn("[orakul] war pvp resolve:", out.reason, pvpCode);
          return out;
        }
        if (out?.ok && !out.already) persistLiveDb();
        return out;
      }).catch((e) => {
        console.error("[orakul] war pvp resolve fail:", e);
      });
    },
  },
);

const wssChat = attachLobbyChat(authUser);

server.on("upgrade", (req, socket, head) => {
  try {
    const pathname = new URL(req.url || "/", "http://localhost").pathname;
    if (pathname === "/ws/pvp") {
      wssPvp.handleUpgrade(req, socket, head, (ws) => {
        wssPvp.emit("connection", ws, req);
      });
      return;
    }
    if (pathname === "/ws/chat") {
      wssChat.handleUpgrade(req, socket, head, (ws) => {
        wssChat.emit("connection", ws, req);
      });
      return;
    }
  } catch (e) {
    console.error("[orakul] ws upgrade:", e);
  }
  socket.destroy();
});

function tryListen(retriesLeft: number) {
  const onErr = (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE" && retriesLeft > 0) {
      console.warn(
        `[orakul] порт ${PORT} занят, повтор через 2с (осталось ${retriesLeft})`,
      );
      try {
        server.close();
      } catch {
        /* ignore */
      }
      setTimeout(() => tryListen(retriesLeft - 1), 2000);
      return;
    }
    console.error("[orakul] listen fail:", err);
  };
  server.removeAllListeners("error");
  server.on("error", onErr);
  if (server.listening) {
    server.close(() => {
      server.listen(PORT, "0.0.0.0", onListening);
    });
    return;
  }
  server.listen(PORT, "0.0.0.0", onListening);
}

function onListening() {
  console.log(`Orakul API http://127.0.0.1:${PORT} (и по Wi‑Fi на :${PORT})`);
  console.log(`Orakul PvP ws://127.0.0.1:${PORT}/ws/pvp`);
  console.log(`Orakul Chat ws://127.0.0.1:${PORT}/ws/chat`);
  try {
    startPvpCanaryWatchdog(45_000);
  } catch (e) {
    console.error("[pvp:FAIL] code=WATCHDOG_BOOT", e);
  }
}

tryListen(5);

/** Пульс БД + спящие аккаунты + подчистка чата. */
setInterval(() => {
  try {
    getLiveDb();
  } catch (e) {
    console.error("[orakul] db pulse fail:", e);
  }
}, 60_000).unref?.();

/** Суточное золото войны — без открытия карты игроком. */
setInterval(() => {
  try {
    const db = getLiveDb();
    if (tickFactionWarDaily(db)) persistLiveDb();
  } catch (e) {
    console.error("[orakul] war daily tick fail:", e);
  }
}, 60_000).unref?.();

setInterval(() => {
  try {
    markDormantUsers();
  } catch (e) {
    console.error("[orakul] dormant fail:", e);
  }
}, 6 * 60 * 60 * 1000).unref?.();

setInterval(() => {
  try {
    pruneEmptyShellAccounts();
  } catch (e) {
    console.error("[orakul] prune empty fail:", e);
  }
}, 6 * 60 * 60 * 1000).unref?.();

setInterval(() => {
  try {
    pruneChatLog();
  } catch (e) {
    console.error("[orakul] chat prune fail:", e);
  }
}, 24 * 60 * 60 * 1000).unref?.();

/** Часовой снимок users.json + Redis-зеркало. */
setInterval(() => {
  try {
    forceUsersBackup("hourly");
  } catch (e) {
    console.error("[orakul] hourly backup fail:", e);
  }
}, 60 * 60 * 1000).unref?.();

// Первый проход через минуту после старта
setTimeout(() => {
  try {
    markDormantUsers();
    pruneChatLog();
    forceUsersBackup("boot+1m");
  } catch {
    /* ignore */
  }
}, 60_000).unref?.();
