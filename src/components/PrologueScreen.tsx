import { useEffect, useRef, useState } from "react";
import {
  getMusicVolume,
  isMusicMuted,
  stopMenuMusic,
  unlockSfx,
} from "../game/sfx";
import { PROLOGUE_VIDEO } from "../game/prologue";

type Props = {
  displayName: string;
  /** Повторный просмотр из настроек — не «первый раз». */
  rewatch?: boolean;
  onDone: () => void;
};

/**
 * Лор-ролик перед входом в игру (после ника / пересмотр).
 * Не фон меню — полноэкранный пролог с «Пропустить».
 */
export function PrologueScreen({ displayName, rewatch = false, onDone }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const who = displayName.trim() || "Искатель";

  const finish = () => {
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
    const v = videoRef.current;
    if (!v) return;
    const muted = isMusicMuted();
    v.muted = muted;
    v.volume = Math.max(0, Math.min(1, getMusicVolume()));
    void v.play().catch(() => {
      // Мобильный автоплей часто требует mute или жест.
      v.muted = true;
      void v.play().catch(() => setNeedsTap(true));
    });
    return () => {
      v.pause();
    };
  }, []);

  const startFromTap = () => {
    const v = videoRef.current;
    if (!v) return;
    setNeedsTap(false);
    v.muted = isMusicMuted();
    v.volume = Math.max(0, Math.min(1, getMusicVolume()));
    void v.play().catch(() => {
      v.muted = true;
      void v.play().catch(() => setFailed(true));
    });
  };

  if (failed) {
    return (
      <div className="prologue-screen prologue-video-screen">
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
    );
  }

  return (
    <div className="prologue-screen prologue-video-screen">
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

      {needsTap ? (
        <button
          type="button"
          className="prologue-tap-play"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            startFromTap();
          }}
        >
          <span className="prologue-tap-label">
            {rewatch ? "Смотреть пролог" : "Начать"}
          </span>
        </button>
      ) : null}
    </div>
  );
}
