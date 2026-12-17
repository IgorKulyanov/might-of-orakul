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
 * Лор-ролик: автостарт, только мелкая «Пропустить» в углу
 * (прячется при просмотре, снова по тапу на экран).
 */
export function PrologueScreen({ displayName, rewatch = false, onDone }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hideSkipTimer = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [skipVisible, setSkipVisible] = useState(true);
  const who = displayName.trim() || "Искатель";

  const clearHideTimer = () => {
    if (hideSkipTimer.current != null) {
      window.clearTimeout(hideSkipTimer.current);
      hideSkipTimer.current = null;
    }
  };

  const scheduleHideSkip = () => {
    clearHideTimer();
    hideSkipTimer.current = window.setTimeout(() => {
      setSkipVisible(false);
      hideSkipTimer.current = null;
    }, 2200);
  };

  const applySound = (v: HTMLVideoElement) => {
    v.muted = false;
    v.volume = Math.max(0.35, Math.min(1, getMusicVolume() || 0.7));
  };

  const finish = () => {
    clearHideTimer();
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
    unlockSfx();
    lockLandscape();
    const v = videoRef.current;
    if (!v) return;

    applySound(v);
    void v.play().catch(() => {
      // Мобильный автоплей со звуком часто режут — крутим mute, звук с первого тапа.
      v.muted = true;
      void v.play().catch(() => setFailed(true));
    });
    scheduleHideSkip();

    return () => {
      clearHideTimer();
      unlockOrientation();
      v.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once
  }, []);

  const onStagePointer = () => {
    const v = videoRef.current;
    if (v) {
      unlockSfx();
      lockLandscape();
      if (v.muted || v.paused) {
        applySound(v);
        void v.play().catch(() => undefined);
      }
    }
    setSkipVisible(true);
    scheduleHideSkip();
  };

  if (failed) {
    return (
      <div className="prologue-screen prologue-video-screen">
        <div className="prologue-landscape">
          <div className="prologue-top is-visible">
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
    <div
      className="prologue-screen prologue-video-screen"
      onPointerUp={onStagePointer}
    >
      <div className="prologue-landscape">
        <div
          className={`prologue-top${skipVisible ? " is-visible" : ""}`}
          aria-hidden={!skipVisible}
        >
          <button
            type="button"
            className="ghost prologue-skip"
            tabIndex={skipVisible ? 0 : -1}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              finish();
            }}
            onPointerUp={(e) => e.stopPropagation()}
          >
            Пропустить
          </button>
        </div>

        <video
          ref={videoRef}
          className="prologue-video"
          src={PROLOGUE_VIDEO}
          playsInline
          autoPlay
          preload="auto"
          onEnded={finish}
          onError={() => setFailed(true)}
          onPlaying={scheduleHideSkip}
        />
      </div>
    </div>
  );
}
