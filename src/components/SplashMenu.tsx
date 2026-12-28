import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CommunityPanel } from "./CommunityPanel";
import { MailboxPanel } from "./MailboxPanel";
import { OwnerBoostPanel } from "./OwnerBoostPanel";
import { apiMailList, type ApiUser, type LiveOpsFlags } from "../game/api";
import {
  getLiveOpsFlags,
  refreshLiveOpsFlags,
} from "../game/liveOps";
import { useAdminDebugSession } from "../game/useAdminDebugSession";
import { getToken } from "../game/session";
import {
  getMusicVolume,
  getSfxVolume,
  isMusicMuted,
  isSfxMuted,
  setMusicMuted,
  setMusicVolume,
  setSfxMuted,
  setSfxVolume,
  startMenuMusic,
  unlockSfx,
} from "../game/sfx";
import type { OwnedState } from "../game/types";
import { GameIcon } from "./GameIcon";

/**
 * Заставка + слайды (ASCII в путях).
 * Первый кадр — школы по кругу (оригинал). Новая «колонки» лежит в архиве:
 * /archive/splash-elements-desktop.jpg
 */
const SPLASH_SLIDES = [
  "/splash-elements-v2.jpg?v=7",
  "/splash-slides/valkyrie-hi.png?v=2",
  "/splash-slides/kraken-hi.png?v=4",
  "/splash-slides/vampire-hi.png?v=2",
  "/splash-slides/ent-hi.png?v=2",
  "/splash-slides/inferno-hi.png?v=2",
  "/splash-slides/triton-hi.png?v=2",
];

/** Фон подменю «Ежедневные миссии» (тропа / арена / задания). */
const SPLASH_DAILIES_BG = "/splash-dailies.webp?v=7";

const SLIDE_MS = 7000;

type HubLabelId = "quests" | "trail" | "arena";

type HubLabelLayout = {
  left: number;
  top: number;
  rotate: number;
};

type HubLayout = Record<HubLabelId, HubLabelLayout>;

const HUB_LAYOUT_KEY = "orakul-dailies-hub-layout-v2";

const HUB_LAYOUT_DEFAULT: HubLayout = {
  quests: { left: 20, top: 36.5, rotate: 4.4 },
  trail: { left: 50.4, top: 37.1, rotate: 0 },
  arena: { left: 86.5, top: 53.6, rotate: 0 },
};

const HUB_LABEL_TITLE: Record<HubLabelId, string> = {
  quests: "ЗАДАНИЯ",
  trail: "ТРОПА",
  arena: "АРЕНА",
};

function loadHubLayout(): HubLayout {
  try {
    const raw = localStorage.getItem(HUB_LAYOUT_KEY);
    if (!raw) return { ...HUB_LAYOUT_DEFAULT, quests: { ...HUB_LAYOUT_DEFAULT.quests }, trail: { ...HUB_LAYOUT_DEFAULT.trail }, arena: { ...HUB_LAYOUT_DEFAULT.arena } };
    const parsed = JSON.parse(raw) as Partial<HubLayout>;
    const next = { ...HUB_LAYOUT_DEFAULT };
    for (const id of Object.keys(HUB_LAYOUT_DEFAULT) as HubLabelId[]) {
      const row = parsed[id];
      if (!row) continue;
      next[id] = {
        left: Number.isFinite(Number(row.left)) ? Number(row.left) : HUB_LAYOUT_DEFAULT[id].left,
        top: Number.isFinite(Number(row.top)) ? Number(row.top) : HUB_LAYOUT_DEFAULT[id].top,
        rotate: Number.isFinite(Number(row.rotate)) ? Number(row.rotate) : HUB_LAYOUT_DEFAULT[id].rotate,
      };
    }
    return next;
  } catch {
    return {
      quests: { ...HUB_LAYOUT_DEFAULT.quests },
      trail: { ...HUB_LAYOUT_DEFAULT.trail },
      arena: { ...HUB_LAYOUT_DEFAULT.arena },
    };
  }
}

/** На ПК кадр замка — квадрат, как главное меню. Координаты хранятся от полного портрета 1280. */
const HUB_DESKTOP_CROP_TOP = 180;
const HUB_DESKTOP_CROP_H = 720;
const HUB_PORTRAIT_H = 1280;

function hubTopForView(top: number, wide: boolean): number {
  if (!wide) return top;
  return (((top / 100) * HUB_PORTRAIT_H - HUB_DESKTOP_CROP_TOP) / HUB_DESKTOP_CROP_H) * 100;
}

function hubLabelStyle(layout: HubLabelLayout, wide: boolean): CSSProperties {
  const rot = layout.rotate ? ` rotate(${layout.rotate}deg)` : "";
  return {
    left: `${layout.left}%`,
    top: `${hubTopForView(layout.top, wide)}%`,
    transform: `translate(-50%, -50%)${rot}`,
  };
}

type Panel = "root" | "solo";

type Props = {
  onSolo: () => void;
  onArena: () => void;
  /** Глобальная карта «Война фракций». */
  onFactionWar?: () => void;
  onMulti: () => void;
  onCabinet: () => void;
  onCollection: () => void;
  onDailies: () => void;
  /** Тропы вкуса школ (онбординг / витрина). */
  onOraclePath?: () => void;
  /** Пересмотреть пролог. */
  onRewatchPrologue?: () => void;
  onDev?: () => void;
  showDev?: boolean;
  onLogout: () => void;
  heroName: string;
  displayName: string;
  gold?: number;
  diamonds?: number;
  owned: OwnedState;
  onOwnedChange: (next: OwnedState) => void;
  /** После забора вложения из почты. */
  onMailUser?: (user: ApiUser) => void;
  initialMailUnread?: number;
  /** Вернуться сразу в подменю ежедневных миссий (после арены/тропы/заданий). */
  openSoloPanel?: boolean;
  onOpenSoloPanelConsumed?: () => void;
};

export function SplashMenu({
  onSolo,
  onArena,
  onFactionWar,
  onMulti,
  onCabinet,
  onCollection,
  onDailies,
  onOraclePath,
  onRewatchPrologue,
  onDev,
  showDev,
  onLogout,
  gold = 0,
  diamonds = 0,
  owned,
  onOwnedChange,
  onMailUser,
  initialMailUnread = 0,
  openSoloPanel = false,
  onOpenSoloPanelConsumed,
}: Props) {
  const seeker = !owned.homeFaction;
  const [index, setIndex] = useState(0);
  const [panel, setPanel] = useState<Panel>("root");
  const adminDebug = useAdminDebugSession();
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!openSoloPanel) return;
    setPanel("solo");
    onOpenSoloPanelConsumed?.();
  }, [openSoloPanel, onOpenSoloPanelConsumed]);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [mailboxOpen, setMailboxOpen] = useState(false);
  const [mailUnread, setMailUnread] = useState(initialMailUnread);
  const [boostOpen, setBoostOpen] = useState(false);
  const [musicOff, setMusicOff] = useState(() => isMusicMuted());
  const [sfxOff, setSfxOff] = useState(() => isSfxMuted());
  const [musicVol, setMusicVol] = useState(() => getMusicVolume());
  const [sfxVol, setSfxVol] = useState(() => getSfxVolume());
  const settingsRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [hubLayout, setHubLayout] = useState<HubLayout>(() => loadHubLayout());
  const [hubTuneOpen, setHubTuneOpen] = useState(false);
  const [hubTuneClicks, setHubTuneClicks] = useState(false);
  const [hubWide, setHubWide] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 769px)").matches,
  );

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 769px)");
    const sync = () => setHubWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const [liveOps, setLiveOps] = useState<LiveOpsFlags>(() => getLiveOpsFlags());

  useEffect(() => {
    void refreshLiveOpsFlags().then(setLiveOps);
    const id = window.setInterval(() => {
      void refreshLiveOpsFlags(true).then(setLiveOps);
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (panel !== "solo") return;
    try {
      localStorage.setItem(HUB_LAYOUT_KEY, JSON.stringify(hubLayout));
    } catch {
      /* ignore */
    }
  }, [hubLayout, panel]);

  useEffect(() => {
    if (!adminDebug.active) {
      setHubTuneOpen(false);
      setHubTuneClicks(false);
    }
  }, [adminDebug.active]);

  const setHubField = (
    id: HubLabelId,
    field: keyof HubLabelLayout,
    value: number,
  ) => {
    setHubLayout((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  };

  const copyHubLayoutCss = async () => {
    const lines = (Object.keys(hubLayout) as HubLabelId[]).map((id) => {
      const L = hubLayout[id];
      const rot = L.rotate ? ` rotate(${L.rotate}deg)` : "";
      return `.dailies-hub-${id} { left: ${L.left}%; top: ${L.top}%; transform: translate(-50%, -50%)${rot}; }`;
    });
    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      window.alert("Координаты скопированы в буфер.");
    } catch {
      window.prompt("Скопируй вручную:", text);
    }
  };

  useEffect(() => {
    if (panel !== "root") return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % SPLASH_SLIDES.length);
    }, SLIDE_MS);
    return () => window.clearInterval(id);
  }, [panel]);

  useEffect(() => {
    if (panel !== "root") return;
    const sync = () => {
      const el = actionsRef.current;
      const splash = el?.closest(".splash") as HTMLElement | null;
      if (!el || !splash) return;
      splash.style.setProperty("--menu-blur-top", `${Math.max(0, Math.round(el.getBoundingClientRect().top))}px`);
    };
    sync();
    const el = actionsRef.current;
    const observer = el ? new ResizeObserver(sync) : null;
    if (el && observer) observer.observe(el);
    window.addEventListener("resize", sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [panel]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onDoc = (e: PointerEvent) => {
      const el = settingsRef.current;
      if (el && !el.contains(e.target as Node)) setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [settingsOpen]);

  useEffect(() => {
    setMailUnread(initialMailUnread);
  }, [initialMailUnread]);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    const beat = () => {
      void apiMailList(token)
        .then((r) => {
          if (!cancelled) setMailUnread(r.unread);
        })
        .catch(() => {
          /* сеть */
        });
    };
    beat();
    const id = window.setInterval(beat, 45_000);
    const onVis = () => {
      if (document.visibilityState === "visible") beat();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <div className={`splash${panel === "solo" ? " is-dailies-menu" : ""}`}>
      <div className="splash-stage" aria-hidden>
        {panel === "solo" ? (
          <div className="splash-slide is-on is-dailies" />
        ) : (
          SPLASH_SLIDES.map((src, i) => (
            <div
              key={src}
              className={`splash-slide is-portrait ${i === index ? "is-on" : ""}`}
              style={{ backgroundImage: `url("${src}")` }}
            />
          ))
        )}
        {panel === "solo" ? null : (
          <>
            {SPLASH_SLIDES.map((src, i) => (
              <div
                key={`soft-${src}`}
                className={`splash-soft-blur ${i === index ? "is-on" : ""}`}
              >
                <div
                  className="splash-soft-blur-img is-portrait"
                  style={{ backgroundImage: `url("${src}")` }}
                />
              </div>
            ))}
            <div className="splash-veil" />
            <div className="splash-embers" />
          </>
        )}
      </div>

      <div className="splash-top-right">
        <div className="splash-wallet" data-tut="hub-wallet" title="Кошелёк">
          <span className="wallet-chip gold">
            <GameIcon name="gold" size={16} /> {gold}
          </span>
          <span className="wallet-chip dia">
            <GameIcon name="diamond" size={16} /> {diamonds}
          </span>
        </div>
        <button
          type="button"
          className={`splash-logout ghost splash-mail-btn ${
            mailUnread > 0 ? "is-blink" : ""
          }`}
          title={
            mailUnread > 0
              ? `Почта · непрочитанных: ${mailUnread}`
              : "Почта"
          }
          aria-label="Почта"
          onClick={() => setMailboxOpen(true)}
        >
          ✉
          {mailUnread > 0 ? (
            <span className="splash-mail-badge">{mailUnread}</span>
          ) : null}
        </button>
        <button
          type="button"
          className="splash-logout ghost"
          title="Чат и письмо разработчику"
          onClick={() => setCommunityOpen(true)}
        >
          Чат
        </button>
        <div className="splash-settings" ref={settingsRef}>
          <button
            type="button"
            className="splash-gear ghost"
            title="Настройки"
            aria-label="Настройки"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            ⚙
          </button>
          {settingsOpen ? (
            <div className="splash-settings-panel" role="menu">
              <div className="splash-audio-row">
                <button
                  type="button"
                  className={`splash-audio-btn ghost ${musicOff ? "is-off" : ""}`}
                  role="menuitem"
                  title={musicOff ? "Включить музыку" : "Выключить музыку"}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !musicOff;
                    setMusicOff(next);
                    setMusicMuted(next);
                    if (!next) {
                      unlockSfx();
                      void startMenuMusic();
                    }
                  }}
                >
                  <span className="splash-audio-ico" aria-hidden>
                    {musicOff ? "🔇" : "🎵"}
                  </span>
                  <span>Музыка</span>
                </button>
                <input
                  type="range"
                  className="splash-vol"
                  min={0}
                  max={100}
                  value={Math.round(musicVol * 100)}
                  aria-label="Громкость музыки"
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setMusicVol(v);
                    setMusicVolume(v);
                    if (v > 0 && musicOff) {
                      setMusicOff(false);
                      setMusicMuted(false);
                      unlockSfx();
                      void startMenuMusic();
                    }
                  }}
                />
              </div>
              <div className="splash-audio-row">
                <button
                  type="button"
                  className={`splash-audio-btn ghost ${sfxOff ? "is-off" : ""}`}
                  role="menuitem"
                  title={sfxOff ? "Включить звуки" : "Выключить звуки"}
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = !sfxOff;
                    setSfxOff(next);
                    setSfxMuted(next);
                  }}
                >
                  <span className="splash-audio-ico" aria-hidden>
                    {sfxOff ? "🔇" : "🔊"}
                  </span>
                  <span>Звуки</span>
                </button>
                <input
                  type="range"
                  className="splash-vol"
                  min={0}
                  max={100}
                  value={Math.round(sfxVol * 100)}
                  aria-label="Громкость звуков"
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setSfxVol(v);
                    setSfxVolume(v);
                    if (v > 0 && sfxOff) {
                      setSfxOff(false);
                      setSfxMuted(false);
                    }
                  }}
                />
              </div>
              {onOraclePath ? (
                <button
                  type="button"
                  className="splash-audio-btn ghost"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSettingsOpen(false);
                    onOraclePath();
                  }}
                >
                  Путь оракула
                </button>
              ) : null}
              {onRewatchPrologue ? (
                <button
                  type="button"
                  className="splash-audio-btn ghost"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSettingsOpen(false);
                    onRewatchPrologue();
                  }}
                >
                  Смотреть пролог
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <button type="button" className="splash-logout ghost" onClick={onLogout}>
          Выйти
        </button>
      </div>

      {panel === "solo" ? (
        <div className="dailies-hub" aria-label="Ежедневные миссии">
          <div
            className="dailies-hub-frame"
            style={{ backgroundImage: `url("${SPLASH_DAILIES_BG}")` }}
          >
            {liveOps.announcement.trim() ? (
              <p className="dailies-hub-announce" role="status">
                {liveOps.announcement.trim()}
              </p>
            ) : null}
            <button
              type="button"
              className="dailies-hub-plaque dailies-hub-trail"
              style={hubLabelStyle(hubLayout.trail, hubWide)}
              disabled={!liveOps.campaignEnabled}
              onClick={() => {
                if (hubTuneOpen && !hubTuneClicks) return;
                if (!liveOps.campaignEnabled) {
                  window.alert("Тропа временно закрыта.");
                  return;
                }
                onSolo();
              }}
            >
              <span>Тропа</span>
              <span>испытаний</span>
            </button>
            <button
              type="button"
              className="dailies-hub-plaque dailies-hub-quests"
              data-tut="hub-dailies"
              style={hubLabelStyle(hubLayout.quests, hubWide)}
              onClick={() => {
                if (hubTuneOpen && !hubTuneClicks) return;
                onDailies();
              }}
            >
              Задания
            </button>
            <button
              type="button"
              className="dailies-hub-plaque dailies-hub-arena"
              style={hubLabelStyle(hubLayout.arena, hubWide)}
              disabled={!liveOps.arenaEnabled}
              onClick={() => {
                if (hubTuneOpen && !hubTuneClicks) return;
                if (!liveOps.arenaEnabled) {
                  window.alert("Арена временно закрыта.");
                  return;
                }
                onArena();
              }}
            >
              Арена
            </button>
            <button
              type="button"
              className="dailies-hub-plaque dailies-hub-back"
              onClick={() => setPanel("root")}
            >
              ← Назад
            </button>
          </div>

          {adminDebug.active ? (
          <div className="dailies-hub-tune">
            <button
              type="button"
              className="dailies-hub-tune-toggle"
              onClick={() => setHubTuneOpen((v) => !v)}
            >
              {hubTuneOpen
                ? "Скрыть настройку"
                : `Настроить надписи · ${Math.ceil(adminDebug.remainingMs / 60000)}м`}
            </button>
            {hubTuneOpen ? (
              <div className="dailies-hub-tune-panel">
                <p className="dailies-hub-tune-hint">
                  Двигай ползунки — надписи сразу на картинке. Пока панель
                  открыта, клики по надписям выключены (включи ниже).
                </p>
                <label className="dailies-hub-tune-check">
                  <input
                    type="checkbox"
                    checked={hubTuneClicks}
                    onChange={(e) => setHubTuneClicks(e.target.checked)}
                  />
                  Клики по надписям работают
                </label>
                {(Object.keys(HUB_LABEL_TITLE) as HubLabelId[]).map((id) => {
                  const L = hubLayout[id];
                  return (
                    <div key={id} className="dailies-hub-tune-row">
                      <strong>{HUB_LABEL_TITLE[id]}</strong>
                      <label>
                        X {L.left.toFixed(1)}%
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={0.1}
                          value={L.left}
                          onChange={(e) =>
                            setHubField(id, "left", Number(e.target.value))
                          }
                        />
                      </label>
                      <label>
                        Y {L.top.toFixed(1)}%
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={0.1}
                          value={L.top}
                          onChange={(e) =>
                            setHubField(id, "top", Number(e.target.value))
                          }
                        />
                      </label>
                      <label>
                        Наклон {L.rotate.toFixed(1)}°
                        <input
                          type="range"
                          min={-20}
                          max={20}
                          step={0.1}
                          value={L.rotate}
                          onChange={(e) =>
                            setHubField(id, "rotate", Number(e.target.value))
                          }
                        />
                      </label>
                    </div>
                  );
                })}
                <div className="dailies-hub-tune-actions">
                  <button type="button" className="ghost" onClick={copyHubLayoutCss}>
                    Копировать CSS
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      setHubLayout({
                        quests: { ...HUB_LAYOUT_DEFAULT.quests },
                        trail: { ...HUB_LAYOUT_DEFAULT.trail },
                        arena: { ...HUB_LAYOUT_DEFAULT.arena },
                      })
                    }
                  >
                    Сброс
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          ) : null}
        </div>
      ) : (
        <div className="splash-content">
          <p className="splash-eyebrow">
            <span>Карточные дуэли</span>
          </p>
          <h1 className="splash-brand">Might of Orakul</h1>
          {liveOps.announcement.trim() ? (
            <p className="splash-announce" role="status">
              {liveOps.announcement.trim()}
            </p>
          ) : null}
          <div ref={actionsRef} className="splash-actions is-pics" data-panel="root">
            <button
              type="button"
              className="splash-pic is-lead"
              disabled={!liveOps.pvpEnabled}
              onClick={() => {
                if (!liveOps.pvpEnabled) {
                  window.alert("Дуэли временно закрыты.");
                  return;
                }
                if (seeker) {
                  window.alert("Дуэли откроются после выбора школы.");
                  return;
                }
                onMulti();
              }}
            >
              <img src="/menu/duel.webp" alt="" />
              <span>Дуэль</span>
            </button>
            <button
              type="button"
              className="splash-pic is-lead"
              data-tut="hub-dailies"
              onClick={() => setPanel("solo")}
            >
              <img src="/menu/dailies.png?v=4" alt="" />
              <span>Ежедневные задания</span>
            </button>
            {onFactionWar ? (
              <button
                type="button"
                className="splash-pic is-rest"
                disabled={!liveOps.factionWarEnabled}
                onClick={() => {
                  if (!liveOps.factionWarEnabled) {
                    window.alert("Война фракций временно закрыта.");
                    return;
                  }
                  if (seeker) {
                    window.alert("Война фракций — после выбора школы.");
                    return;
                  }
                  onFactionWar();
                }}
              >
                <img src="/menu/war.webp" alt="" />
                <span>Война фракций</span>
              </button>
            ) : null}
            <button
              type="button"
              className="splash-pic is-rest"
              data-tut="hub-cabinet"
              onClick={onCabinet}
            >
              <img src="/menu/cabinet.webp?v=2" alt="" />
              <span>Личный кабинет</span>
            </button>
            <button
              type="button"
              className="splash-pic is-rest"
              data-tut="hub-shop"
              disabled={!liveOps.shopEnabled}
              onClick={() => {
                if (!liveOps.shopEnabled) {
                  window.alert("Магазин временно закрыт.");
                  return;
                }
                if (seeker) {
                  window.alert("Магазин — после выбора школы.");
                  return;
                }
                onCollection();
              }}
            >
              <img src="/menu/cards.webp?v=4" alt="" />
              <span>Карты</span>
            </button>
            {showDev && onDev ? (
              <button type="button" className="ghost large" onClick={onDev}>
                🧪 Тест оракулов
              </button>
            ) : null}
          </div>
          <div className="splash-dots" aria-hidden>
            {SPLASH_SLIDES.map((_, i) => (
              <span key={i} className={i === index ? "on" : ""} />
            ))}
          </div>
        </div>
      )}

      <MailboxPanel
        open={mailboxOpen}
        onClose={() => setMailboxOpen(false)}
        onUnreadChange={setMailUnread}
        onClaimedUser={onMailUser}
      />
      <CommunityPanel
        open={communityOpen}
        onClose={() => setCommunityOpen(false)}
        screenHint="menu"
        onOwnerBoostCode={() => setBoostOpen(true)}
      />
      <OwnerBoostPanel
        open={boostOpen}
        owned={owned}
        onApply={onOwnedChange}
        onClose={() => setBoostOpen(false)}
      />
    </div>
  );
}
