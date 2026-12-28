import { useEffect, useMemo, useState } from "react";
import { getHero, orakulArtUrl } from "../game/heroes";
import { activeHeroId, playerLevel } from "../game/owned";
import {
  CAMPAIGN_DIFFICULTY_META,
  CAMPAIGN_MAP_ART,
  CAMPAIGN_NODE_POS,
  CAMPAIGN_NODES,
  campaignFoeLevel,
  campaignFoeName,
  campaignMilestoneReward,
  canFightNode,
  canRepickCampaignDifficulty,
  formatCampaignFlagLayoutTs,
  isCampaignLockedToday,
  loadPlacedCampaignFlags,
  nextCampaignNode,
  savePlacedCampaignFlags,
  type CampaignDifficulty,
  type CampaignPoint,
  type CampaignState,
} from "../game/campaign";
import { useAdminDebugSession } from "../game/useAdminDebugSession";
import type { OwnedState } from "../game/types";
import { FloatingBackButton } from "./FloatingBackButton";
import { GameIcon } from "./GameIcon";

function DiffIcon({ id }: { id: CampaignDifficulty }) {
  if (id === "easy") {
    return (
      <svg className="campaign-diff-icon" viewBox="0 0 64 64" aria-hidden>
        <circle cx="32" cy="32" r="28" fill="#2a4a28" stroke="#d4b15a" strokeWidth="2.5" />
        <path
          d="M32 14c8 8 12 14 12 22a12 12 0 1 1-24 0c0-8 4-14 12-22z"
          fill="#8fce6a"
        />
        <path d="M32 22v22" stroke="#1d3a1c" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "medium") {
    return (
      <svg className="campaign-diff-icon" viewBox="0 0 64 64" aria-hidden>
        <circle cx="32" cy="32" r="28" fill="#3a2a16" stroke="#d4b15a" strokeWidth="2.5" />
        <path
          d="M20 40 L32 16 L44 40 Z"
          fill="#e0a84a"
          stroke="#f3d48a"
          strokeWidth="1.5"
        />
        <path d="M24 40h16" stroke="#f3d48a" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="campaign-diff-icon" viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r="28" fill="#3a1814" stroke="#d4b15a" strokeWidth="2.5" />
      <path
        d="M32 14 L38 26 L52 28 L42 38 L45 52 L32 45 L19 52 L22 38 L12 28 L26 26 Z"
        fill="#e07048"
        stroke="#f0b090"
        strokeWidth="1.4"
      />
    </svg>
  );
}

type Props = {
  owned: OwnedState;
  campaign: CampaignState;
  onBack: () => void;
  onOpen?: () => void;
  onAcceptFight: (node: number) => void;
  onSelectDifficulty: (d: CampaignDifficulty) => void;
  onRepickDifficulty: () => void;
};

export function CampaignMap({
  owned,
  campaign,
  onBack,
  onOpen,
  onAcceptFight,
  onSelectDifficulty,
  onRepickDifficulty,
}: Props) {
  useEffect(() => {
    onOpen?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const level = playerLevel(owned);
  const hero = getHero(activeHeroId(owned));
  const locked = isCampaignLockedToday(campaign);
  const next = nextCampaignNode(campaign);
  const [preview, setPreview] = useState<number | null>(null);
  // Без сложности бои недоступны — всегда требуем выбор (и после миграции v1).
  const needPick = !campaign.difficulty && !locked;
  const canRepick = canRepickCampaignDifficulty(campaign);
  const adminDebug = useAdminDebugSession();
  const flagsAdmin = adminDebug.active;
  const [placed, setPlaced] = useState(() =>
    flagsAdmin ? loadPlacedCampaignFlags() : {},
  );
  const [placeDiff, setPlaceDiff] = useState<CampaignDifficulty | null>(null);
  const [holdMap, setHoldMap] = useState<CampaignDifficulty | null>(null);
  const [draft, setDraft] = useState<CampaignPoint[]>([]);
  const [copied, setCopied] = useState(false);
  const placing = flagsAdmin && placeDiff != null;
  useEffect(() => {
    if (flagsAdmin) {
      setPlaced(loadPlacedCampaignFlags());
      return;
    }
    setPlaced({});
    setPlaceDiff(null);
    setHoldMap(null);
    setDraft([]);
  }, [flagsAdmin]);
  const shownFlags = (id: CampaignDifficulty): CampaignPoint[] =>
    (flagsAdmin && placed[id]) || CAMPAIGN_NODE_POS[id];
  const rememberFlags = (id: CampaignDifficulty, pts: CampaignPoint[]) => {
    if (!flagsAdmin || pts.length !== CAMPAIGN_NODES) return;
    savePlacedCampaignFlags(id, pts);
    setPlaced(loadPlacedCampaignFlags());
  };
  const copyFlags = async () => {
    const layout = {
      easy: shownFlags("easy"),
      medium: shownFlags("medium"),
      hard: shownFlags("hard"),
    };
    const text = formatCampaignFlagLayoutTs(layout);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Скопируй раскладку:", text);
    }
  };
  const handleBack = () => {
    if (placing) {
      if (placeDiff) rememberFlags(placeDiff, draft);
      setPlaceDiff(null);
      setDraft([]);
      if (draft.length === CAMPAIGN_NODES && placeDiff) setHoldMap(placeDiff);
      return;
    }
    if (holdMap) {
      setHoldMap(null);
      return;
    }
    if (!needPick && canRepick) {
      onRepickDifficulty();
      return;
    }
    onBack();
  };
  const diff = campaign.difficulty;
  const meta = diff ? CAMPAIGN_DIFFICULTY_META[diff] : null;
  const viewDiff = placeDiff ?? holdMap ?? diff ?? "easy";
  const nodePos = placing ? draft : shownFlags(viewDiff);
  const mapArt = CAMPAIGN_MAP_ART[viewDiff];
  const showMap = placing || holdMap != null || !needPick;

  const oraclePos = useMemo(() => {
    const idx = Math.min(campaign.cleared, CAMPAIGN_NODES - 1);
    const pos = nodePos[campaign.cleared === 0 ? 0 : idx] ?? nodePos[0];
    return pos ?? { x: 50, y: 90 };
  }, [campaign.cleared, nodePos]);

  const startPlace = (id: CampaignDifficulty) => {
    if (!flagsAdmin) return;
    setPlaceDiff(id);
    setHoldMap(null);
    const saved = loadPlacedCampaignFlags()[id];
    setDraft(saved ?? CAMPAIGN_NODE_POS[id].map((p) => ({ ...p })));
    setPreview(null);
  };

  const placeFlag = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!placing || !placeDiff || draft.length >= CAMPAIGN_NODES) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    const point = {
      x: Math.round(Math.min(100, Math.max(0, x)) * 10) / 10,
      y: Math.round(Math.min(100, Math.max(0, y)) * 10) / 10,
    };
    setDraft((prev) => {
      const next = [...prev, point];
      if (next.length === CAMPAIGN_NODES) rememberFlags(placeDiff, next);
      return next;
    });
  };

  const finishPlace = () => {
    if (!placeDiff || draft.length !== CAMPAIGN_NODES) return;
    rememberFlags(placeDiff, draft);
    setHoldMap(placeDiff);
    setPlaceDiff(null);
    setDraft([]);
  };

  const previewNode = preview;

  return (
    <div className="campaign-screen">
      <header className="page-bar">
        <span className="page-bar-slot" aria-hidden />
        <h1>Тропа испытаний</h1>
        <span className="campaign-progress-chip">
          {campaign.cleared}/{CAMPAIGN_NODES}
          {meta ? ` · ${meta.title}` : ""}
        </span>
      </header>

      {placing && (
        <div className="campaign-place-bar">
          <p>
            {CAMPAIGN_DIFFICULTY_META[placeDiff].title}: тапни флаг {Math.min(draft.length + 1, CAMPAIGN_NODES)} из {CAMPAIGN_NODES}, снизу вверх по тропе.
          </p>
          <button
            type="button"
            className="ghost"
            disabled={draft.length === 0}
            onClick={() => setDraft((prev) => prev.slice(0, -1))}
          >
            Шаг назад
          </button>
          <button
            type="button"
            className="ghost"
            disabled={draft.length === 0}
            onClick={() => setDraft([])}
          >
            Сначала
          </button>
          <button
            type="button"
            className="primary"
            disabled={draft.length !== CAMPAIGN_NODES}
            onClick={finishPlace}
          >
            Готово
          </button>
        </div>
      )}

      {locked && !placing && (
        <p className="campaign-lock-banner">
          Попытки кончились — тропа закрыта до завтра. С новым днём забег
          начнётся с начала.
        </p>
      )}
      {!locked && meta && !placing && (
        <p className="hint" style={{ margin: "0.5rem 1rem" }}>
          {meta.title}: осталось доп. попыток{" "}
          <strong>{campaign.retriesLeft}</strong>. Финиш — пакет осколков ×
          {meta.shards}. Новый день — прогресс с нуля.
        </p>
      )}

      {needPick && !placing && holdMap == null && (
        <div className="campaign-diff-pick">
          <h2>Выбери сложность</h2>
          <p className="campaign-diff-lead">
            Одна тропа в день, чем больше сложность — тем больше награда!
          </p>
          <div className="campaign-diff-grid">
            {(Object.keys(CAMPAIGN_DIFFICULTY_META) as CampaignDifficulty[]).map(
              (id) => {
                const m = CAMPAIGN_DIFFICULTY_META[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`campaign-diff-card is-${id}`}
                    onClick={() => onSelectDifficulty(id)}
                  >
                    <DiffIcon id={id} />
                    <strong>{m.title}</strong>
                    <span>{m.blurb}</span>
                    <em className="inline-icos">
                      Финиш: {m.shards} осколков · вехи ×{m.rewardMult}
                    </em>
                  </button>
                );
              },
            )}
          </div>
          {flagsAdmin && (
            <div className="campaign-place-open">
              <p className="hint">Админ: флаги тропы испытаний.</p>
              {(Object.keys(CAMPAIGN_DIFFICULTY_META) as CampaignDifficulty[]).map(
                (id) => (
                  <button
                    key={id}
                    type="button"
                    className="ghost"
                    onClick={() => startPlace(id)}
                  >
                    Расставить флаги: {CAMPAIGN_DIFFICULTY_META[id].title}
                  </button>
                ),
              )}
              <button type="button" className="ghost" onClick={() => void copyFlags()}>
                {copied ? "Скопировано" : "Скопировать координаты"}
              </button>
            </div>
          )}
        </div>
      )}

      {showMap && (
        <>
          {!placing && flagsAdmin && (
            <div className="campaign-place-bar">
              <button
                type="button"
                className="ghost"
                onClick={() => startPlace(viewDiff)}
              >
                Расставить флаги
              </button>
              <button type="button" className="ghost" onClick={() => void copyFlags()}>
                {copied ? "Скопировано" : "Скопировать координаты"}
              </button>
            </div>
          )}
          <div className="campaign-map-wrap">
            <div
              className={`campaign-map-stage${placing ? " is-placing" : ""}`}
              onClick={placeFlag}
            >
            <img
              className="campaign-map-art"
              src={mapArt}
              alt="Карта испытаний"
              draggable={false}
            />

            {nodePos.map((pos, i) => {
              const node = i + 1;
              const cleared = node <= campaign.cleared;
              const current = node === next;
              const fightable = canFightNode(campaign, node);
              const cls = [
                "campaign-node",
                cleared ? "is-cleared" : "is-locked-red",
                current ? "is-current" : "",
                fightable ? "is-fightable" : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <button
                  key={node}
                  type="button"
                  className={cls}
                  style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                  disabled={placing || !fightable}
                  title={
                    placing
                      ? `Флаг ${node}`
                      : cleared
                        ? `Пройден · ${campaignFoeName(node)}`
                        : fightable
                          ? `Бой ${node}: ${campaignFoeName(node)}`
                          : locked
                            ? "Закрыто до завтра"
                            : "Сначала предыдущие бои"
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!placing) setPreview(node);
                  }}
                >
                  <span className="campaign-node-num">{node}</span>
                  {cleared && (
                    <span className="campaign-node-flag" aria-hidden>
                      ⚑
                    </span>
                  )}
                </button>
              );
            })}

            {!placing && nodePos.length > 0 && (
            <div
              className="campaign-oracle"
              style={{ left: `${oraclePos.x}%`, top: `${oraclePos.y}%` }}
              title={hero.name}
            >
              <img src={orakulArtUrl(hero)} alt="" draggable={false} />
            </div>
            )}
            </div>
          </div>

          {!placing && (
          <div className="campaign-milestones">
            {([5, 10, 15] as const).map((m) => {
              const done = campaign.claimed.includes(m);
              const r = campaignMilestoneReward(m, diff);
              return (
                <div
                  key={m}
                  className={`campaign-mile ${done ? "is-done" : ""}`}
                >
                  <strong>{m}</strong>
                  <span className="inline-icos">
                    {r.gold > 0 ? (
                      <>
                        <GameIcon name="gold" size={14} />
                        {r.gold}
                      </>
                    ) : null}
                    {r.gold > 0 && r.diamonds > 0 ? " · " : ""}
                    {r.diamonds > 0 ? (
                      <>
                        <GameIcon name="diamond" size={14} />
                        {r.diamonds}
                      </>
                    ) : null}
                    {m === 15 ? (
                      <>
                        {(r.gold > 0 || r.diamonds > 0) ? " · " : ""}
                        {meta?.shards ?? 10} оск.
                      </>
                    ) : null}
                  </span>
                  <em>{done ? "получено" : r.title}</em>
                </div>
              );
            })}
          </div>
          )}
        </>
      )}

      {previewNode != null && diff && !placing && (
        <div
          className="overlay campaign-preview-overlay"
          onClick={() => setPreview(null)}
          role="presentation"
        >
          <div
            className="campaign-preview-panel"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Перед боем"
          >
            <p className="campaign-preview-eyebrow">
              Испытание {previewNode} · {meta?.title}
            </p>
            <h2>{campaignFoeName(previewNode)}</h2>
            <p className="hint">
              Уровень врага ≈{" "}
              <strong>
                {campaignFoeLevel(level, previewNode, diff)}
              </strong>{" "}
              (ты ур. {level}). Доп. попыток: {campaign.retriesLeft}.
            </p>
            <p className="hint">
              За бой — только опыт. Золото и алмазы на квадратах{" "}
              <strong>5 / 10 / 15</strong>. Финиш — пакет осколков ×
              {meta?.shards}.
            </p>
            {previewNode === 15 && (
              <p className="campaign-preview-warn">
                Вершина: пройти всех пятнадцать — редкий подвиг.
              </p>
            )}
            <div className="campaign-preview-actions">
              {canFightNode(campaign, previewNode) ? (
                <button
                  type="button"
                  className="primary large"
                  onClick={() => {
                    setPreview(null);
                    onAcceptFight(previewNode);
                  }}
                >
                  Принять бой
                </button>
              ) : (
                <p className="hint">
                  {locked
                    ? "После поражения — только завтра."
                    : "Сначала победи предыдущих стражей."}
                </p>
              )}
              <button
                type="button"
                className="ghost large"
                onClick={() => setPreview(null)}
              >
                Отказаться
              </button>
            </div>
          </div>
        </div>
      )}
      <FloatingBackButton onBack={handleBack} />
    </div>
  );
}
