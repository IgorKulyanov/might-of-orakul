import type {
  PvpAction,
  PvpClientMsg,
  PvpServerMsg,
} from "./pvpProtocol";

import { getWsOrigin, VPS_PUBLIC_ORIGIN } from "./api";

function wsCandidates(): string[] {
  const primary = `${getWsOrigin()}/ws/pvp`;
  const direct = `${VPS_PUBLIC_ORIGIN.replace(/^http/, "ws")}/ws/pvp`;
  const sameOrigin =
    typeof window !== "undefined"
      ? `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws/pvp`
      : "";
  // Прямой VPS первым: живой тест доказал, что sslip доставляет ходы обоим,
  // а CF/pages proxy — частый источник «я не вижу его действий».
  const out: string[] = [];
  for (const u of [direct, primary, sameOrigin]) {
    if (u && !out.includes(u)) out.push(u);
  }
  return out;
}

export type PvpJoinPayload = {
  mode?: "create" | "join";
  code?: string;
  token: string;
  heroId: string;
  deck: string[];
  name: string;
  level: number;
  skills?: (string | null)[];
};

export type PvpQueuePayload = {
  token: string;
  heroId: string;
  deck: string[];
  name: string;
  level: number;
  skills?: (string | null)[];
};

export class PvpSocket {
  private ws: WebSocket | null = null;
  private onMsg: ((m: PvpServerMsg) => void) | null = null;
  private onDrop: (() => void) | null = null;
  private closedByUser = false;
  private token: string | null = null;
  /** Какой URL реально открыт — для диагностики десинка. */
  endpoint: string | null = null;
  /** Последнее входящее сообщение — для индикатора связи. */
  lastMsgAt = 0;
  private actionSeq = 0;

  setHandler(onMessage: (m: PvpServerMsg) => void) {
    this.onMsg = onMessage;
  }

  /** Обрыв не по leave() — лобби может само переподключиться. */
  setDropHandler(onDrop: (() => void) | null) {
    this.onDrop = onDrop;
  }

  /** token кладём и в query — на части сетей тело первого пакета теряется. */
  connect(token: string, onMessage: (m: PvpServerMsg) => void): Promise<void> {
    this.onMsg = onMessage;
    this.token = token;
    this.closedByUser = false;
    const urls = wsCandidates();
    let i = 0;
    const tryNext = (): Promise<void> => {
      if (i >= urls.length) {
        return Promise.reject(
          new Error("Нет связи с сервером PvP. Обнови страницу (Ctrl+F5)."),
        );
      }
      const base = urls[i++]!;
      return this.openOne(base).catch(() => tryNext());
    };
    return tryNext();
  }

  private openOne(baseUrl: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const q = this.token
        ? `?token=${encodeURIComponent(this.token)}`
        : "";
      const url = `${baseUrl}${q}`;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch (e) {
        reject(e instanceof Error ? e : new Error("WebSocket fail"));
        return;
      }
      this.ws = ws;
      this.endpoint = baseUrl;
      let settled = false;
      let opened = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        if (this.ws === ws) {
          this.ws = null;
          this.endpoint = null;
        }
        reject(
          new Error(
            opened
              ? "PvP-сокет открылся, но сервер молчит. Ctrl+F5."
              : "Таймаут PvP",
          ),
        );
      }, 8_000);
      ws.onopen = () => {
        opened = true;
        // Ждём hello — иначе «пустой» прокси кажется живым.
      };
      ws.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (this.ws === ws) {
          this.ws = null;
          this.endpoint = null;
        }
        reject(new Error("WebSocket: нет связи"));
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as PvpServerMsg;
          this.lastMsgAt = Date.now();
          if (!settled && msg.type === "hello") {
            settled = true;
            window.clearTimeout(timer);
            resolve();
            return;
          }
          if (msg.type === "pong") return;
          this.onMsg?.(msg);
        } catch {
          /* ignore */
        }
      };
      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.endpoint = null;
        }
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new Error("WebSocket закрылся до входа"));
          return;
        }
        if (this.closedByUser) return;
        if (this.onDrop) {
          this.onDrop();
          return;
        }
        this.onMsg?.({
          type: "error",
          message: "Связь оборвалась. Обнови страницу.",
        });
      };
    });
  }

  private send(msg: PvpClientMsg) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("Нет связи с комнатой");
    }
    this.ws.send(JSON.stringify(msg));
  }

  join(payload: PvpJoinPayload) {
    this.send({ type: "join", ...payload });
  }

  queue(payload: PvpQueuePayload) {
    this.send({ type: "queue", ...payload });
  }

  cancelQueue() {
    try {
      this.send({ type: "cancel_queue" });
    } catch {
      /* ignore */
    }
  }

  ready() {
    this.send({ type: "ready" });
  }

  /**
   * @param silent — только закрыть сокет (reconnect в лобби).
   * Иначе серверу уходит leave и комната снимается.
   */
  leave(opts?: { silent?: boolean }) {
    this.closedByUser = true;
    this.onDrop = null;
    if (!opts?.silent) {
      try {
        this.send({ type: "cancel_queue" });
      } catch {
        /* ignore */
      }
      try {
        this.send({ type: "leave" });
      } catch {
        /* ignore */
      }
    }
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
  }

  /**
   * Reconnect: старый сокет глушим (без сообщений/drop), но живой не рвём сразу —
   * сервер сам закроет его после rejoin нового, место не уходит в «офлайн».
   */
  retire(closeAfterMs = 5_000) {
    this.closedByUser = true;
    this.onDrop = null;
    this.onMsg = null;
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    if (ws.readyState !== WebSocket.OPEN) {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      return;
    }
    window.setTimeout(() => {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }, closeAfterMs);
  }

  rollDice() {
    this.send({ type: "roll_dice" });
  }

  /** Запросить актуальный стол — если проглотили пакет жеребьёвки. */
  sync() {
    this.send({ type: "sync" });
  }

  /** Вернуться в бой после F5 — без колоды/имени. */
  rejoin(code: string, token: string) {
    this.send({
      type: "rejoin",
      code: String(code).trim().toUpperCase(),
      token,
    });
  }

  ping() {
    try {
      this.send({ type: "ping", t: Date.now() });
    } catch {
      /* ignore */
    }
  }

  action(action: PvpAction) {
    this.actionSeq += 1;
    const actionId = `a${this.actionSeq}_${Math.random().toString(36).slice(2, 8)}`;
    this.send({ type: "action", action, actionId });
  }

  get connected() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** Сколько мс назад был пакет с сервера (null = ещё не было). */
  linkAgeMs(): number | null {
    if (!this.lastMsgAt) return null;
    return Date.now() - this.lastMsgAt;
  }
}
