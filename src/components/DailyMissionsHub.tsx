import { useEffect, useState } from "react";
import {
  claimDailyMissionBonus,
  DAILY_MISSION_BONUS_GOLD,
  dailyMissionProgress,
  formatResetLeft,
  loadDailyMissions,
  msUntilDailyReset,
  type DailyMissionsState,
} from "../game/dailyMissions";
import { GameIcon } from "./GameIcon";

type Props = {
  onBack: () => void;
  onQuests: () => void;
  onCampaign: () => void;
  onArena: () => void;
  onBonusGold?: (gold: number) => void;
};

function Tile({
  title,
  hint,
  done,
  cta,
  onClick,
}: {
  title: string;
  hint: string;
  done: boolean;
  cta: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`dm-tile ${done ? "is-done" : ""}`}
      onClick={onClick}
    >
      <div className="dm-tile-top">
        <strong>{title}</strong>
        <span className={`dm-check ${done ? "on" : ""}`} aria-hidden>
          {done ? "✓" : "○"}
        </span>
      </div>
      <p className="dm-tile-hint">{hint}</p>
      <span className="dm-tile-cta">{done ? "Готово · открыть" : cta}</span>
    </button>
  );
}

export function DailyMissionsHub({
  onBack,
  onQuests,
  onCampaign,
  onArena,
  onBonusGold,
}: Props) {
  const [state, setState] = useState<DailyMissionsState>(() =>
    loadDailyMissions(),
  );
  const [resetLeft, setResetLeft] = useState(() =>
    formatResetLeft(msUntilDailyReset()),
  );
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setState(loadDailyMissions());
      setResetLeft(formatResetLeft(msUntilDailyReset()));
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  const { done, total, complete } = dailyMissionProgress(state);
  const left = total - done;

  return (
    <div className="multi-screen dm-hub" data-tut="hub-dailies-panel">
      <header className="page-bar">
        <button type="button" className="ghost" onClick={onBack}>
          ← Меню
        </button>
        <h1>Ежедневные миссии</h1>
        <span />
      </header>

      <p className="dm-lead">
        Короткий круг на сегодня · обновление через {resetLeft}
      </p>

      <div className="dm-progress" aria-label={`Прогресс ${done} из ${total}`}>
        <div className="dm-progress-top">
          <strong>
            Сегодня: {done}/{total}
          </strong>
          <span>
            {complete
              ? "Круг закрыт"
              : left === 1
                ? "Остался 1 шаг"
                : `Осталось ${left}`}
          </span>
        </div>
        <div className="dm-progress-bar">
          <i style={{ width: `${(done / total) * 100}%` }} />
        </div>
      </div>

      <div className="dm-tiles">
        <Tile
          title="Задания дня"
          hint={
            state.quests
              ? "Награду за задание уже забрал"
              : "Забери награду хотя бы за одно задание"
          }
          done={state.quests}
          cta="К заданиям"
          onClick={onQuests}
        />
        <Tile
          title="Тропа испытаний"
          hint={
            state.campaign
              ? "Бой тропы сегодня уже был"
              : "Сыграй 1 бой на тропе"
          }
          done={state.campaign}
          cta="На тропу"
          onClick={onCampaign}
        />
        <Tile
          title="Арена"
          hint={
            state.arena ? "Бой арены сегодня уже был" : "Сыграй 1 бой на арене"
          }
          done={state.arena}
          cta="На арену"
          onClick={onArena}
        />
      </div>

      <div className={`dm-chest ${complete ? "is-ready" : ""}`}>
        <div>
          <strong>Печать дня</strong>
          <p>
            {complete
              ? state.bonusClaimed
                ? "День закрыт — награды режимов уже твои"
                : `Круг закрыт · +${DAILY_MISSION_BONUS_GOLD} золота сверху`
              : left === 1
                ? "Ещё один шаг — и день закрыт"
                : "Тропа, арена и задания уже платят сами · тут только ритуал"}
          </p>
        </div>
        <button
          type="button"
          className={complete && !state.bonusClaimed ? "primary" : "ghost"}
          disabled={!complete || state.bonusClaimed}
          onClick={() => {
            const res = claimDailyMissionBonus();
            setState(res.state);
            if (!res.ok) {
              setFlash(res.reason ?? "Нельзя");
              return;
            }
            onBonusGold?.(res.gold);
            setFlash(`+${res.gold} золота за круг дня`);
          }}
        >
          {state.bonusClaimed ? (
            "Получено"
          ) : complete ? (
            <>
              Забрать +{DAILY_MISSION_BONUS_GOLD}{" "}
              <GameIcon name="gold" size={14} />
            </>
          ) : (
            "Ещё не готово"
          )}
        </button>
      </div>

      {flash ? <p className="dm-flash">{flash}</p> : null}
    </div>
  );
}
