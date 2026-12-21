import type { OwnedState } from "./types";

/** Прямой HTTPS/WSS на VPS (обход Pages Functions для сокетов). */
export const VPS_PUBLIC_ORIGIN = "https://157.22.204.47.sslip.io";

/**
 * На pages.dev — тот же origin (Cloudflare Functions → VPS) для /api.
 * Иначе VITE_API_URL / localhost.
 */
export function getApiBase(): string {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host.endsWith("pages.dev") || host.endsWith("orakul.pages.dev")) {
      return "";
    }
  }
  const env = (import.meta.env.VITE_API_URL as string | undefined)?.replace(
    /\/$/,
    "",
  );
  if (env) return env;
  if (typeof window !== "undefined") return "";
  return "http://127.0.0.1:8787";
}

/**
 * База для WebSocket.
 * На pages.dev — same-origin (/ws через CF Functions → VPS): так заходят друзья,
 * у кого прямой IP VPS режется сетью. Прямой sslip — запасной в pvpClient.
 */
export function getWsOrigin(): string {
  const env = (import.meta.env.VITE_WS_URL as string | undefined)?.replace(
    /\/$/,
    "",
  );
  if (env) return env;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    const local =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.endsWith(".local");
    if (!local && window.location.protocol === "https:") {
      // Игра на Pages: сначала тот же хост (CF → VPS).
      if (host.endsWith("pages.dev") || host.endsWith("orakul.pages.dev")) {
        return `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
      }
      // Свой домен / sslip-фронт: прямо на API.
      return VPS_PUBLIC_ORIGIN.replace(/^http/, "ws");
    }
  }
  const base = getApiBase();
  if (!base) {
    if (typeof window === "undefined") return "ws://127.0.0.1:8787";
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}`;
  }
  const u = new URL(base);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.origin;
}

/** @deprecated use getApiBase() — оставлено для старых импортов */
const API_URL = typeof window === "undefined" ? getApiBase() : "";

export type ApiUser = {
  id: string;
  login: string;
  displayName: string | null;
  heroId: string | null;
  telegramId: string | null;
  owned: OwnedState | null;
  email?: string | null;
  emailVerified?: boolean;
  needsEmailVerify?: boolean;
  needsOnboarding: boolean;
  lastLoginAt?: string | null;
  dormant?: boolean;
  pendingResetCampaign?: boolean;
  pendingWipeOwned?: boolean;
  /** Админ: снять «В мир», вернуть на тропы школ (прогресс троп сохранить). */
  pendingBackToTrails?: boolean;
  /** Увеличивается при каждом полном wipe — клиент сбрасывает локальный сейв. */
  ownedWipeId?: number;
  pendingClearPvpBan?: boolean;
  pvpFlee?: {
    day: string;
    fleeCount: number;
    bannedUntil: number;
  } | null;
  /** Непрочитанные / незабранные письма игровой почты. */
  mailUnread?: number;
};

export type MailItem = {
  id: string;
  at: string;
  from: string;
  subject: string;
  body: string;
  gold: number;
  diamonds: number;
  read: boolean;
  claimed: boolean;
  needsAttention: boolean;
};

export type AuthResponse = {
  token: string;
  user: ApiUser;
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Кошелёк из последнего ответа сервера в ЭТОЙ вкладке (не localStorage —
 * он общий у вкладок). По ним сервер отличает старую вкладку от свежей:
 * иначе PUT после shop/buy возвращает золото/алмазы и витрина врёт.
 */
let lastServerDiamonds: number | null = null;
let lastServerGold: number | null = null;

function rememberServerOwned(path: string, data: unknown): void {
  if (path.startsWith("/api/admin/")) return;
  const user = (
    data as {
      user?: { owned?: { diamonds?: unknown; gold?: unknown } | null };
    }
  )?.user;
  if (!user || typeof user !== "object" || !("owned" in user)) return;
  lastServerDiamonds = Math.max(
    0,
    Math.floor(Number(user.owned?.diamonds) || 0),
  );
  lastServerGold = Math.max(0, Math.floor(Number(user.owned?.gold) || 0));
}

function abortAfter(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== "undefined") {
    if (typeof AbortSignal.timeout === "function") {
      return AbortSignal.timeout(ms);
    }
    if (typeof AbortController !== "undefined") {
      const ac = new AbortController();
      globalThis.setTimeout(() => ac.abort(), ms);
      return ac.signal;
    }
  }
  return undefined;
}

function isTransientNetworkError(e: unknown): boolean {
  if (e instanceof TypeError) return true;
  if (
    typeof DOMException !== "undefined" &&
    e instanceof DOMException &&
    (e.name === "AbortError" || e.name === "TimeoutError")
  ) {
    return true;
  }
  if (!(e instanceof Error)) return false;
  return /Failed to fetch|NetworkError|Load failed|Network request failed|aborted|timed out|TimeoutError|signal timed out/i.test(
    e.message,
  );
}

/** Базы для fetch: same-origin, потом прямой VPS если прокси молчит. */
function apiBasesForRequest(): string[] {
  const primary = getApiBase();
  const bases = [primary];
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    const onPages =
      host.endsWith("pages.dev") || host.endsWith("orakul.pages.dev");
    if (onPages || primary === "") {
      if (!bases.includes(VPS_PUBLIC_ORIGIN)) bases.push(VPS_PUBLIC_ORIGIN);
    }
  }
  return bases;
}

/** Общий fetch с таймаутом, ретраями и fallback на прямой VPS. */
export async function request<T>(
  path: string,
  opts: RequestInit & {
    token?: string | null;
    /** Ждём ответ не дольше (по умолчанию 5с). */
    timeoutMs?: number;
    /** Попыток всего (по умолчанию 2). */
    retries?: number;
  } = {},
): Promise<T> {
  const {
    token,
    headers,
    timeoutMs = 5000,
    retries = 2,
    ...rest
  } = opts;
  const init: RequestInit = {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      "Bypass-Tunnel-Reminder": "true",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  };

  const bases = apiBasesForRequest();
  const attempts = Math.max(1, Math.min(5, Math.floor(retries)));
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const base = bases[Math.min(attempt, bases.length - 1)] ?? "";
    try {
      const timed = abortAfter(timeoutMs);
      const res = await fetch(`${base}${path}`, {
        ...init,
        signal: init.signal ?? timed,
      });
      const data = (await res.json().catch(() => ({}))) as T & {
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        const err = new Error(data.error || `Ошибка ${res.status}`) as Error & {
          code?: string;
          status?: number;
          email?: string;
          login?: string;
        };
        err.status = res.status;
        if (data.code) err.code = data.code;
        if ("email" in data && data.email) err.email = String(data.email);
        if ("login" in data && (data as { login?: string }).login) {
          err.login = String((data as { login?: string }).login);
        }
        // 502 от прокси — ещё раз (и со следующей базы)
        if (res.status >= 502 && attempt < attempts - 1) {
          await sleep(350 * (attempt + 1));
          continue;
        }
        throw err;
      }
      rememberServerOwned(path, data);
      return data;
    } catch (e) {
      lastErr = e;
      if (!isTransientNetworkError(e)) throw e;
      if (attempt < attempts - 1) {
        await sleep(350 * (attempt + 1));
        continue;
      }
    }
  }
  const detail =
    lastErr instanceof Error && lastErr.message
      ? lastErr.message
      : "";
  if (detail.startsWith("Ошибка") || /нужн|не хват|максим|нет такой|уровн/i.test(detail)) {
    throw lastErr instanceof Error ? lastErr : new Error(detail);
  }
  throw new Error(
    "Сервер не ответил. Подожди 2–3 секунды и нажми покупку ещё раз.",
  );
}

export type RegisterResponse = AuthResponse & {
  needsEmailVerify?: boolean;
  devCode?: string;
  mailWarning?: string;
};

/** Регистрация: почта + пароль (внутренний login сервер выдаёт сам). */
export function apiRegister(email: string, password: string) {
  return request<RegisterResponse>("/api/register", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

/** Вход: почта или старый логин. */
export function apiLogin(identity: string, password: string) {
  return request<AuthResponse>("/api/login", {
    method: "POST",
    body: JSON.stringify({ email: identity, login: identity, password }),
  });
}

export function apiVerifyEmail(identity: string, code: string) {
  return request<AuthResponse>("/api/verify-email", {
    method: "POST",
    body: JSON.stringify({ email: identity, login: identity, code }),
  });
}

export function apiResendEmailCode(identity: string) {
  return request<{
    ok: boolean;
    email?: string;
    alreadyVerified?: boolean;
    devCode?: string;
  }>("/api/resend-email-code", {
    method: "POST",
    body: JSON.stringify({ email: identity, login: identity }),
  });
}

export function apiPasswordResetRequest(identity: string) {
  return request<{
    ok: boolean;
    email?: string;
    devCode?: string;
  }>("/api/password-reset/request", {
    method: "POST",
    body: JSON.stringify({ email: identity, login: identity }),
  });
}

export function apiPasswordResetConfirm(
  identity: string,
  code: string,
  password: string,
) {
  return request<AuthResponse>("/api/password-reset/confirm", {
    method: "POST",
    body: JSON.stringify({
      email: identity,
      login: identity,
      code,
      password,
    }),
  });
}

export function apiTelegramAuth(payload: {
  telegramId: string;
  firstName?: string;
  initData?: string;
}) {
  return request<AuthResponse>("/api/telegram-auth", {
    method: "POST",
    body: JSON.stringify(payload),
    timeoutMs: 4000,
    retries: 1,
  });
}

export function apiMe(
  token: string,
  opts?: { timeoutMs?: number; retries?: number },
) {
  return request<{ user: ApiUser }>("/api/me", {
    token,
    timeoutMs: opts?.timeoutMs ?? 5000,
    retries: opts?.retries ?? 2,
  });
}

export function apiUpdateMe(
  token: string,
  body: {
    displayName?: string;
    heroId?: string;
    owned?: OwnedState;
    clearPendingResetCampaign?: boolean;
    clearPendingWipeOwned?: boolean;
    clearPendingBackToTrails?: boolean;
    clearPendingClearPvpBan?: boolean;
    pvpFlee?: {
      day: string;
      fleeCount: number;
      bannedUntil: number;
    };
  },
  opts?: { timeoutMs?: number; retries?: number },
) {
  const ownedBase: { diamonds?: number; gold?: number } = {};
  if (lastServerDiamonds != null) ownedBase.diamonds = lastServerDiamonds;
  if (lastServerGold != null) ownedBase.gold = lastServerGold;
  const payload =
    body.owned && Object.keys(ownedBase).length > 0
      ? { ...body, ownedBase }
      : body;
  return request<{ user: ApiUser }>("/api/me", {
    method: "PUT",
    token,
    body: JSON.stringify(payload),
    timeoutMs: opts?.timeoutMs ?? 5000,
    retries: opts?.retries ?? 2,
  });
}

export type ShopBuyResult = {
  user: ApiUser;
  replay?: boolean;
  bought?: {
    cardId: string;
    shards: number;
    shardsAdded: number;
    gold: number;
    diamonds: number;
  };
};

/** Серверная покупка карты (списание валюты на API). */
export function apiShopBuy(
  token: string,
  cardId: string,
  currency: "gold" | "diamonds",
  clientBuyId: string,
) {
  return request<ShopBuyResult>("/api/shop/buy", {
    method: "POST",
    token,
    body: JSON.stringify({ cardId, currency, clientBuyId }),
    timeoutMs: 12_000,
    // Повтор той же покупки безопасен: сервер узнаёт clientBuyId и не списывает второй раз.
    retries: 3,
  });
}

/** Открыть карту в оракуле за осколки (кнопка в магазине). */
export function apiShopUnlock(token: string, cardId: string) {
  return request<{ user: ApiUser }>("/api/shop/unlock", {
    method: "POST",
    token,
    body: JSON.stringify({ cardId }),
    timeoutMs: 12_000,
    retries: 3,
  });
}

/** Прокачать карту в оракуле за осколки (ур.2/3). */
export function apiShopUpgrade(token: string, cardId: string) {
  return request<{ user: ApiUser; level?: number }>("/api/shop/upgrade", {
    method: "POST",
    token,
    body: JSON.stringify({ cardId }),
    timeoutMs: 12_000,
    retries: 3,
  });
}

/** Награда боя — валюта/XP/осколки только здесь. */
export function apiRewardsBattle(
  token: string,
  body: {
    clientRewardId: string;
    won: boolean;
    mode: "bot" | "campaign" | "arena" | "pvp";
    xpOnly?: boolean;
    bonusGold?: number;
    bonusDiamonds?: number;
    shardGains?: Array<{ cardId: string; amount: number }>;
  },
) {
  return request<{
    user: ApiUser;
    replay?: boolean;
    reward?: {
      xpGained: number;
      gainedLevels: number;
      goldReward: number;
      diamondReward: number;
      shardGains: Array<{ cardId: string; amount: number }>;
    };
  }>("/api/rewards/battle", {
    method: "POST",
    token,
    body: JSON.stringify(body),
    timeoutMs: 12_000,
    retries: 3,
  });
}

/** Обмен алмазов на золото. */
export function apiShopExchange(token: string, amount: number) {
  return request<{ user: ApiUser; goldGain: number; spent: number }>(
    "/api/shop/exchange",
    {
      method: "POST",
      token,
      body: JSON.stringify({ amount }),
      timeoutMs: 12_000,
      retries: 2,
    },
  );
}

/** Дейлик / ачивка. */
export function apiRewardsClaim(
  token: string,
  body: {
    clientRewardId: string;
    kind?: string;
    gold?: number;
    diamonds?: number;
    xp?: number;
  },
) {
  return request<{ user: ApiUser; replay?: boolean }>("/api/rewards/claim", {
    method: "POST",
    token,
    body: JSON.stringify(body),
    timeoutMs: 12_000,
    retries: 2,
  });
}

/** Серверная покупка эпического облика. */
export function apiShopBuyHero(
  token: string,
  heroId: string,
  currency: "gold" | "diamonds",
) {
  return request<{ user: ApiUser }>("/api/shop/buy-hero", {
    method: "POST",
    token,
    body: JSON.stringify({ heroId, currency }),
    timeoutMs: 20_000,
    retries: 4,
  });
}

export function apiCreateRoom(token: string, code?: string) {
  return request<{ roomId: string; status: string; message: string }>(
    "/api/rooms",
    {
      method: "POST",
      token,
      body: JSON.stringify({ code }),
    },
  );
}

export function apiFeedback(
  token: string,
  body: { text: string; screen?: string },
) {
  return request<{ ok: boolean; message: string }>("/api/feedback", {
    method: "POST",
    token,
    body: JSON.stringify(body),
  });
}

const ADMIN_KEY_FLAG = "orakul_admin_key";

export function getAdminKey(): string | null {
  try {
    return sessionStorage.getItem(ADMIN_KEY_FLAG);
  } catch {
    return null;
  }
}

export function setAdminKey(key: string | null) {
  try {
    if (key) sessionStorage.setItem(ADMIN_KEY_FLAG, key);
    else sessionStorage.removeItem(ADMIN_KEY_FLAG);
  } catch {
    /* ignore */
  }
}

async function adminRequest<T>(
  path: string,
  opts: RequestInit & { adminKey: string } = { adminKey: "" },
): Promise<T> {
  const { adminKey, headers, ...rest } = opts;
  return request<T>(path, {
    ...rest,
    headers: {
      "X-Admin-Key": adminKey,
      ...headers,
    },
  });
}

export function apiAdminPing(adminKey: string) {
  return adminRequest<{ ok: boolean; message: string; users: number }>(
    "/api/admin/ping",
    { method: "POST", adminKey, body: "{}" },
  );
}

export function apiAdminInbox(adminKey: string) {
  return adminRequest<{
    feedback: unknown[];
    reports: unknown[];
    mutes: Array<{
      userId: string;
      login: string;
      until: number;
      reason: string;
    }>;
  }>("/api/admin/inbox", { adminKey });
}

export function apiAdminUsers(adminKey: string, q?: string) {
  const qs = q ? `?q=${encodeURIComponent(q)}` : "";
  return adminRequest<{
    users: Array<{
      id: string;
      login: string;
      displayName: string | null;
      lastLoginAt: string | null;
      dormant: boolean;
      gold: number;
      diamonds: number;
      level: number;
      chatMutedUntil: number | null;
      pvpBanned?: boolean;
      pvpBannedUntil?: number | null;
      pendingResetCampaign?: boolean;
      pendingWipeOwned?: boolean;
      pendingBackToTrails?: boolean;
      snapshots?: number;
      lastSnapshotAt?: string | null;
    }>;
  }>(`/api/admin/users${qs}`, { adminKey });
}

export function apiAdminMute(
  adminKey: string,
  body: { login: string; minutes: number; reason?: string },
) {
  return adminRequest<{ ok: boolean; message: string }>("/api/admin/mute", {
    method: "POST",
    adminKey,
    body: JSON.stringify(body),
  });
}

export function apiAdminUnmute(adminKey: string, login: string) {
  return adminRequest<{ ok: boolean; message: string }>("/api/admin/unmute", {
    method: "POST",
    adminKey,
    body: JSON.stringify({ login }),
  });
}

export function apiAdminGrant(
  adminKey: string,
  body: { login: string; gold?: number; diamonds?: number; note?: string },
) {
  return adminRequest<{ ok: boolean; message: string }>("/api/admin/grant", {
    method: "POST",
    adminKey,
    body: JSON.stringify(body),
  });
}

export type AdminMailKind =
  | "maintenance"
  | "promo"
  | "update"
  | "custom";

export function apiAdminSendMail(
  adminKey: string,
  body: {
    login?: string;
    all?: boolean;
    subject: string;
    body?: string;
    gold?: number;
    diamonds?: number;
    kind?: AdminMailKind;
  },
) {
  return adminRequest<{ ok: boolean; message: string; sent?: number }>(
    "/api/admin/mail",
    {
      method: "POST",
      adminKey,
      body: JSON.stringify(body),
    },
  );
}

export function apiMailList(token: string) {
  return request<{ mails: MailItem[]; unread: number }>("/api/mail", {
    token,
  });
}

export function apiMailRead(token: string, id: string) {
  return request<{ ok: boolean; mails: MailItem[]; unread: number }>(
    "/api/mail/read",
    {
      method: "POST",
      token,
      body: JSON.stringify({ id }),
    },
  );
}

export function apiMailClaim(token: string, id: string) {
  return request<{
    ok: boolean;
    message: string;
    gold: number;
    diamonds: number;
    mails: MailItem[];
    unread: number;
    user: ApiUser;
  }>("/api/mail/claim", {
    method: "POST",
    token,
    body: JSON.stringify({ id }),
  });
}

export function apiOwnerBoost(body: {
  code: string;
  login: string;
  gold?: number;
  diamonds?: number;
  cardId?: string;
  note?: string;
}) {
  return request<{ ok: boolean; message: string }>("/api/owner/boost", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function apiPresence(token: string, screen: string) {
  return request<{ ok: boolean; screen: string }>("/api/presence", {
    method: "POST",
    token,
    body: JSON.stringify({ screen }),
  });
}

export async function apiCreatePayment(
  token: string,
  packIdOrOpts: string | { packId?: string; boxId?: string },
  contact?: { email?: string; phone?: string },
) {
  type PayRes = {
    ok: boolean;
    orderId: string;
    paymentId: string;
    confirmationUrl: string;
    amountRub: number;
    diamonds: number;
    gold?: number;
    kind?: string;
  };
  const opts =
    typeof packIdOrOpts === "string"
      ? { packId: packIdOrOpts }
      : packIdOrOpts;
  const body = JSON.stringify({
    packId: opts.packId || "",
    boxId: opts.boxId || "",
    email: contact?.email,
    phone: contact?.phone,
  });
  // Оплата чувствительна к холодному sslip/прокси — больше попыток, без ложной паники.
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await request<PayRes>("/api/payments/create", {
        method: "POST",
        token,
        body,
      });
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : "";
      const retryable =
        /502|503|504|недост|связь|ЮKassa долго|нажми ещё|временно/i.test(msg);
      if (!retryable || attempt >= 3) break;
      await sleep(700 * (attempt + 1));
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("Не удалось открыть оплату — нажми ещё раз");
}

export function apiPaymentOrder(token: string, orderId: string) {
  return request<{
    ok: boolean;
    order: {
      orderId: string;
      packId: string;
      diamonds: number;
      amountRub: number;
      status: string;
      paidAt: string | null;
      createdAt: string;
    } | null;
  }>(`/api/payments/order/${encodeURIComponent(orderId)}`, { token });
}

export function apiPaymentPacks() {
  return request<{
    ok: boolean;
    configured: boolean;
    packs: Array<{
      id: string;
      title: string;
      diamonds: number;
      amountRub: number;
      priceLabel: string;
    }>;
  }>("/api/payments/packs");
}

export type ShopBoxDto = {
  id: string;
  title: string;
  cardId: string;
  gold: number;
  diamonds: number;
  priceRub: number;
  /** Устарело: аренды нет, всегда 0. */
  rentalDays?: number;
  enabled: boolean;
  sort: number;
};

export function apiShopBoxes(token: string) {
  return request<{ ok: boolean; boxes: ShopBoxDto[] }>("/api/shop/boxes", {
    token,
  });
}

export function apiAdminShopBoxes(adminKey: string) {
  return adminRequest<{ ok: boolean; boxes: ShopBoxDto[] }>(
    "/api/admin/shop-boxes",
    { adminKey },
  );
}

export function apiAdminSaveShopBox(
  adminKey: string,
  box: Partial<ShopBoxDto> & { title: string; cardId: string },
) {
  return adminRequest<{ ok: boolean; box: ShopBoxDto; boxes: ShopBoxDto[] }>(
    "/api/admin/shop-boxes",
    {
      method: "PUT",
      adminKey,
      body: JSON.stringify(box),
    },
  );
}

export function apiAdminDeleteShopBox(adminKey: string, id: string) {
  return adminRequest<{ ok: boolean; boxes: ShopBoxDto[] }>(
    `/api/admin/shop-boxes/${encodeURIComponent(id)}`,
    { method: "DELETE", adminKey },
  );
}

export function apiAdminStats(adminKey: string) {
  return adminRequest<{
    ok: boolean;
    registered: number;
    registeredToday: number;
    dormant: number;
    onlineNow: number;
    onlineWho: Array<{
      login: string;
      name: string;
      screen: string;
    }>;
    screens: {
      menu: number;
      battle: number;
      battlePvp: number;
      cabinet: number;
      multi: number;
      other: number;
    };
    active15m: number;
    active1h: number;
    active24h: number;
    chatOnline: number;
    pvpRooms: number;
    pvpPlayers: number;
    pvpInBattle: number;
    pvpInLobby: number;
    bannedPvp: number;
    pendingCampaignResets: number;
    uptimeSec: number;
  }>("/api/admin/stats", { adminKey });
}

export function apiAdminClearPvpBan(adminKey: string, login: string) {
  return adminRequest<{ ok: boolean; message: string }>(
    "/api/admin/clear-pvp-ban",
    {
      method: "POST",
      adminKey,
      body: JSON.stringify({ login }),
    },
  );
}

export function apiAdminResetCampaign(adminKey: string, login: string) {
  return adminRequest<{ ok: boolean; message: string }>(
    "/api/admin/reset-campaign",
    {
      method: "POST",
      adminKey,
      body: JSON.stringify({ login }),
    },
  );
}

export function apiAdminWipeOwned(adminKey: string, login: string) {
  return adminRequest<{ ok: boolean; message: string }>(
    "/api/admin/wipe-owned",
    {
      method: "POST",
      adminKey,
      body: JSON.stringify({ login }),
    },
  );
}

export function apiAdminBackToTrails(adminKey: string, login: string) {
  return adminRequest<{ ok: boolean; message: string }>(
    "/api/admin/back-to-trails",
    {
      method: "POST",
      adminKey,
      body: JSON.stringify({ login }),
    },
  );
}

export function apiAdminRestoreOwned(
  adminKey: string,
  login: string,
  index = 0,
) {
  return adminRequest<{ ok: boolean; message: string }>(
    "/api/admin/restore-owned",
    {
      method: "POST",
      adminKey,
      body: JSON.stringify({ login, index }),
    },
  );
}

export function apiAdminOwnedSnapshots(adminKey: string, login: string) {
  return adminRequest<{
    login: string;
    snapshots: Array<{
      index: number;
      at: string | null;
      reason: string | null;
      level: number | null;
      gold: number | null;
      diamonds: number | null;
      col: number;
      homeFaction: string | null;
    }>;
  }>(`/api/admin/owned-snapshots?login=${encodeURIComponent(login)}`, {
    adminKey,
  });
}

export type LiveOpsFlags = {
  arenaEnabled: boolean;
  campaignEnabled: boolean;
  shopEnabled: boolean;
  pvpEnabled: boolean;
  factionWarEnabled: boolean;
  shardPacksEnabled: boolean;
  announcement: string;
};

export type AdminPlayerCard = {
  id: string;
  login: string;
  displayName: string | null;
  createdAt: string | null;
  lastLoginAt: string | null;
  dormant: boolean;
  heroId: string | null;
  homeFaction: string | null;
  level: number;
  xp: number;
  gold: number;
  diamonds: number;
  pendingGold: number;
  pendingDiamonds: number;
  pendingCards: number;
  unlockedCount: number;
  collectionCount: number;
  schoolTrailWins: number;
  trailsCleared: string[];
  chatMutedUntil: number | null;
  chatMuteReason: string | null;
  pvpBanned: boolean;
  pvpBannedUntil: number | null;
  pvpFleeCount: number;
  pendingResetCampaign: boolean;
  pendingWipeOwned: boolean;
  pendingBackToTrails: boolean;
  pendingClearPvpBan: boolean;
  ownedWipeId: number;
  mailTotal: number;
  mailAttention: number;
  snapshots: Array<{
    index: number;
    at: string | null;
    reason: string | null;
    level: number | null;
    gold: number | null;
    diamonds: number | null;
    col: number;
    homeFaction: string | null;
  }>;
  paidCount90d: number;
  paidRub90d: number;
  paidDiamonds90d: number;
  recentPayments: Array<{
    orderId: string | null;
    packId: string | null;
    boxId: string | null;
    amountRub: number;
    diamonds: number;
    gold: number;
    paidAt: string | null;
  }>;
};

export function apiLiveOps() {
  return request<{ ok: boolean; flags: LiveOpsFlags }>("/api/live-ops");
}

export function apiAdminAudit(adminKey: string, limit = 80) {
  return adminRequest<{
    ok: boolean;
    entries: Array<{
      at: string;
      action: string;
      login: string | null;
      detail: string | null;
      meta?: Record<string, unknown>;
    }>;
  }>(`/api/admin/audit?limit=${Math.max(1, Math.min(300, limit))}`, {
    adminKey,
  });
}

export function apiAdminPlayer(adminKey: string, login: string) {
  return adminRequest<{ ok: boolean; player: AdminPlayerCard }>(
    `/api/admin/player?login=${encodeURIComponent(login)}`,
    { adminKey },
  );
}

export function apiAdminEconomy(adminKey: string, hours = 24) {
  return adminRequest<{
    ok: boolean;
    hours: number;
    payments: {
      hours: number;
      paidCount: number;
      paidRub: number;
      paidDiamonds: number;
      paidGold: number;
      pendingCount: number;
      byOffer: Record<string, number>;
      recent: Array<{
        orderId: string | null;
        login: string | null;
        packId: string | null;
        boxId: string | null;
        amountRub: number;
        diamonds: number;
        gold: number;
        paidAt: string | null;
      }>;
      yookassaConfigured: boolean;
    };
    grants: { count: number; gold: number; diamonds: number };
    circulation: {
      gold: number;
      diamonds: number;
      pendingGold: number;
      pendingDiamonds: number;
      accounts: number;
    };
  }>(`/api/admin/economy?hours=${Math.max(1, Math.min(168, hours))}`, {
    adminKey,
  });
}

export function apiAdminFlags(adminKey: string) {
  return adminRequest<{ ok: boolean; flags: LiveOpsFlags }>(
    "/api/admin/flags",
    { adminKey },
  );
}

export function apiAdminSaveFlags(
  adminKey: string,
  flags: Partial<LiveOpsFlags>,
) {
  return adminRequest<{ ok: boolean; flags: LiveOpsFlags }>(
    "/api/admin/flags",
    {
      method: "PUT",
      adminKey,
      body: JSON.stringify(flags),
    },
  );
}

export { API_URL };
