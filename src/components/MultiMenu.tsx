import { useEffect, useRef, useState, type CSSProperties } from "react";
import { apiMe } from "../game/api";
import { getCard } from "../game/cards";
import { PvpSocket } from "../game/pvpClient";
import {
  pvpQueueBand,
  type PvpSeat,
  type PvpServerMsg,
} from "../game/pvpProtocol";
import { getToken } from "../game/session";
import type { BattleState } from "../game/types";

const LOBBY_KEY = "orakul_pvp_lobby_code";

/** Локальные стили только экрана «Дуэль» — не зависят от App.css */
const DUEL_FONT = "'Cormorant SC', 'Palatino Linotype', serif";

const duelRootStyle: CSSProperties = {
  position: "relative",
  isolation: "isolate",
  boxSizing: "border-box",
  display: "flex",
  flexDirection: "column",
  height: "100dvh",
  maxHeight: "100dvh",
  overflow: "hidden",
  padding:
    "max(0.55rem, env(safe-area-inset-top, 0px)) max(0.65rem, env(safe-area-inset-right, 0px)) max(0.55rem, env(safe-area-inset-bottom, 0px)) max(0.65rem, env(safe-area-inset-left, 0px))",
  backgroundColor: "#120e0a",
  backgroundImage: 'url("/ui/duel-map-bg.webp")',
  backgroundSize: "cover",
  backgroundPosition: "center center",
  backgroundRepeat: "no-repeat",
  boxShadow: "inset 0 0 60px rgba(0, 0, 0, 0.7)",
  fontFamily: DUEL_FONT,
};

const duelBarStyle: CSSProperties = {
  position: "relative",
  zIndex: 2,
  flex: "0 0 auto",
  display: "grid",
  gridTemplateColumns: "1fr auto 1fr",
  alignItems: "center",
  gap: "0.35rem",
};

const duelBackBtnStyle: CSSProperties = {
  justifySelf: "start",
  fontFamily: DUEL_FONT,
  fontSize: "1rem",
  fontWeight: 700,
  color: "#f5e6c8",
  background: "transparent",
  border: "none",
  borderRadius: 0,
  padding: "0.35rem 0.15rem",
  textShadow: "0 2px 4px rgba(0, 0, 0, 0.9)",
  cursor: "pointer",
  boxShadow: "none",
  outline: "none",
};

const duelTitleStyle: CSSProperties = {
  margin: 0,
  justifySelf: "center",
  fontFamily: DUEL_FONT,
  fontSize: "1.55rem",
  fontWeight: 700,
  letterSpacing: "0.12em",
  color: "#f6e6c0",
  textShadow: "0 2px 4px rgba(0, 0, 0, 0.9)",
};

const duelBuildStyle: CSSProperties = {
  justifySelf: "end",
  fontFamily: DUEL_FONT,
  fontSize: "0.75rem",
  opacity: 0.5,
  color: "#f5e6c8",
};

const duelCenterStyle: CSSProperties = {
  position: "relative",
  zIndex: 2,
  flex: "1 1 auto",
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  alignItems: "center",
  minHeight: 0,
};

const duelStackStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "6px",
  width: "205px",
  maxWidth: "58vw",
  marginTop: "-135px",
  background: "transparent",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  boxShadow: "none",
  border: "none",
  outline: "none",
  borderRadius: 0,
  padding: 0,
};

const duelInkBase: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  fontFamily: DUEL_FONT,
  background: "transparent",
  border: "none",
  borderRadius: 0,
  boxShadow: "none",
  outline: "none",
  cursor: "pointer",
  transition: "transform 0.12s ease",
};

const duelFindStyle: CSSProperties = {
  ...duelInkBase,
  padding: "6px 0",
  fontSize: "22px",
  fontWeight: 700,
  letterSpacing: "0.5px",
  color: "#5e0b05",
  textShadow:
    "0 0 8px rgba(255, 200, 70, 0.95), 0 0 16px rgba(255, 140, 30, 0.8), 0 1px 1px rgba(255, 240, 200, 0.9)",
};

const duelTrainStyle: CSSProperties = {
  ...duelInkBase,
  padding: "4px 0",
  fontSize: "18px",
  fontWeight: 700,
  color: "#0a3d2c",
  textShadow:
    "0 0 8px rgba(80, 245, 190, 0.9), 0 0 16px rgba(30, 190, 140, 0.75), 0 1px 1px rgba(230, 255, 245, 0.9)",
};

const duelRoomDividerStyle: CSSProperties = {
  width: "140px",
  margin: "12px auto 8px",
  border: "none",
  borderTop: "1px solid rgba(75, 35, 120, 0.45)",
  boxShadow: "0 0 6px rgba(180, 110, 255, 0.6)",
};

const duelRoomBlockStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "5px",
  width: "100%",
  background: "transparent",
  border: "none",
  boxShadow: "none",
};

const duelCreateStyle: CSSProperties = {
  ...duelInkBase,
  padding: "4px 0",
  fontSize: "18px",
  fontWeight: 700,
  color: "#361059",
  textShadow:
    "0 0 8px rgba(215, 150, 255, 0.95), 0 0 16px rgba(165, 90, 255, 0.8), 0 1px 1px rgba(245, 230, 255, 0.9)",
};

const duelCodeRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  marginTop: "4px",
  width: "100%",
  boxSizing: "border-box",
  background: "transparent",
  border: "none",
  boxShadow: "none",
};

const duelCodeInputStyle: CSSProperties = {
  width: "115px",
  minWidth: 0,
  boxSizing: "border-box",
  padding: "4px 0",
  fontFamily: DUEL_FONT,
  fontSize: "13px",
  fontWeight: 700,
  letterSpacing: "1px",
  textTransform: "uppercase",
  textAlign: "center",
  color: "#280945",
  background: "transparent",
  border: "none",
  borderTop: "none",
  borderLeft: "none",
  borderRight: "none",
  borderBottom: "1.5px dashed #361059",
  borderRadius: 0,
  boxShadow: "none",
  outline: "none",
  textShadow: "0 0 6px rgba(230, 190, 255, 0.9)",
};

const duelSealStyle: CSSProperties = {
  flexShrink: 0,
  width: "62px",
  height: "62px",
  padding: 0,
  border: "none",
  background: "transparent",
  boxShadow: "none",
  outline: "none",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  opacity: 1,
};

function saveLobbyCode(code: string | null) {
  try {
    if (!code) sessionStorage.removeItem(LOBBY_KEY);
    else sessionStorage.setItem(LOBBY_KEY, code);
  } catch {
    /* ignore */
  }
}

function inviteUrl(roomCode: string): string {
  try {
    const u = new URL(window.location.href);
    u.search = "";
    u.hash = "";
    u.searchParams.set("pvp", roomCode);
    return u.toString();
  } catch {
    return roomCode;
  }
}

type Props = {
  playerLevel: number;
  heroId: string;
  displayName: string;
  deck: string[];
  oracleSkills?: (string | null)[];
  /** Код из ссылки ?pvp= */
  initialCode?: string;
  onBack: () => void;
  /** Бой с ботом уровня игрока ±1 */
  onFightBot: () => void;
  /** Перед созданием/входом в комнату (бан за побеги). */
  canStartPvp?: () => boolean;
  /** Живой PvP начался */
  onPvpStart: (ctx: {
    socket: PvpSocket;
    state: BattleState;
    youAre: PvpSeat;
    code: string;
    turnEndsAt: number | null;
    yourTimeouts: number;
    foeTimeouts: number;
    maxTimeouts: number;
    turnLimitSec: number;
    openingDice?: { you: number; foe: number; youFirst: boolean };
    openingLocked?: boolean;
    needRoll?: boolean;
    youRolled?: boolean;
    foeRolled?: boolean;
  }) => void;
};

export function MultiMenu({
  playerLevel,
  heroId,
  displayName,
  deck,
  oracleSkills,
  initialCode = "",
  onBack,
  onFightBot,
  canStartPvp,
  onPvpStart,
}: Props) {
  const [code, setCode] = useState(() =>
    (initialCode || "").trim().toUpperCase(),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyHint, setBusyHint] = useState<string | null>(null);
  const lobbyWaitRef = useRef<number | null>(null);
  const [searching, setSearching] = useState<{
    levelMin: number;
    levelMax: number;
    delta: number;
    waiting: number;
  } | null>(null);
  const searchingRef = useRef(searching);
  searchingRef.current = searching;
  const [lobby, setLobby] = useState<{
    code: string;
    youAre: PvpSeat;
    hostName: string | null;
    guestName: string | null;
    hostReady: boolean;
    guestReady: boolean;
    hostOnline: boolean;
    guestOnline: boolean;
  } | null>(null);
  const socketRef = useRef<PvpSocket | null>(null);
  const lobbyRef = useRef(lobby);
  lobbyRef.current = lobby;
  const reconnectingRef = useRef(false);
  const startedRef = useRef(false);
  const searchPulse = useRef(0);
  const [, setTick] = useState(0);

  const clearLobbyWait = () => {
    if (lobbyWaitRef.current != null) {
      window.clearTimeout(lobbyWaitRef.current);
      lobbyWaitRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearLobbyWait();
      // Тихий close: жёсткий leave() убивал комнату, пока хост кидал код в Telegram.
      socketRef.current?.leave({ silent: true });
      socketRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!searching) return;
    const id = window.setInterval(() => {
      searchPulse.current += 1;
      setTick((n) => n + 1);
    }, 900);
    return () => window.clearInterval(id);
  }, [searching]);

  const handleMsg = (msg: PvpServerMsg) => {
    if (msg.type === "error") {
      clearLobbyWait();
      setMessage(msg.message);
      setBusy(false);
      setBusyHint(null);
      // «ищем снова» — следом придёт queued, поиск не сбрасываем.
      if (/ищем снова/i.test(msg.message) && searchingRef.current) {
        return;
      }
      setSearching(null);
      return;
    }
    if (msg.type === "queued") {
      clearLobbyWait();
      setSearching({
        levelMin: msg.levelMin,
        levelMax: msg.levelMax,
        delta: msg.delta,
        waiting: msg.waiting ?? 0,
      });
      setBusy(false);
      setBusyHint(null);
      setMessage(null);
      setLobby(null);
      return;
    }
    if (msg.type === "queue_update") {
      setSearching((prev) =>
        prev
          ? {
              levelMin: msg.levelMin,
              levelMax: msg.levelMax,
              delta: msg.delta,
              waiting: msg.waiting,
            }
          : prev,
      );
      return;
    }
    if (msg.type === "queue_cancelled") {
      clearLobbyWait();
      setSearching(null);
      setBusy(false);
      setBusyHint(null);
      return;
    }
    if (msg.type === "lobby") {
      clearLobbyWait();
      reconnectingRef.current = false;
      setSearching(null);
      saveLobbyCode(msg.code);
      setLobby({
        code: msg.code,
        youAre: msg.youAre,
        hostName: msg.hostName,
        guestName: msg.guestName,
        hostReady: msg.hostReady,
        guestReady: msg.guestReady,
        hostOnline: msg.hostOnline !== false,
        guestOnline: msg.guestOnline !== false,
      });
      setBusy(false);
      setBusyHint(null);
      setMessage(null);
      return;
    }
    if (msg.type === "hello") {
      return;
    }
    if (msg.type === "peer_left") {
      setMessage(msg.message);
      setLobby((prev) =>
        prev
          ? {
              ...prev,
              guestName: prev.youAre === "host" ? null : prev.guestName,
              hostName: prev.youAre === "guest" ? null : prev.hostName,
              hostReady: false,
              guestReady: false,
            }
          : prev,
      );
      return;
    }
    if (msg.type === "battle" && !startedRef.current) {
      startedRef.current = true;
      setSearching(null);
      setLobby(null);
      setMessage(null);
      // Отдаём сокет в бой — иначе unmount MultiMenu вызовет leave() и оборвёт PvP.
      const sock = socketRef.current;
      socketRef.current = null;
      if (!sock) {
        setMessage("Бой найден, но связь оборвалась — зайди в поиск снова");
        startedRef.current = false;
        return;
      }
      onPvpStart({
        socket: sock,
        state: msg.state,
        youAre: msg.youAre,
        code: msg.code,
        turnEndsAt: msg.turnEndsAt,
        yourTimeouts: msg.yourTimeouts,
        foeTimeouts: msg.foeTimeouts,
        maxTimeouts: msg.maxTimeouts,
        turnLimitSec: msg.turnLimitSec,
        openingDice: msg.openingDice,
        openingLocked: msg.openingLocked,
        needRoll: msg.needRoll,
        youRolled: msg.youRolled,
        foeRolled: msg.foeRolled,
      });
    }
  };

  const pvpDeck = () => {
    const clean = deck.filter((id) => {
      try {
        getCard(id);
        return true;
      } catch {
        return false;
      }
    });
    return clean;
  };

  const assertSession = async (token: string) => {
    try {
      await apiMe(token);
      return true;
    } catch (e) {
      const status =
        e && typeof e === "object" && "status" in e
          ? Number((e as { status?: number }).status)
          : 0;
      setMessage(
        status === 401 || status === 403
          ? "Ты не на сервере — нажми «Выйти» и войди заново (иначе в комнату не пустит)"
          : "Нет связи с сервером — проверь интернет/VPN и зайди ещё раз",
      );
      return false;
    }
  };

  /** Без авто-восстановления сессий — только ручной вход по коду. */
  const rejoinLobby = async () => {
    reconnectingRef.current = false;
    saveLobbyCode(null);
    setLobby(null);
    setMessage("Связь оборвалась. Создай новую комнату или войди по коду.");
    setBusy(false);
    setBusyHint(null);
  };

  const ensureSocket = async (
    token: string,
    opts?: { silentReplace?: boolean },
  ) => {
    socketRef.current?.setDropHandler(null);
    socketRef.current?.leave(
      opts?.silentReplace ? { silent: true } : undefined,
    );
    const sock = new PvpSocket();
    socketRef.current = sock;
    sock.setDropHandler(() => {
      if (startedRef.current) {
        setMessage("Связь оборвалась. Обнови страницу.");
        return;
      }
      if (lobbyRef.current) {
        void rejoinLobby();
        return;
      }
      setMessage("Связь оборвалась. Обнови страницу.");
      setSearching(null);
      setBusy(false);
    });
    await sock.connect(token, handleMsg);
    return sock;
  };

  // Не авто-rejoin при фокусе — это возвращало в мёртвые/ломаные комнаты.

  const findOpponent = async () => {
    const token = getToken();
    if (!token) {
      setMessage("Нужен вход");
      return;
    }
    const liveDeck = pvpDeck();
    if (liveDeck.length < 4) {
      setMessage("Собери колоду в кабинете (минимум 4 карты)");
      return;
    }
    if (canStartPvp && !canStartPvp()) return;
    setBusy(true);
    setMessage(null);
    startedRef.current = false;
    // Сразу экран поиска — на телефоне иначе «тишина», пока сокет открывается.
    const band = pvpQueueBand(playerLevel, 0);
    setSearching({
      levelMin: band.levelMin,
      levelMax: band.levelMax,
      delta: band.delta,
      waiting: 0,
    });
    try {
      if (!(await assertSession(token))) {
        setBusy(false);
        setSearching(null);
        return;
      }
      const sock = await ensureSocket(token);
      sock.queue({
        token,
        heroId,
        deck: liveDeck,
        name: displayName,
        level: playerLevel,
        skills: oracleSkills,
      });
      setBusy(false);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Ошибка связи");
      setBusy(false);
      setSearching(null);
    }
  };

  const cancelSearch = () => {
    try {
      socketRef.current?.cancelQueue();
    } catch {
      /* ignore */
    }
    // Только закрыть сокет без leave-по-комнате: иначе если матч уже
    // случился, а UI ещё крутит поиск — сопернику засчитывают победу.
    try {
      socketRef.current?.leave({ silent: true });
    } catch {
      /* ignore */
    }
    socketRef.current = null;
    setSearching(null);
    setBusy(false);
    setMessage(null);
  };

  const enterRoom = async (mode: "create" | "join", roomCode = "") => {
    const token = getToken();
    if (!token) {
      setMessage("Нужен вход");
      return;
    }
    const liveDeck = pvpDeck();
    if (liveDeck.length < 4) {
      setMessage("Собери колоду в кабинете (минимум 4 карты)");
      return;
    }
    if (canStartPvp && !canStartPvp()) return;
    if (mode === "join" && roomCode.trim().length < 3) {
      setMessage("Введи код комнаты");
      return;
    }
    clearLobbyWait();
    setBusy(true);
    setBusyHint(
      mode === "create"
        ? "Создаём комнату…"
        : "Входим в комнату…",
    );
    setMessage(null);
    setSearching(null);
    startedRef.current = false;
    try {
      if (!(await assertSession(token))) {
        setBusy(false);
        setBusyHint(null);
        return;
      }
      const sock = await ensureSocket(token);
      setBusyHint(
        mode === "create"
          ? "Ждём код от сервера…"
          : "Ждём ответ сервера…",
      );
      sock.join({
        mode,
        ...(mode === "join" ? { code: roomCode.trim() } : {}),
        token,
        heroId,
        deck: liveDeck,
        name: displayName,
        level: playerLevel,
        skills: oracleSkills,
      });
      lobbyWaitRef.current = window.setTimeout(() => {
        setBusy(false);
        setBusyHint(null);
        setMessage(
          "Сервер не ответил на комнату. Жёстко обнови (Ctrl+F5), выйди и войди в аккаунт, затем снова создай комнату.",
        );
        try {
          socketRef.current?.leave();
        } catch {
          /* ignore */
        }
        socketRef.current = null;
      }, 18_000);
    } catch (err) {
      clearLobbyWait();
      setMessage(err instanceof Error ? err.message : "Ошибка связи");
      setBusy(false);
      setBusyHint(null);
    }
  };

  const leaveLobby = () => {
    reconnectingRef.current = false;
    clearLobbyWait();
    saveLobbyCode(null);
    socketRef.current?.setDropHandler(null);
    socketRef.current?.leave();
    socketRef.current = null;
    setLobby(null);
    setMessage(null);
    setSearching(null);
    setBusy(false);
    setBusyHint(null);
    startedRef.current = false;
  };

  const autoJoinOnce = useRef(false);
  useEffect(() => {
    // Старые коды из sessionStorage больше не поднимаем — только явная ссылка ?pvp=
    saveLobbyCode(null);
    if (autoJoinOnce.current) return;
    const fromLink = (initialCode || "").trim().toUpperCase();
    if (!fromLink) return;
    autoJoinOnce.current = true;
    setCode(fromLink);
    void enterRoom("join", fromLink);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const readyUp = () => {
    try {
      socketRef.current?.ready();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Ошибка");
    }
  };

  const dots = ".".repeat((searchPulse.current % 3) + 1);

  if (lobby) {
    const peerName =
      lobby.youAre === "host" ? lobby.guestName : lobby.hostName;
    const youReady =
      lobby.youAre === "host" ? lobby.hostReady : lobby.guestReady;
    const peerReady =
      lobby.youAre === "host" ? lobby.guestReady : lobby.hostReady;
    const peerOnline =
      lobby.youAre === "host" ? lobby.guestOnline : lobby.hostOnline;

    return (
      <div className="multi-screen" aria-label="Комната PvP">
        <header className="page-bar">
          <button type="button" className="ghost" onClick={leaveLobby}>
            ← Выйти
          </button>
          <h1>Комната</h1>
          <span />
        </header>
        <div className="multi-panel">
          <p className="hint" style={{ textAlign: "center", marginBottom: 0 }}>
            Код комнаты — кинь другу в Telegram:
          </p>
          <p className="multi-room-code" aria-label="Код комнаты">
            {lobby.code}
          </p>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              void navigator.clipboard?.writeText(lobby.code).then(
                () => setMessage("Код скопирован — можно свернуть игру"),
                () => setMessage(`Код: ${lobby.code}`),
              );
            }}
          >
            Скопировать код
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              const link = inviteUrl(lobby.code);
              void navigator.clipboard?.writeText(link).then(
                () => setMessage("Ссылка скопирована — кинь в Telegram"),
                () => setMessage(link),
              );
            }}
          >
            Скопировать ссылку для друга
          </button>
          <p className="hint">
            Ты —{" "}
            <strong>{lobby.youAre === "host" ? "хост" : "гость"}</strong>.
            Можно свернуть и отправить код — комната не пропадёт. Когда оба
            нажмут «Готов» — начнётся бой.
          </p>
          <div className="multi-lobby-status">
            <div>
              <em>Ты</em>
              <strong>
                {displayName} {youReady ? "· готов" : "· ждёт"}
              </strong>
            </div>
            <div>
              <em>Соперник</em>
              <strong>
                {peerName
                  ? `${peerName} ${
                      !peerOnline
                        ? "· офлайн…"
                        : peerReady
                          ? "· готов"
                          : "· в комнате"
                    }`
                  : "ещё нет…"}
              </strong>
            </div>
          </div>
          {message && <p className="hint">{message}</p>}
          {busyHint && <p className="multi-busy-hint">{busyHint}</p>}
          <button
            type="button"
            className="primary large"
            disabled={youReady || !peerName || !peerOnline || busy}
            onClick={readyUp}
          >
            {!peerName
              ? "Ждём соперника…"
              : !peerOnline
                ? "Соперник офлайн…"
                : youReady
                  ? "Ждём готовности…"
                  : "Готов!"}
          </button>
          <button type="button" className="ghost large" onClick={onFightBot}>
            Вместо этого — бой с ботом
          </button>
        </div>
      </div>
    );
  }

  if (searching) {
    return (
      <div className="multi-screen" aria-label="Поиск соперника">
        <header className="page-bar">
          <button type="button" className="ghost" onClick={cancelSearch}>
            ← Отмена
          </button>
          <h1>Поиск</h1>
          <span />
        </header>
        <div className="multi-panel multi-panel-search">
          <p className="multi-search-title">Ищем живого оракула{dots}</p>
          <p className="hint">
            Уровни{" "}
            <strong>
              {searching.levelMin}–{searching.levelMax}
            </strong>
            {searching.delta >= 49
              ? " (любой, кто в поиске)"
              : ` (±${searching.delta} к твоему ${playerLevel})`}
            . Сначала ближе по силе, потом диапазон сам расширяется. Как
            только найдётся — бой начнётся сам
            {searching.waiting > 0 ? ` · ${searching.waiting} с` : ""}.
          </p>
          <div className="multi-search-orb" aria-hidden>
            <span />
          </div>
          <button type="button" className="ghost large" onClick={cancelSearch}>
            Отменить поиск
          </button>
          <button type="button" className="ghost large" onClick={onFightBot}>
            Пока сыграть с ботом
          </button>
        </div>
      </div>
    );
  }

  const buildId = import.meta.env.VITE_ORAKUL_BUILD || "?";

  return (
    <div className="duel-menu-root" style={duelRootStyle} aria-label="Дуэль">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+SC:wght@700&display=swap');
        .duel-menu-root,
        .duel-menu-root button,
        .duel-menu-root input,
        .duel-menu-root h1 {
          font-family: 'Cormorant SC', 'Palatino Linotype', serif;
        }
        .duel-menu-code::placeholder {
          color: #280945;
          opacity: 0.65;
          letter-spacing: 1px;
          text-transform: uppercase;
          text-shadow: 0 0 6px rgba(230, 190, 255, 0.9);
        }
        .duel-menu-find:disabled,
        .duel-menu-create:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .duel-menu-seal:disabled {
          cursor: not-allowed;
          filter: grayscale(0.25) brightness(0.92);
        }
        .duel-menu-find:active:not(:disabled),
        .duel-menu-train:active:not(:disabled),
        .duel-menu-create:active:not(:disabled),
        .duel-menu-seal:active:not(:disabled) {
          transform: scale(0.95);
        }
      `}</style>
      <header style={duelBarStyle}>
        <button
          type="button"
          style={duelBackBtnStyle}
          onClick={onBack}
        >
          ← Меню
        </button>
        <h1 style={duelTitleStyle}>Дуэль</h1>
        <span
          style={duelBuildStyle}
          title="Код версии. Если пусто или старый — Ctrl+F5"
        >
          билд {buildId}
        </span>
      </header>

      <div style={duelCenterStyle}>
        <div style={duelStackStyle}>
          <button
            type="button"
            className="duel-menu-find"
            style={duelFindStyle}
            disabled={busy}
            onClick={() => void findOpponent()}
          >
            Найти соперника
          </button>

          <button
            type="button"
            className="duel-menu-train"
            style={duelTrainStyle}
            onClick={onFightBot}
          >
            Тренировка
          </button>

          <div style={duelRoomDividerStyle} aria-hidden />

          <div style={duelRoomBlockStyle}>
            <button
              type="button"
              className="duel-menu-create"
              style={duelCreateStyle}
              disabled={busy}
              onClick={() => void enterRoom("create")}
            >
              {busy && busyHint?.includes("Создаём")
                ? busyHint
                : "Создать комнату"}
            </button>

            <div style={duelCodeRowStyle}>
              <input
                className="duel-menu-code"
                style={duelCodeInputStyle}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                maxLength={8}
                placeholder="Код комнаты"
                aria-label="Код комнаты"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="duel-menu-seal"
                style={duelSealStyle}
                disabled={busy || code.trim().length < 3}
                onClick={() => void enterRoom("join", code.trim())}
                aria-label="Войти"
              >
                <svg
                  viewBox="0 0 100 100"
                  width="62"
                  height="62"
                  style={{
                    opacity: 1,
                    filter: "drop-shadow(0 3px 4px rgba(25, 10, 5, 0.65))",
                  }}
                  aria-hidden
                >
                  <defs>
                    <radialGradient id="waxGrad" cx="35%" cy="30%" r="70%">
                      <stop offset="0%" stopColor="#b52b1d" />
                      <stop offset="55%" stopColor="#7d160d" />
                      <stop offset="100%" stopColor="#470a05" />
                    </radialGradient>
                  </defs>
                  <path
                    d="M50,4 C62,3 73,9 82,16 C90,23 96,35 95,48 C96,61 91,74 82,83 C73,91 61,96 48,95 C35,96 22,90 14,81 C6,72 3,60 5,47 C3,34 9,21 18,14 C27,6 38,4 50,4 Z"
                    fill="url(#waxGrad)"
                    opacity="1"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="35"
                    fill="none"
                    stroke="#450904"
                    strokeWidth="3"
                    opacity="1"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="33"
                    fill="none"
                    stroke="#c94b3c"
                    strokeWidth="1"
                    opacity="0.85"
                  />
                  <text
                    x="50"
                    y="54"
                    textAnchor="middle"
                    fill="#ffe8b3"
                    fontSize="14"
                    fontWeight="700"
                    fontFamily="Cormorant SC, Palatino Linotype, serif"
                    letterSpacing="1"
                    opacity="1"
                  >
                    {busy && busyHint?.includes("Входим") ? "…" : "ВОЙТИ"}
                  </text>
                </svg>
              </button>
            </div>
          </div>

          {busyHint && (
            <p
              style={{
                margin: "6px 0 0",
                textAlign: "center",
                fontFamily: DUEL_FONT,
                fontSize: "0.95rem",
                fontWeight: 700,
                color: "#5c1e16",
                textShadow:
                  "0 0 8px rgba(255, 200, 70, 0.7), 0 1px 1px rgba(255, 240, 200, 0.85)",
              }}
            >
              {busyHint}
            </p>
          )}
          {message && (
            <p
              style={{
                margin: "4px 0 0",
                textAlign: "center",
                fontFamily: DUEL_FONT,
                fontSize: "0.95rem",
                fontWeight: 700,
                color: "#8a2a1a",
                textShadow:
                  "0 0 8px rgba(255, 140, 30, 0.65), 0 1px 1px rgba(255, 240, 200, 0.85)",
              }}
            >
              {message}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
