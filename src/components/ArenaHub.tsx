import { useEffect, useState } from "react";
import {
  ARENA_MOD_CATALOG,
  type ArenaModId,
} from "../game/battleRules";
import {
  ARENA_ROUND_REWARDS,
  ARENA_ROUNDS,
  arenaFoeLevel,
  arenaModsForRound,
  arenaRunComplete,
  isArenaLockedToday,
  nextArenaRound,
  type ArenaState,
} from "../game/arena";
import { playerLevel } from "../game/owned";
import type { OwnedState } from "../game/types";
import { GameIcon } from "./GameIcon";

type Props = {
  owned: OwnedState;
  arena: ArenaState;
  onBack: () => void;
  onOpen?: () => void;
  onAcceptFight: (round: number) => void;
  /** Сброс сегодняшнего забега — чтобы сразу пробовать снова. */
  onResetRun?: () => void;
};

function rewardLabel(round: 1 | 2 | 3 | 4 | 5) {
  const row = ARENA_ROUND_REWARDS[round];
  return row.diamonds > 0 ? `${row.gold} + ${row.diamonds}` : `${row.gold}`;
}

export function ArenaHub({
  owned,
  arena,
  onBack,
  onOpen,
  onAcceptFight,
  onResetRun,
}: Props) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [laterOpen, setLaterOpen] = useState(false);

  useEffect(() => {
    onOpen?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const level = playerLevel(owned);
  const locked = isArenaLockedToday(arena);
  const done = arenaRunComplete(arena);
  const next = nextArenaRound(arena);
  const lost = locked && !done;
  const modsToday = arena.dayMods;
  const fightMods = next != null ? arenaModsForRound(arena, next) : modsToday;
  const foeLv = next != null ? arenaFoeLevel(level, arena.cleared) : null;
  const pastMods = next != null ? fightMods.slice(0, -1) : fightMods;
  const newMod = next != null ? fightMods[fightMods.length - 1] : null;
  const laterMods =
    next != null ? modsToday.slice(fightMods.length) : [];
  const laterFrom = fightMods.length + 1;
  const badge =
    next != null
      ? `Бой ${next} / ${ARENA_ROUNDS}`
      : done
        ? `${ARENA_ROUNDS} / ${ARENA_ROUNDS}`
        : "Закрыто";

  return (
    <div className="arena-screen is-compact">
      <header className="arena-top">
        <h1>Арена</h1>
        <div className="arena-top-right">
          <button
            type="button"
            className="arena-help-btn"
            aria-label="Правила арены"
            onClick={() => {
              setCatalogOpen(false);
              setRulesOpen(true);
            }}
          >
            ?
          </button>
          <span className="arena-progress-chip">{badge}</span>
        </div>
      </header>

      {lost ? (
        <p className="arena-lock-banner">Проигрыш — арена закрыта до завтра.</p>
      ) : null}
      {done ? (
        <p className="arena-win-banner">Все 5 боёв дня пройдены.</p>
      ) : null}

      <ol className="arena-track" aria-label="Бои и награды">
        {([1, 2, 3, 4, 5] as const).map((r) => {
          const got = arena.cleared >= r;
          const current = next === r;
          const row = ARENA_ROUND_REWARDS[r];
          return (
            <li
              key={r}
              className={[
                "arena-track-cell",
                got ? "is-got" : "",
                current ? "is-current" : "",
                !got && !current ? "is-later" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <span className="arena-track-num">
                {got ? "✓" : r}
              </span>
              <span className="arena-track-fight">Бой {r}</span>
              <span className="arena-track-loot inline-icos">
                {rewardLabel(r)}
                {row.diamonds > 0 ? (
                  <GameIcon name="diamond" size={11} />
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>

      <p className="arena-meta-line">
        Твой ур: {level}
        {foeLv != null ? ` • Бот: ~${foeLv}` : ""}
        {` • Лучшая серия: ${arena.bestStreak}`}
      </p>

      <section className="arena-mods" aria-label="Правила текущего боя">
        {pastMods.map((id, i) => {
          const meta = ARENA_MOD_CATALOG[id];
          return (
            <p key={`${id}-${i}`} className="arena-mod-past">
              <strong>Бой {i + 1}.</strong> {meta.title}
              <span> — {meta.text}</span>
            </p>
          );
        })}

        {newMod ? (
          <div className="arena-mod-new">
            <div className="arena-mod-new-head">
              <strong>{ARENA_MOD_CATALOG[newMod].title}</strong>
              <em className="arena-mod-badge">НОВОЕ</em>
            </div>
            <p>{ARENA_MOD_CATALOG[newMod].text}</p>
          </div>
        ) : (
          <p className="arena-mod-past">
            {done
              ? "Забег закрыт до завтра."
              : "Сегодняшний забег окончен."}
          </p>
        )}

        {laterMods.length > 0 ? (
          <div className="arena-later">
            <button
              type="button"
              className="arena-later-toggle"
              aria-expanded={laterOpen}
              onClick={() => setLaterOpen((v) => !v)}
            >
              Следующие испытания (Бой {laterFrom}
              {laterMods.length > 1 ? `–${ARENA_ROUNDS}` : ""}){" "}
              {laterOpen ? "▴" : "▾"}
            </button>
            {laterOpen ? (
              <ul className="arena-later-list">
                {laterMods.map((id, i) => {
                  const meta = ARENA_MOD_CATALOG[id];
                  return (
                    <li key={`${id}-later-${i}`}>
                      <strong>
                        Бой {laterFrom + i}. {meta.title}
                      </strong>
                      <span>{meta.text}</span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="arena-dock">
        {next != null ? (
          <button
            type="button"
            className="arena-fight-btn"
            onClick={() => onAcceptFight(next)}
          >
            В БОЙ ({next} / {ARENA_ROUNDS})
          </button>
        ) : (
          <button type="button" className="arena-fight-btn" disabled>
            {done ? "На сегодня всё" : "Закрыто до завтра"}
          </button>
        )}
        <button type="button" className="arena-back-btn" onClick={onBack}>
          ← Назад
        </button>
        {onResetRun && (locked || arena.cleared > 0) ? (
          <button
            type="button"
            className="arena-reset-btn"
            onClick={() => {
              if (
                window.confirm(
                  "Сбросить сегодняшний забег? Прогресс боёв обнулится, правила дня останутся. Уже полученные награды не заберут.",
                )
              ) {
                onResetRun();
              }
            }}
          >
            Сбросить забег
          </button>
        ) : null}
      </div>

      {rulesOpen ? (
        <div
          className="arena-rules-overlay"
          role="presentation"
          onClick={() => setRulesOpen(false)}
        >
          <div
            className="arena-rules-modal"
            role="dialog"
            aria-label="Правила арены"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Правила Арены</h2>
            <p>
              Короткий дневной челлендж: 5 боёв подряд против чуть более
              сильного бота. Каждый день — новый набор правил. Они
              складываются: в бою 5 действуют все пять сразу. Финиш 5/5 —
              пакет из 15 осколков.
            </p>
            <ul>
              <li>Бой 1 — одно правило. Бой 5 — все пять вместе.</li>
              <li>Метка «НОВОЕ» — правило этого боя; прошлые тоже работают.</li>
              <li>Победа — награда раунда и возврат сюда.</li>
              <li>
                Поражение или выход из боя закрывает забег на сегодня.
                Награды за уже выигранные бои остаются.
              </li>
              <li>Можно уйти в меню между боями — прогресс дня сохранится.</li>
            </ul>
            <button
              type="button"
              className="ghost"
              onClick={() => setCatalogOpen((v) => !v)}
            >
              Какие бывают правила
            </button>
            {catalogOpen ? (
              <ul className="arena-how-catalog">
                {(
                  Object.entries(ARENA_MOD_CATALOG) as [
                    ArenaModId,
                    { title: string; text: string },
                  ][]
                ).map(([id, meta]) => (
                  <li key={id}>
                    <strong>{meta.title}</strong>
                    <span>{meta.text}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              className="primary"
              onClick={() => setRulesOpen(false)}
            >
              Понятно
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
