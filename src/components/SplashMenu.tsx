import { useEffect, useRef, useState } from "react";
import { CommunityPanel } from "./CommunityPanel";
import { MailboxPanel } from "./MailboxPanel";
import { OwnerBoostPanel } from "./OwnerBoostPanel";
import { apiMailList, type ApiUser } from "../game/api";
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
  stopMenuMusic,
  unlockSfx,
} from "../game/sfx";
import type { OwnedState } from "../game/types";
import { GameIcon } from "./GameIcon";

/** Горизонтальный ролик заставки (звук в файле). */
export const SPLASH_INTRO_VIDEO = "/splash/splash-intro.mp4?v=1";

/**
 * Запасные слайды, если видео не загрузилось.
 * Первый кадр — школы по кругу.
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

const SLIDE_MS = 7000;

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
  /** Секрет: 7 кликов по названию игры включает тест-меню. */
  onEnableDev?: () => void;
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
  onEnableDev,
  showDev,
  onLogout,
  heroName,
  displayName,
  gold = 0,
  diamonds = 0,
  owned,
  onOwnedChange,
  onMailUser,
  initialMailUnread = 0,
}: Props) {
  const seeker = !owned.homeFaction;
  const [index, setIndex] = useState(0);
  const [panel, setPanel] = useState<Panel>("root");
  const brandClicks = useRef(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [mailboxOpen, setMailboxOpen] = useState(false);
  const [mailUnread, setMailUnread] = useState(initialMailUnread);
  const [boostOpen, setBoostOpen] = useState(false);
  const [musicOff, setMusicOff] = useState(() => isMusicMuted());
  const [sfxOff, setSfxOff] = useState(() => isSfxMuted());
  const [musicVol, setMusicVol] = useState(() => getMusicVolume());
  const [sfxVol, setSfxVol] = useState(() => getSfxVolume());
  const [videoOk, setVideoOk] = useState(true);
  const settingsRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Видео заставки вместо фоновой музыки меню.
  useEffect(() => {
    stopMenuMusic();
    const v = videoRef.current;
    if (!v) return;
    v.muted = musicOff;
    v.volume = Math.max(0, Math.min(1, musicVol));
    const tryPlay = () => {
      void v.play().catch(() => {
        /* автоплей без жеста — оставим mute и попробуем */
        v.muted = true;
        void v.play().catch(() => setVideoOk(false));
      });
    };
    tryPlay();
    return () => {
      v.pause();
    };
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = musicOff;
    v.volume = Math.max(0, Math.min(1, musicVol));
    if (!musicOff && v.paused) void v.play().catch(() => undefined);
  }, [musicOff, musicVol]);

  useEffect(() => {
    if (videoOk) return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % SPLASH_SLIDES.length);
    }, SLIDE_MS);
    return () => window.clearInterval(id);
  }, [videoOk]);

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
    <div className="splash">
      <div className="splash-stage" aria-hidden>
        {videoOk ? (
          <video
            ref={videoRef}
            className="splash-video"
            src={SPLASH_INTRO_VIDEO}
            playsInline
            loop
            preload="auto"
            onError={() => {
              setVideoOk(false);
              void startMenuMusic();
            }}
          />
        ) : (
          SPLASH_SLIDES.map((src, i) => (
            <div
              key={src}
              className={`splash-slide is-portrait ${i === index ? "is-on" : ""}`}
              style={{ backgroundImage: `url("${src}")` }}
            />
          ))
        )}
        <div className="splash-veil" />
        <div className="splash-embers" />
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
                      const vid = videoRef.current;
                      if (vid && videoOk) {
                        vid.muted = false;
                        void vid.play().catch(() => undefined);
                      } else {
                        void startMenuMusic();
                      }
                    } else {
                      const vid = videoRef.current;
                      if (vid) vid.muted = true;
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
                      const vid = videoRef.current;
                      if (vid && videoOk) {
                        vid.muted = false;
                        void vid.play().catch(() => undefined);
                      } else {
                        void startMenuMusic();
                      }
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

      <div className="splash-content">
        <p className="splash-eyebrow">
          <span>Карточные дуэли</span>
        </p>
        <h1
          className="splash-brand"
          onClick={() => {
            if (showDev || !onEnableDev) return;
            brandClicks.current += 1;
            if (brandClicks.current >= 7) {
              brandClicks.current = 0;
              onEnableDev();
            }
          }}
        >
          Might of Orakul
        </h1>
        <p className="splash-tag">
          <strong>{displayName}</strong>
          {seeker ? " · искатель" : ` · оракул ${heroName}`}
        </p>
        <div className="splash-actions" data-panel={panel}>
          {panel === "root" ? (
            <>
              <button
                type="button"
                className={seeker ? "ghost large" : "primary large"}
                onClick={() => {
                  if (seeker) {
                    window.alert("Дуэли откроются после выбора школы.");
                    return;
                  }
                  onMulti();
                }}
              >
                Дуэль · найти соперника
              </button>
              <button
                type="button"
                className={seeker ? "primary large" : "ghost large"}
                data-tut="hub-dailies"
                onClick={() => setPanel("solo")}
              >
                Ежедневные миссии
              </button>
              {onFactionWar ? (
                <button
                  type="button"
                  className="primary large"
                  onClick={() => {
                    if (seeker) {
                      window.alert("Война фракций — после выбора школы.");
                      return;
                    }
                    onFactionWar();
                  }}
                >
                  Война фракций
                </button>
              ) : null}
              <button
                type="button"
                className="ghost large"
                data-tut="hub-cabinet"
                onClick={onCabinet}
              >
                Личный кабинет
              </button>
              <button
                type="button"
                className="ghost large"
                data-tut="hub-shop"
                onClick={() => {
                  if (seeker) {
                    window.alert("Магазин — после выбора школы.");
                    return;
                  }
                  onCollection();
                }}
              >
                Магазин / колода
              </button>
              {showDev && onDev ? (
                <button type="button" className="ghost large" onClick={onDev}>
                  🧪 Тест оракулов
                </button>
              ) : null}
            </>
          ) : (
            <>
              <button
                type="button"
                className="ghost large splash-back"
                onClick={() => setPanel("root")}
              >
                ← Назад
              </button>
              <button
                type="button"
                className="ghost large"
                data-tut="hub-dailies"
                onClick={onDailies}
              >
                Ежедневные задания
              </button>
              <button type="button" className="primary large" onClick={onSolo}>
                Тропа испытаний
              </button>
              <button type="button" className="ghost large" onClick={onArena}>
                Арена · 5 боёв дня
              </button>
              <p className="splash-subhint">
                Задания дня, тропа на карте и арена из 5 боёв.
              </p>
            </>
          )}
        </div>
        <div className="splash-dots" aria-hidden>
          {SPLASH_SLIDES.map((_, i) => (
            <span key={i} className={i === index ? "on" : ""} />
          ))}
        </div>
      </div>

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
