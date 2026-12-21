import { useCallback, useEffect, useState } from "react";
import {
  apiAdminAudit,
  apiAdminClearPvpBan,
  apiAdminEconomy,
  apiAdminFlags,
  apiAdminGrant,
  apiAdminInbox,
  apiAdminMute,
  apiAdminPing,
  apiAdminPlayer,
  apiAdminResetCampaign,
  apiAdminWipeOwned,
  apiAdminBackToTrails,
  apiAdminRestoreOwned,
  apiAdminSaveFlags,
  apiAdminSendMail,
  apiAdminStats,
  apiAdminUnmute,
  apiAdminUsers,
  apiAdminShopBoxes,
  apiAdminSaveShopBox,
  apiAdminDeleteShopBox,
  getAdminKey,
  setAdminKey,
  type AdminMailKind,
  type AdminPlayerCard,
  type LiveOpsFlags,
  type ShopBoxDto,
} from "../game/api";
import {
  ADMIN_DEBUG_TTL_MS,
  clearAdminDebugSession,
  formatAdminDebugRemaining,
  startAdminDebugSession,
} from "../game/adminDebugSession";
import { useAdminDebugSession } from "../game/useAdminDebugSession";
import { CARDS } from "../game/cards";
import { clearPvpFleeLocal } from "../game/pvpFleeBan";
import { getCachedUser } from "../game/session";
import { GameIcon } from "./GameIcon";

const CREATURE_OPTIONS = CARDS.filter((c) => c.kind === "creature")
  .slice()
  .sort((a, b) => a.name.localeCompare(b.name, "ru"));

type BroadcastTemplate = {
  kind: AdminMailKind;
  label: string;
  subject: string;
  body: string;
};

const BROADCAST_TEMPLATES: BroadcastTemplate[] = [
  {
    kind: "maintenance",
    label: "Техработы",
    subject: "Плановые работы на сервере",
    body: `Оракулы,

скоро краткие техработы на сервере.

Окно: ДД.ММ, ЧЧ:ММ–ЧЧ:ММ (МСК).
В это время вход, бои и магазин могут быть недоступны.

Прогресс и сейвы хранятся на сервере — после работ зайдите снова.
Спасибо за понимание.`,
  },
  {
    kind: "promo",
    label: "Акция",
    subject: "Спецпредложение в магазине",
    body: `Оракулы,

в магазине спецпредложение: [название].

До: ДД.ММ ЧЧ:ММ (МСК).
Загляните в «Магазин / колода» → вкладка валюты.

Удачных покупок!`,
  },
  {
    kind: "update",
    label: "Обновление",
    subject: "Что нового в Might of Orakul",
    body: `Оракулы,

вышло обновление:

• [пункт 1]
• [пункт 2]
• [пункт 3]

Зайдите в игру и проверьте. Если что-то странное — напишите в чат разработчику.`,
  },
  {
    kind: "custom",
    label: "Своё",
    subject: "Сообщение от Оракула",
    body: "",
  },
];

const emptyBoxForm = (): Partial<ShopBoxDto> & {
  title: string;
  cardId: string;
} => ({
  id: "",
  title: "",
  cardId: "orc",
  gold: 400,
  diamonds: 20,
  priceRub: 399,
  enabled: true,
  sort: 10,
});

type Props = {
  open: boolean;
  onClose: () => void;
};

type Inbox = Awaited<ReturnType<typeof apiAdminInbox>>;
type UserRow = Awaited<ReturnType<typeof apiAdminUsers>>["users"][number];
type Stats = Awaited<ReturnType<typeof apiAdminStats>>;

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}ч ${m}м`;
  return `${m}м`;
}

export function AdminPanel({ open, onClose }: Props) {
  const debugSession = useAdminDebugSession();
  const [keyInput, setKeyInput] = useState("");
  const [key, setKey] = useState<string | null>(() => getAdminKey());
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [q, setQ] = useState("");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [grantLogin, setGrantLogin] = useState("");
  const [grantGold, setGrantGold] = useState("100");
  const [grantDia, setGrantDia] = useState("0");
  const [grantNote, setGrantNote] = useState("поощрение");
  const [mailLogin, setMailLogin] = useState("");
  const [mailAll, setMailAll] = useState(false);
  const [mailSubject, setMailSubject] = useState("Подарок от Оракула");
  const [mailBody, setMailBody] = useState("");
  const [mailGold, setMailGold] = useState("0");
  const [mailDia, setMailDia] = useState("0");
  const [broadcastKind, setBroadcastKind] =
    useState<AdminMailKind>("maintenance");
  const [broadcastSubject, setBroadcastSubject] = useState(
    BROADCAST_TEMPLATES[0]!.subject,
  );
  const [broadcastBody, setBroadcastBody] = useState(
    BROADCAST_TEMPLATES[0]!.body,
  );
  const [broadcastGold, setBroadcastGold] = useState("0");
  const [broadcastDia, setBroadcastDia] = useState("0");
  const [muteLogin, setMuteLogin] = useState("");
  const [muteMin, setMuteMin] = useState("60");
  const [actionLogin, setActionLogin] = useState("");
  const [shopBoxes, setShopBoxes] = useState<ShopBoxDto[]>([]);
  const [boxForm, setBoxForm] = useState(emptyBoxForm);
  const [audit, setAudit] = useState<
    Awaited<ReturnType<typeof apiAdminAudit>>["entries"]
  >([]);
  const [economy, setEconomy] = useState<Awaited<
    ReturnType<typeof apiAdminEconomy>
  > | null>(null);
  const [flags, setFlags] = useState<LiveOpsFlags | null>(null);
  const [playerCard, setPlayerCard] = useState<AdminPlayerCard | null>(null);
  const [playerBusy, setPlayerBusy] = useState(false);

  const loadPlayerCard = useCallback(async (adminKey: string, login: string) => {
    const qLogin = login.trim();
    if (!qLogin) return;
    setPlayerBusy(true);
    try {
      const res = await apiAdminPlayer(adminKey, qLogin);
      setPlayerCard(res.player);
      setActionLogin(res.player.login);
      setGrantLogin(res.player.login);
      setMailLogin(res.player.login);
      setMuteLogin(res.player.login);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Карточка игрока");
      setPlayerCard(null);
    } finally {
      setPlayerBusy(false);
    }
  }, []);

  const refresh = useCallback(
    async (adminKey: string) => {
      const [box, list, st, boxes, auditRes, eco, fl] = await Promise.all([
        apiAdminInbox(adminKey),
        apiAdminUsers(adminKey, q || undefined),
        apiAdminStats(adminKey),
        apiAdminShopBoxes(adminKey),
        apiAdminAudit(adminKey, 60),
        apiAdminEconomy(adminKey, 24),
        apiAdminFlags(adminKey),
      ]);
      setInbox(box);
      setUsers(list.users);
      setStats(st);
      setShopBoxes(boxes.boxes);
      setAudit(auditRes.entries);
      setEconomy(eco);
      setFlags(fl.flags);
    },
    [q],
  );

  useEffect(() => {
    if (!open || !key) return;
    setBusy(true);
    void refresh(key)
      .then(() => setStatus(null))
      .catch((e) => setStatus(e instanceof Error ? e.message : "Ошибка"))
      .finally(() => setBusy(false));
  }, [open, key, refresh]);

  // Живая статистика, пока админка открыта.
  useEffect(() => {
    if (!open || !key) return;
    const id = window.setInterval(() => {
      void apiAdminStats(key)
        .then((st) => setStats(st))
        .catch(() => {
          /* тихо — не спамим статусом */
        });
    }, 10_000);
    return () => window.clearInterval(id);
  }, [open, key]);

  if (!open) return null;

  const screenLabel = (s: string) => {
    if (s === "battle_pvp" || s === "battlePvp") return "PvP";
    if (s === "battle") return "бой";
    if (s === "multi") return "мульти";
    if (s === "cabinet") return "кабинет";
    if (s === "menu") return "меню";
    return s;
  };

  const unlock = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const res = await apiAdminPing(keyInput.trim());
      setAdminKey(keyInput.trim());
      setKey(keyInput.trim());
      setStatus(`${res.message} · игроков: ${res.users}`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ключ не принят");
    } finally {
      setBusy(false);
    }
  };

  const doGrant = async () => {
    if (!key) return;
    setBusy(true);
    try {
      const res = await apiAdminGrant(key, {
        login: grantLogin.trim(),
        gold: Number(grantGold) || 0,
        diamonds: Number(grantDia) || 0,
        note: grantNote,
      });
      setStatus(res.message);
      await refresh(key);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ошибка начисления");
    } finally {
      setBusy(false);
    }
  };

  const applyBroadcastTemplate = (tpl: BroadcastTemplate) => {
    setBroadcastKind(tpl.kind);
    setBroadcastSubject(tpl.subject);
    setBroadcastBody(tpl.body);
  };

  const doSendMail = async () => {
    if (!key) return;
    if (mailAll) {
      const n = stats?.registered ?? "?";
      const ok = window.confirm(
        `Отправить письмо всем игрокам (${n})?\n\nТема: ${mailSubject.trim() || "Письмо от Оракула"}`,
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await apiAdminSendMail(key, {
        login: mailAll ? undefined : mailLogin.trim(),
        all: mailAll,
        subject: mailSubject.trim() || "Письмо от Оракула",
        body: mailBody.trim(),
        gold: Number(mailGold) || 0,
        diamonds: Number(mailDia) || 0,
        kind: "custom",
      });
      setStatus(res.message);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ошибка отправки письма");
    } finally {
      setBusy(false);
    }
  };

  const doBroadcast = async () => {
    if (!key) return;
    const n = stats?.registered ?? "?";
    const subj = broadcastSubject.trim() || "Сообщение от Оракула";
    const ok = window.confirm(
      `Рассылка всем игрокам (${n})?\n\nТема: ${subj}\nТип: ${broadcastKind}`,
    );
    if (!ok) return;
    setBusy(true);
    try {
      const res = await apiAdminSendMail(key, {
        all: true,
        subject: subj,
        body: broadcastBody.trim(),
        gold: Number(broadcastGold) || 0,
        diamonds: Number(broadcastDia) || 0,
        kind: broadcastKind,
      });
      setStatus(res.message);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ошибка рассылки");
    } finally {
      setBusy(false);
    }
  };

  const doMute = async () => {
    if (!key) return;
    setBusy(true);
    try {
      const res = await apiAdminMute(key, {
        login: muteLogin.trim(),
        minutes: Number(muteMin) || 60,
        reason: "admin",
      });
      setStatus(res.message);
      await refresh(key);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Не удалось заглушить чат");
    } finally {
      setBusy(false);
    }
  };

  const doClearBan = async () => {
    if (!key) return;
    const login = actionLogin.trim();
    if (!login) {
      setStatus("Укажи логин");
      return;
    }
    if (
      !window.confirm(
        `Снять бан PvP у «${login}»?\n\nДа — снять. Нет — отмена.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await apiAdminClearPvpBan(key, login);
      const me = getCachedUser()?.login;
      if (me && me.toLowerCase() === login.toLowerCase()) {
        clearPvpFleeLocal();
      }
      setStatus(res.message);
      await refresh(key);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  const doResetCampaign = async () => {
    if (!key) return;
    const login = actionLogin.trim();
    if (!login) {
      setStatus("Укажи логин");
      return;
    }
    if (
      !window.confirm(
        `Сбросить кампанию (тропу) у «${login}»?\n\nПрогресс тропы обнулится при следующем входе игрока.\n\nДа — сбросить. Нет — отмена.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await apiAdminResetCampaign(key, login);
      setStatus(res.message);
      await refresh(key);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  const doWipeOwned = async () => {
    if (!key) return;
    const login = actionLogin.trim();
    if (!login) {
      setStatus("Укажи логин");
      return;
    }
    if (
      !window.confirm(
        `ПОЛНЫЙ СБРОС «${login}»?\n\nУровень 1, пустая книга, школа с нуля.\nПеред сбросом сохранится снимок — откат из админки.\n\nДа — сбросить. Нет — отмена.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await apiAdminWipeOwned(key, login);
      setStatus(res.message);
      await refresh(key);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  const doBackToTrails = async () => {
    if (!key) return;
    const login = actionLogin.trim();
    if (!login) {
      setStatus("Укажи логин");
      return;
    }
    if (
      !window.confirm(
        `Вернуть «${login}» в школы с нуля?\n\nСохраняются: логин, пароль, ник.\nСтирается МИР: оракул, уровень, апгрейды, осколки, кейс, тропы, кампания.\nКак будто только вошёл — снова путь школ.\n\nДа — сбросить. Нет — отмена.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await apiAdminBackToTrails(key, login);
      setStatus(res.message);
      await refresh(key);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  const doRestoreOwned = async () => {
    if (!key) return;
    const login = actionLogin.trim();
    if (!login) {
      setStatus("Укажи логин");
      return;
    }
    if (
      !window.confirm(
        `Откатить прогресс «${login}» из последнего серверного снимка?\n\nДа — откатить. Нет — отмена.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await apiAdminRestoreOwned(key, login, 0);
      setStatus(res.message);
      await refresh(key);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="community-overlay admin-overlay"
      role="dialog"
      aria-label="Админка"
    >
      <div className="community-panel admin-panel">
        <header className="community-bar">
          <strong>Админка</strong>
          <button type="button" className="ghost" onClick={onClose}>
            ✕
          </button>
        </header>

        {!key ? (
          <>
            <p className="community-hint">
              Секретный ключ — в консоли API при старте или в{" "}
              <code>ORACUL_ADMIN_KEY</code> / <code>server/data/admin.key</code>.
              В интерфейсе игры ключ нигде не написан.
            </p>
            <div className="community-compose">
              <input
                type="password"
                value={keyInput}
                placeholder="Админ-ключ"
                onChange={(e) => setKeyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void unlock();
                }}
              />
              <button
                type="button"
                className="primary"
                disabled={busy || keyInput.trim().length < 4}
                onClick={() => void unlock()}
              >
                Войти
              </button>
            </div>
          </>
        ) : (
          <>
            <section className="admin-section">
              <h3>Отладка клиента · 5 мин</h3>
              <p className="community-hint">
                Флажки и сброс троп, точки карты войны, надписи на ежедневных
                миссиях, подгонка книги оракула мышкой, тест оракулов, сброс
                арены, owner-boost из чата, консольные логи F12. Через 5 минут
                гаснут сами — игрокам это не видно. Потом снова жми сюда.
              </p>
              {debugSession.active ? (
                <p className="community-status">
                  Активно ещё{" "}
                  <strong>
                    {formatAdminDebugRemaining(debugSession.remainingMs)}
                  </strong>
                </p>
              ) : (
                <p className="community-hint">Сейчас выключено.</p>
              )}
              <div className="admin-row">
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    startAdminDebugSession(ADMIN_DEBUG_TTL_MS);
                    setStatus(
                      "Отладка клиента включена на 5 минут. Закрой админку и настраивай.",
                    );
                  }}
                >
                  {debugSession.active
                    ? "Продлить ещё на 5 мин"
                    : "Включить на 5 минут"}
                </button>
                {debugSession.active ? (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      clearAdminDebugSession();
                      setStatus("Отладка клиента выключена.");
                    }}
                  >
                    Выключить сейчас
                  </button>
                ) : null}
              </div>
            </section>

            <section className="admin-section">
              <h3>Статистика · авто 10с</h3>
              {stats ? (
                <>
                  <div className="admin-stats admin-stats-live">
                    <div className="admin-stat admin-stat-hi">
                      <em>Сейчас в игре</em>
                      <strong>{stats.onlineNow ?? 0}</strong>
                    </div>
                    <div className="admin-stat admin-stat-hi">
                      <em>Всего аккаунтов</em>
                      <strong>{stats.registered}</strong>
                    </div>
                    <div className="admin-stat">
                      <em>Новые за 24ч</em>
                      <strong>{stats.registeredToday ?? 0}</strong>
                    </div>
                    <div className="admin-stat">
                      <em>В чате</em>
                      <strong>{stats.chatOnline}</strong>
                    </div>
                    <div className="admin-stat">
                      <em>PvP сейчас</em>
                      <strong>
                        {stats.pvpPlayers}
                        <span className="admin-stat-sub">
                          {" "}
                          бой {stats.pvpInBattle} · лобби {stats.pvpInLobby} ·
                          комнат {stats.pvpRooms}
                        </span>
                      </strong>
                    </div>
                    <div className="admin-stat">
                      <em>Где онлайн</em>
                      <strong className="admin-stat-sub">
                        меню {stats.screens?.menu ?? 0} · бой{" "}
                        {stats.screens?.battle ?? 0} · PvP{" "}
                        {stats.screens?.battlePvp ?? 0} · кабинет{" "}
                        {stats.screens?.cabinet ?? 0} · мульти{" "}
                        {stats.screens?.multi ?? 0}
                      </strong>
                    </div>
                    <div className="admin-stat">
                      <em>Заходили 15м / 1ч / 24ч</em>
                      <strong>
                        {stats.active15m} / {stats.active1h} / {stats.active24h}
                      </strong>
                    </div>
                    <div className="admin-stat">
                      <em>Сон · бан PvP · аптайм</em>
                      <strong>
                        {stats.dormant} · {stats.bannedPvp} ·{" "}
                        {formatUptime(stats.uptimeSec)}
                      </strong>
                    </div>
                  </div>
                  {(stats.onlineWho?.length ?? 0) > 0 ? (
                    <div className="admin-online-list">
                      <em>Онлайн сейчас</em>
                      <ul>
                        {stats.onlineWho.map((u) => (
                          <li key={u.login}>
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => {
                                setGrantLogin(u.login);
                                setMuteLogin(u.login);
                                setActionLogin(u.login);
                              }}
                            >
                              {u.name}
                              <span>
                                @{u.login} · {screenLabel(u.screen)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="hint">Сейчас никого онлайн (пульс пуст).</p>
                  )}
                </>
              ) : (
                <p className="hint">Загрузка…</p>
              )}
              <button
                type="button"
                className="ghost"
                disabled={busy || !key}
                onClick={() => {
                  if (!key) return;
                  setBusy(true);
                  void refresh(key)
                    .catch((e) =>
                      setStatus(e instanceof Error ? e.message : "Ошибка"),
                    )
                    .finally(() => setBusy(false));
                }}
              >
                Обновить сейчас
              </button>
            </section>

            <section className="admin-section">
              <h3>Экономика · 24ч</h3>
              {economy ? (
                <>
                  <div className="admin-stats">
                    <div className="admin-stat admin-stat-hi">
                      <em>Оплат</em>
                      <strong>{economy.payments.paidCount}</strong>
                    </div>
                    <div className="admin-stat admin-stat-hi">
                      <em>Выручка ₽</em>
                      <strong>{economy.payments.paidRub}</strong>
                    </div>
                    <div className="admin-stat">
                      <em>Алмазы с оплат</em>
                      <strong>{economy.payments.paidDiamonds}</strong>
                    </div>
                    <div className="admin-stat">
                      <em>Ожидают оплату</em>
                      <strong>{economy.payments.pendingCount}</strong>
                    </div>
                    <div className="admin-stat">
                      <em>Гранты (шт)</em>
                      <strong>{economy.grants.count}</strong>
                    </div>
                    <div className="admin-stat">
                      <em>Гранты 🪙/💎</em>
                      <strong>
                        {economy.grants.gold}/{economy.grants.diamonds}
                      </strong>
                    </div>
                    <div className="admin-stat">
                      <em>В мире 🪙</em>
                      <strong>{economy.circulation.gold}</strong>
                    </div>
                    <div className="admin-stat">
                      <em>В мире 💎</em>
                      <strong>{economy.circulation.diamonds}</strong>
                    </div>
                  </div>
                  {!economy.payments.yookassaConfigured ? (
                    <p className="community-hint">ЮKassa на сервере не настроена.</p>
                  ) : null}
                  <div className="community-log admin-log">
                    {economy.payments.recent.length === 0 ? (
                      <p className="hint">Оплат за окно нет.</p>
                    ) : (
                      economy.payments.recent.map((row, i) => (
                        <div key={`${row.orderId || i}`} className="community-msg">
                          <strong>
                            {row.login || "?"} · ₽{row.amountRub}
                            {row.paidAt
                              ? ` · ${new Date(row.paidAt).toLocaleString()}`
                              : ""}
                          </strong>
                          <span>
                            {row.boxId || row.packId || "pack"} · +{row.diamonds}💎
                            {row.gold ? ` +${row.gold}🪙` : ""}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <p className="hint">Нет данных.</p>
              )}
            </section>

            <section className="admin-section">
              <h3>Live-ops флаги</h3>
              <p className="community-hint">
                Выключает режимы без деплоя. Клиент подтягивает раз в ~45с.
                Магазин режется и на сервере оплаты.
              </p>
              {flags ? (
                <>
                  <div className="admin-flags">
                    {(
                      [
                        ["arenaEnabled", "Арена"],
                        ["campaignEnabled", "Тропа"],
                        ["shopEnabled", "Магазин / оплата"],
                        ["pvpEnabled", "PvP"],
                        ["factionWarEnabled", "Война фракций"],
                        ["shardPacksEnabled", "Пакеты осколков"],
                      ] as const
                    ).map(([keyName, label]) => (
                      <label key={keyName} className="admin-check">
                        <input
                          type="checkbox"
                          checked={Boolean(flags[keyName])}
                          onChange={(e) =>
                            setFlags((f) =>
                              f ? { ...f, [keyName]: e.target.checked } : f,
                            )
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  <textarea
                    className="admin-mail-body"
                    value={flags.announcement}
                    placeholder="Объявление на хабе (пусто = скрыто)"
                    rows={2}
                    onChange={(e) =>
                      setFlags((f) =>
                        f ? { ...f, announcement: e.target.value } : f,
                      )
                    }
                  />
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !key}
                    onClick={() => {
                      if (!key || !flags) return;
                      setBusy(true);
                      void apiAdminSaveFlags(key, flags)
                        .then((res) => {
                          setFlags(res.flags);
                          setStatus("Флаги сохранены");
                          return refresh(key);
                        })
                        .catch((e) =>
                          setStatus(
                            e instanceof Error ? e.message : "Не сохранилось",
                          ),
                        )
                        .finally(() => setBusy(false));
                    }}
                  >
                    Сохранить флаги
                  </button>
                </>
              ) : (
                <p className="hint">Флаги не загрузились.</p>
              )}
            </section>

            <section className="admin-section">
              <h3>Журнал админа</h3>
              <div className="community-log admin-log admin-audit-log">
                {audit.length === 0 ? (
                  <p className="hint">Пока пусто — действия появятся здесь.</p>
                ) : (
                  audit.map((row, i) => (
                    <div key={`${row.at}-${i}`} className="community-msg">
                      <strong>
                        {row.action}
                        {row.login ? ` · ${row.login}` : ""}
                        {row.at
                          ? ` · ${new Date(row.at).toLocaleString()}`
                          : ""}
                      </strong>
                      {row.detail ? <span>{row.detail}</span> : null}
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="admin-section">
              <h3>Спец-боксы магазина</h3>
              <p className="community-hint">
                Юнит навсегда (ур. из каталога) + золото и алмазы. Осколки и
                прокачка не сбрасываются. Если карта уже есть — только валюта
                (в колоде двух одинаковых быть не может).
              </p>
              <div className="admin-box-list">
                {shopBoxes.map((b) => (
                  <div key={b.id} className="admin-box-row">
                    <div>
                      <strong>
                        {b.enabled ? "" : "[выкл] "}
                        {b.title}
                      </strong>
                      <span>
                        {b.cardId} · {b.gold}🪙 · {b.diamonds}💎 · ₽{b.priceRub}
                      </span>
                    </div>
                    <div className="admin-row">
                      <button
                        type="button"
                        className="ghost"
                        disabled={busy}
                        onClick={() =>
                          setBoxForm({
                            id: b.id,
                            title: b.title,
                            cardId: b.cardId,
                            gold: b.gold,
                            diamonds: b.diamonds,
                            priceRub: b.priceRub,
                            enabled: b.enabled,
                            sort: b.sort,
                          })
                        }
                      >
                        Править
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        disabled={busy}
                        onClick={() => {
                          if (!key) return;
                          if (
                            !window.confirm(
                              `Удалить бокс «${b.title}» с витрины?`,
                            )
                          ) {
                            return;
                          }
                          setBusy(true);
                          void apiAdminDeleteShopBox(key, b.id)
                            .then((res) => {
                              setShopBoxes(res.boxes);
                              setStatus(`Удалён бокс ${b.id}`);
                            })
                            .catch((e) =>
                              setStatus(
                                e instanceof Error ? e.message : "Ошибка",
                              ),
                            )
                            .finally(() => setBusy(false));
                        }}
                      >
                        Удалить
                      </button>
                    </div>
                  </div>
                ))}
                {shopBoxes.length === 0 && (
                  <p className="hint">Боксов пока нет — создай ниже.</p>
                )}
              </div>
              <h4 className="admin-subh">
                {boxForm.id ? `Править ${boxForm.id}` : "Новый бокс"}
              </h4>
              <div className="admin-grid">
                <label>
                  Название
                  <input
                    value={boxForm.title}
                    onChange={(e) =>
                      setBoxForm((f) => ({ ...f, title: e.target.value }))
                    }
                    placeholder="Крюк"
                  />
                </label>
                <label>
                  Юнит (1 карта)
                  <select
                    value={boxForm.cardId}
                    onChange={(e) =>
                      setBoxForm((f) => ({ ...f, cardId: e.target.value }))
                    }
                  >
                    {CREATURE_OPTIONS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id}) · ур.{c.unitLevel ?? "?"}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Золото в боксе
                  <input
                    type="number"
                    value={boxForm.gold ?? 0}
                    onChange={(e) =>
                      setBoxForm((f) => ({
                        ...f,
                        gold: Math.floor(Number(e.target.value) || 0),
                      }))
                    }
                  />
                </label>
                <label>
                  Алмазы в боксе
                  <input
                    type="number"
                    value={boxForm.diamonds ?? 0}
                    onChange={(e) =>
                      setBoxForm((f) => ({
                        ...f,
                        diamonds: Math.floor(Number(e.target.value) || 0),
                      }))
                    }
                  />
                </label>
                <label>
                  Цена ₽
                  <input
                    type="number"
                    value={boxForm.priceRub ?? 399}
                    onChange={(e) =>
                      setBoxForm((f) => ({
                        ...f,
                        priceRub: Math.floor(Number(e.target.value) || 0),
                      }))
                    }
                  />
                </label>
                <label>
                  Порядок
                  <input
                    type="number"
                    value={boxForm.sort ?? 10}
                    onChange={(e) =>
                      setBoxForm((f) => ({
                        ...f,
                        sort: Math.floor(Number(e.target.value) || 0),
                      }))
                    }
                  />
                </label>
                <label className="admin-check">
                  <input
                    type="checkbox"
                    checked={boxForm.enabled !== false}
                    onChange={(e) =>
                      setBoxForm((f) => ({ ...f, enabled: e.target.checked }))
                    }
                  />
                  На витрине
                </label>
              </div>
              <div className="admin-row">
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !key || !boxForm.title.trim() || !boxForm.cardId}
                  onClick={() => {
                    if (!key) return;
                    setBusy(true);
                    void apiAdminSaveShopBox(key, {
                      ...boxForm,
                      title: boxForm.title.trim(),
                      cardId: boxForm.cardId,
                    })
                      .then((res) => {
                        setShopBoxes(res.boxes);
                        setBoxForm(emptyBoxForm());
                        setStatus(`Сохранён бокс «${res.box.title}»`);
                      })
                      .catch((e) =>
                        setStatus(e instanceof Error ? e.message : "Ошибка"),
                      )
                      .finally(() => setBusy(false));
                  }}
                >
                  Сохранить бокс
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy}
                  onClick={() => setBoxForm(emptyBoxForm())}
                >
                  Сброс формы
                </button>
              </div>
            </section>

            <section className="admin-section admin-inbox-section">
              <h3>Письма игроков и жалобы</h3>
              <p className="community-hint">
                Сюда приходит «Написать разработчику» из чата сообщества.
              </p>
              <div className="community-log admin-log admin-inbox">
                {(
                  inbox?.feedback as
                    | Array<{ login?: string; text?: string; at?: string }>
                    | undefined
                )?.map((f, i) => (
                  <div key={`f-${i}`} className="community-msg">
                    <strong>
                      Письмо · {f.login}
                      {f.at
                        ? ` · ${new Date(f.at).toLocaleString()}`
                        : ""}
                    </strong>
                    <span>{f.text}</span>
                  </div>
                ))}
                {(
                  inbox?.reports as
                    | Array<{ byLogin?: string; reason?: string }>
                    | undefined
                )?.map((r, i) => (
                  <div key={`r-${i}`} className="community-msg">
                    <strong>Жалоба от {r.byLogin}</strong>
                    <span>{r.reason}</span>
                  </div>
                ))}
                {(inbox?.mutes || []).map((m) => (
                  <div key={m.userId} className="community-msg">
                    <strong>Заглушка чата · {m.login}</strong>
                    <span>
                      до {new Date(m.until).toLocaleString()} · {m.reason}
                    </span>
                  </div>
                ))}
                {!inbox?.feedback?.length &&
                !inbox?.reports?.length &&
                !(inbox?.mutes || []).length ? (
                  <p className="hint">Пока пусто — писем и жалоб нет.</p>
                ) : null}
              </div>
            </section>

            <section className="admin-section">
              <h3>Карточка игрока</h3>
              <p className="community-hint">
                Кликни игрока в списке ниже или введи логин и открой карточку.
              </p>
              <div className="admin-row">
                <input
                  value={actionLogin}
                  placeholder="логин игрока"
                  onChange={(e) => setActionLogin(e.target.value)}
                />
                <button
                  type="button"
                  className="primary"
                  disabled={playerBusy || !key || !actionLogin.trim()}
                  onClick={() => {
                    if (!key) return;
                    void loadPlayerCard(key, actionLogin);
                  }}
                >
                  Открыть
                </button>
              </div>
              {playerCard ? (
                <div className="admin-player-card">
                  <p>
                    <strong>
                      {playerCard.login}
                      {playerCard.displayName
                        ? ` · ${playerCard.displayName}`
                        : ""}
                    </strong>
                    {" · "}ур.{playerCard.level} · {playerCard.gold}🪙 ·{" "}
                    {playerCard.diamonds}💎
                    {playerCard.homeFaction
                      ? ` · ${playerCard.homeFaction}`
                      : ""}
                  </p>
                  <p className="community-hint">
                    Вход:{" "}
                    {playerCard.lastLoginAt
                      ? new Date(playerCard.lastLoginAt).toLocaleString()
                      : "—"}
                    {" · "}коллекция {playerCard.collectionCount}
                    {" · "}разлок {playerCard.unlockedCount}
                    {" · "}троп побед {playerCard.schoolTrailWins}
                    {" · "}почта {playerCard.mailAttention}/{playerCard.mailTotal}
                  </p>
                  <p className="community-hint">
                    Pending: +{playerCard.pendingGold}🪙 +{playerCard.pendingDiamonds}💎
                    {playerCard.pendingCards
                      ? ` · карт ${playerCard.pendingCards}`
                      : ""}
                    {playerCard.pvpBanned ? " · бан PvP" : ""}
                    {playerCard.chatMutedUntil &&
                    playerCard.chatMutedUntil > Date.now()
                      ? " · мут чата"
                      : ""}
                    {playerCard.pendingWipeOwned ? " · wipe" : ""}
                    {playerCard.pendingBackToTrails ? " · в тропы" : ""}
                    {playerCard.pendingResetCampaign ? " · сброс тропы" : ""}
                  </p>
                  <p className="community-hint">
                    Оплаты 90д: {playerCard.paidCount90d} · ₽
                    {playerCard.paidRub90d} · +{playerCard.paidDiamonds90d}💎
                  </p>
                  {playerCard.recentPayments.length > 0 ? (
                    <div className="community-log admin-log">
                      {playerCard.recentPayments.map((p, i) => (
                        <div key={`${p.orderId || i}`} className="community-msg">
                          <strong>
                            ₽{p.amountRub}
                            {p.paidAt
                              ? ` · ${new Date(p.paidAt).toLocaleString()}`
                              : ""}
                          </strong>
                          <span>
                            {p.boxId || p.packId || "pack"} · +{p.diamonds}💎
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {playerCard.snapshots.length > 0 ? (
                    <p className="community-hint">
                      Снимков: {playerCard.snapshots.length}
                      {playerCard.snapshots[0]?.at
                        ? ` · последний ${new Date(
                            playerCard.snapshots[0].at,
                          ).toLocaleString()}`
                        : ""}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>

            <section className="admin-section">
              <h3>Действия по логину</h3>
              <input
                value={actionLogin}
                placeholder="логин игрока"
                onChange={(e) => setActionLogin(e.target.value)}
              />
              <div className="admin-row">
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !actionLogin.trim()}
                  onClick={() => void doClearBan()}
                >
                  Снять бан PvP
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy || !actionLogin.trim()}
                  onClick={() => void doResetCampaign()}
                >
                  Сбросить кампанию
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy || !actionLogin.trim()}
                  onClick={() => void doBackToTrails()}
                >
                  В тропы школ
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy || !actionLogin.trim()}
                  onClick={() => void doWipeOwned()}
                >
                  Полный сброс
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !actionLogin.trim()}
                  onClick={() => void doRestoreOwned()}
                >
                  Откат из снимка
                </button>
              </div>
              <p className="hint">
                «В тропы школ» — логин/пароль/ник остаются, мир обнуляется
                (оракул, уровень, осколки, тропы). Полный сброс также сносит
                ник. «Откат из снимка» — последний бэкап на сервере.
              </p>
            </section>

            <p className="community-hint">
              Игровая почта (конвертик у игрока) — ниже. Жалобы игроков — вверху.
              Тихое начисление без письма — блок «Начислить».
            </p>

            <section className="admin-section">
              <h3>Рассылка всем</h3>
              <p className="community-hint">
                Техработы, акции, патчи — шаблон → правишь текст → отправка.
                У игроков мигает ✉ в хабе.
              </p>
              <div className="admin-broadcast-templates">
                {BROADCAST_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.kind}
                    type="button"
                    className={`ghost admin-tpl-btn${
                      broadcastKind === tpl.kind ? " is-on" : ""
                    }`}
                    disabled={busy}
                    onClick={() => applyBroadcastTemplate(tpl)}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
              <input
                value={broadcastSubject}
                placeholder="тема"
                onChange={(e) => setBroadcastSubject(e.target.value)}
              />
              <textarea
                className="admin-mail-body"
                value={broadcastBody}
                placeholder="текст рассылки"
                rows={6}
                onChange={(e) => setBroadcastBody(e.target.value)}
              />
              <div className="admin-grid admin-grid-2">
                <input
                  value={broadcastGold}
                  placeholder="золото во вложении (0)"
                  inputMode="numeric"
                  onChange={(e) => setBroadcastGold(e.target.value)}
                />
                <input
                  value={broadcastDia}
                  placeholder="алмазы во вложении (0)"
                  inputMode="numeric"
                  onChange={(e) => setBroadcastDia(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="primary"
                disabled={
                  busy ||
                  (!broadcastSubject.trim() &&
                    !broadcastBody.trim() &&
                    !(Number(broadcastGold) > 0) &&
                    !(Number(broadcastDia) > 0))
                }
                onClick={() => void doBroadcast()}
              >
                Отправить всем
                {stats?.registered != null ? ` (${stats.registered})` : ""}
              </button>
            </section>

            <section className="admin-section">
              <h3>Письмо игроку</h3>
              <p className="community-hint">
                Появится в конвертике. Можно вложить золото/алмазы — игрок
                заберёт кнопкой «Забрать».
              </p>
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={mailAll}
                  onChange={(e) => setMailAll(e.target.checked)}
                />
                Всем игрокам
              </label>
              {!mailAll ? (
                <input
                  value={mailLogin}
                  placeholder="логин игрока"
                  onChange={(e) => setMailLogin(e.target.value)}
                />
              ) : null}
              <input
                value={mailSubject}
                placeholder="тема"
                onChange={(e) => setMailSubject(e.target.value)}
              />
              <textarea
                className="admin-mail-body"
                value={mailBody}
                placeholder="текст письма"
                rows={3}
                onChange={(e) => setMailBody(e.target.value)}
              />
              <div className="admin-grid admin-grid-2">
                <input
                  value={mailGold}
                  placeholder="золото во вложении"
                  inputMode="numeric"
                  onChange={(e) => setMailGold(e.target.value)}
                />
                <input
                  value={mailDia}
                  placeholder="алмазы во вложении"
                  inputMode="numeric"
                  onChange={(e) => setMailDia(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="primary"
                disabled={busy || (!mailAll && !mailLogin.trim())}
                onClick={() => void doSendMail()}
              >
                Отправить письмо
              </button>
            </section>

            <section className="admin-section">
              <h3>Начислить</h3>
              <div className="admin-grid">
                <input
                  value={grantLogin}
                  placeholder="логин игрока"
                  onChange={(e) => setGrantLogin(e.target.value)}
                />
                <input
                  value={grantGold}
                  placeholder="золото"
                  inputMode="numeric"
                  onChange={(e) => setGrantGold(e.target.value)}
                />
                <input
                  value={grantDia}
                  placeholder="алмазы"
                  inputMode="numeric"
                  onChange={(e) => setGrantDia(e.target.value)}
                />
                <input
                  value={grantNote}
                  placeholder="заметка"
                  onChange={(e) => setGrantNote(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="primary"
                disabled={busy || !grantLogin.trim()}
                onClick={() => void doGrant()}
              >
                Выдать награду
              </button>
            </section>

            <section className="admin-section">
              <h3>Заглушить чат</h3>
              <p className="community-hint">
                Игрок не сможет писать в общий чат указанное число минут.
              </p>
              <div className="admin-grid admin-grid-2">
                <input
                  value={muteLogin}
                  placeholder="логин"
                  onChange={(e) => setMuteLogin(e.target.value)}
                />
                <input
                  value={muteMin}
                  placeholder="минуты"
                  inputMode="numeric"
                  onChange={(e) => setMuteMin(e.target.value)}
                />
              </div>
              <div className="admin-row">
                <button
                  type="button"
                  className="ghost"
                  disabled={busy || !muteLogin.trim()}
                  onClick={() => void doMute()}
                >
                  Заглушить
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy || !muteLogin.trim() || !key}
                  onClick={() => {
                    if (!key) return;
                    setBusy(true);
                    void apiAdminUnmute(key, muteLogin.trim())
                      .then(async (r) => {
                        setStatus(r.message);
                        await refresh(key);
                      })
                      .catch((e) =>
                        setStatus(
                          e instanceof Error
                            ? e.message
                            : "Не удалось снять заглушку",
                        ),
                      )
                      .finally(() => setBusy(false));
                  }}
                >
                  Вернуть чат
                </button>
              </div>
            </section>

            <section className="admin-section">
              <h3>Игроки</h3>
              <div className="community-compose">
                <input
                  value={q}
                  placeholder="поиск логина…"
                  onChange={(e) => setQ(e.target.value)}
                />
                <button
                  type="button"
                  className="ghost"
                  disabled={busy || !key}
                  onClick={() => {
                    if (!key) return;
                    setBusy(true);
                    void refresh(key)
                      .catch((e) =>
                        setStatus(e instanceof Error ? e.message : "Ошибка"),
                      )
                      .finally(() => setBusy(false));
                  }}
                >
                  ↻
                </button>
              </div>
              <div className="community-log admin-log">
                {users.map((u) => (
                  <button
                    type="button"
                    key={u.id}
                    className="admin-user"
                    onClick={() => {
                      setGrantLogin(u.login);
                      setMuteLogin(u.login);
                      setActionLogin(u.login);
                      setMailLogin(u.login);
                      setMailAll(false);
                      if (key) void loadPlayerCard(key, u.login);
                    }}
                  >
                    <strong>
                      {u.login}
                      {u.dormant ? " · сон" : ""}
                      {u.chatMutedUntil && u.chatMutedUntil > Date.now()
                        ? " · чат заглушен"
                        : ""}
                      {u.pvpBanned ? " · бан PvP" : ""}
                      {u.pendingResetCampaign ? " · сброс тропы" : ""}
                      {u.pendingWipeOwned ? " · полный сброс" : ""}
                      {u.pendingBackToTrails ? " · назад в тропы" : ""}
                      {u.snapshots ? ` · снимков ${u.snapshots}` : ""}
                    </strong>
                    <span className="inline-icos">
                      {u.displayName || "—"} · ур.{u.level} · {u.gold}{" "}
                      <GameIcon name="gold" size={12} /> {u.diamonds}{" "}
                      <GameIcon name="diamond" size={12} />
                      {u.lastLoginAt
                        ? ` · ${new Date(u.lastLoginAt).toLocaleString()}`
                        : ""}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <button
              type="button"
              className="ghost"
              onClick={() => {
                setAdminKey(null);
                setKey(null);
              }}
            >
              Выйти из админки
            </button>
          </>
        )}

        {status ? <p className="community-status">{status}</p> : null}
      </div>
    </div>
  );
}
