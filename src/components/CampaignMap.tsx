import { useEffect, useMemo, useRef, useState } from "react";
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
  isCampaignLockedToday,
  nextCampaignNode,
  type CampaignDifficulty,
  type CampaignState,
} from "../game/campaign";
import type { OwnedState } from "../game/types";
import { FloatingBackButton } from "./FloatingBackButton";
import { GameIcon } from "./GameIcon";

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
  const handleBack = () => {
    if (!needPick && canRepick) {
      onRepickDifficulty();
      return;
    }
    onBack();
  };
  const diff = campaign.difficulty;
  const meta = diff ? CAMPAIGN_DIFFICULTY_META[diff] : null;
  const nodePos = CAMPAIGN_NODE_POS[diff ?? "easy"];
  const mapArt = CAMPAIGN_MAP_ART[diff ?? "easy"];
  const mapRef = useRef<HTMLDivElement>(null);
  const [artReady, setArtReady] = useState(0);

  const oraclePos = useMemo(() => {
    const idx = Math.min(campaign.cleared, CAMPAIGN_NODES - 1);
    const pos = nodePos[campaign.cleared === 0 ? 0 : idx]!;
    return pos;
  }, [campaign.cleared, nodePos]);

  useEffect(() => {
    const wrap = mapRef.current;
    if (!wrap || needPick) return;
    const stage = wrap.querySelector(".campaign-map-stage");
    if (!(stage instanceof HTMLElement)) return;
    const focus = nodePos[Math.max(0, (next ?? 1) - 1)] ?? nodePos[0]!;
    const top =
      (focus.y / 100) * stage.clientHeight - wrap.clientHeight * 0.62;
    wrap.scrollTop = Math.max(0, top);
  }, [needPick, next, nodePos, diff, artReady]);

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

      {locked && (
        <p className="campaign-lock-banner">
          Попытки кончились — тропа закрыта до завтра. С новым днём забег
          начнётся с начала.
        </p>
      )}
      {!locked && meta && (
        <p className="hint" style={{ margin: "0.5rem 1rem" }}>
          {meta.title}: осталось доп. попыток{" "}
          <strong>{campaign.retriesLeft}</strong>. Финиш — пакет осколков ×
          {meta.shards}. Новый день — прогресс с нуля.
        </p>
      )}

      {needPick && (
        <div className="campaign-diff-pick">
          <h2>Выбери сложность</h2>
          <p className="hint">
            На сегодня одна тропа. Награды и бот зависят от выбора; доп.
            попытки — только после поражения в бою.
          </p>
          <div className="campaign-diff-grid">
            {(Object.keys(CAMPAIGN_DIFFICULTY_META) as CampaignDifficulty[]).map(
              (id) => {
                const m = CAMPAIGN_DIFFICULTY_META[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className="campaign-diff-card"
                    onClick={() => onSelectDifficulty(id)}
                  >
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
        </div>
      )}

      {!needPick && (
        <>
          <div className="campaign-map-wrap" ref={mapRef}>
            <div className="campaign-map-stage">
            <img
              className="campaign-map-art"
              src={mapArt}
              alt="Карта испытаний"
              draggable={false}
              onLoad={() => setArtReady((n) => n + 1)}
            />

            <svg
              className="campaign-path"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden
            >
              <polyline
                fill="none"
                stroke="rgba(240, 208, 96, 0.45)"
                strokeWidth="0.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={nodePos.map((p) => `${p.x},${p.y}`).join(" ")}
              />
            </svg>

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
                  disabled={!fightable}
                  title={
                    cleared
                      ? `Пройден · ${campaignFoeName(node)}`
                      : fightable
                        ? `Бой ${node}: ${campaignFoeName(node)}`
                        : locked
                          ? "Закрыто до завтра"
                          : "Сначала предыдущие бои"
                  }
                  onClick={() => setPreview(node)}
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

            <div
              className="campaign-oracle"
              style={{ left: `${oraclePos.x}%`, top: `${oraclePos.y}%` }}
              title={hero.name}
            >
              <img src={orakulArtUrl(hero)} alt="" draggable={false} />
            </div>
            </div>
          </div>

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
        </>
      )}

      {previewNode != null && diff && (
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
