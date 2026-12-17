import { useEffect, useRef, useState } from "react";
import { getMusicVolume, stopMenuMusic, unlockSfx } from "../game/sfx";
import { PROLOGUE_VIDEO } from "../game/prologue";

type Props = {
  displayName: string;
  /** Повторный просмотр из настроек — не «первый раз». */
  rewatch?: boolean;
  onDone: () => void;
};

function lockLandscape(): void {
  const ori = screen.orientation as ScreenOrientation & {
    lock?: (orientation: string) => Promise<void>;
  };
  if (typeof ori?.lock !== "function") return;
  void ori.lock("landscape").catch(() => undefined);
}

function unlockOrientation(): void {
  try {
    screen.orientation?.unlock?.();
  } catch {
    /* ignore */
  }
}

/**
 * Лор-ролик перед входом: горизонтальный кадр + звук с ролика.
 * Старт по нажатию — иначе мобильный браузер режет звук.
 */
export function PrologueScreen({ displayName, rewatch = false, onDone }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState(false);
  const who = displayName.trim() || "Искатель";

  const finish = () => {
    unlockOrientation();
    const v = videoRef.current;
    if (v) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
    onDone();
  };

  useEffect(() => {
    stopMenuMusic();
    return () => {
      unlockOrientation();
      const v = videoRef.current;
      if (v) v.pause();
    };
  }, []);

  const startPlayback = () => {
    const v = videoRef.current;
    if (!v) return;
    unlockSfx();
    lockLandscape();
    // Лор со своим звуком — не привязываем к mute меню.
    v.muted = false;
    v.volume = Math.max(0.35, Math.min(1, getMusicVolume() || 0.7));
    setStarted(true);
    void v.play().catch(() => {
      // Редкий отказ — ещё раз после жеста.
      v.muted = false;
      void v.play().catch(() => setFailed(true));
    });
  };

  if (failed) {
    return (
      <div className="prologue-screen prologue-video-screen">
        <div className="prologue-landscape">
          <div className="prologue-top">
            <button
              type="button"
              className="ghost prologue-skip"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                finish();
              }}
            >
              Пропустить
            </button>
          </div>
          <div className="prologue-stage">
            <div className="prologue-veil" />
            <div className="prologue-copy">
              <p className="prologue-eyebrow">{rewatch ? "Пролог" : who}</p>
              <h1 className="prologue-title">Врата оракула</h1>
              <p className="prologue-body">
                Ролик не загрузился. Можно продолжить без него.
              </p>
              <div className="prologue-actions">
                <button
                  type="button"
                  className="primary large"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    finish();
                  }}
                >
                  {rewatch ? "Закрыть" : "К пути оракула"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="prologue-screen prologue-video-screen">
      <div className="prologue-landscape">
        <div className="prologue-top">
          <button
            type="button"
            className="ghost prologue-skip"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              finish();
            }}
          >
            Пропустить
          </button>
        </div>

        <video
          ref={videoRef}
          className="prologue-video"
          src={PROLOGUE_VIDEO}
          playsInline
          preload="auto"
          onEnded={finish}
          onError={() => setFailed(true)}
        />

        {!started ? (
          <button
            type="button"
            className="prologue-tap-play"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              startPlayback();
            }}
          >
            <span className="prologue-tap-label">
              {rewatch ? "Смотреть пролог" : "Смотреть"}
            </span>
            <span className="prologue-tap-hint">со звуком · горизонтально</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
