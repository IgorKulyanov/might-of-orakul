import { MAX_PLAYER_LEVEL } from "./progression";
import {
  CAMPAIGN_SHARD_PACK,
  formatShardPackLine,
  grantModeShardPack,
} from "./modeShardPack";
import type { OwnedState } from "./types";

const KEY = "orakul-campaign-v2";

export const CAMPAIGN_NODES = 15;

export type CampaignDifficulty = "easy" | "medium" | "hard";

export const CAMPAIGN_DIFFICULTY_META: Record<
  CampaignDifficulty,
  {
    title: string;
    blurb: string;
    retries: number;
    foeBump: number;
    rewardMult: number;
    shards: number;
  }
> = {
  easy: {
    title: "Лёгкая",
    blurb: "2 доп. попытки после поражения. Базовые награды.",
    retries: 2,
    foeBump: 0,
    rewardMult: 1,
    shards: CAMPAIGN_SHARD_PACK.easy,
  },
  medium: {
    title: "Средняя",
    blurb: "Бот сильнее, награды выше. 1 доп. попытка.",
    retries: 1,
    foeBump: 2,
    rewardMult: 1.5,
    shards: CAMPAIGN_SHARD_PACK.medium,
  },
  hard: {
    title: "Сложная",
    blurb: "Жёсткий бот, лучшие награды. Без доп. попыток.",
    retries: 0,
    foeBump: 4,
    rewardMult: 2,
    shards: CAMPAIGN_SHARD_PACK.hard,
  },
};

/**
 * Базовые награды вех 5 / 10 / 15 (множитель сложности сверху).
 * Обычные бои тропы — только XP.
 */
export const CAMPAIGN_MILESTONES: Record<
  5 | 10 | 15,
  { gold: number; diamonds: number; title: string }
> = {
  5: { gold: 100, diamonds: 0, title: "Первая гряда" },
  10: { gold: 200, diamonds: 3, title: "Сердце тропы" },
  15: { gold: 0, diamonds: 10, title: "Венец оракула" },
};

export function campaignMilestoneReward(
  node: 5 | 10 | 15,
  difficulty: CampaignDifficulty | null | undefined,
): { gold: number; diamonds: number; title: string } {
  const base = CAMPAIGN_MILESTONES[node];
  const mult =
    difficulty && CAMPAIGN_DIFFICULTY_META[difficulty]
      ? CAMPAIGN_DIFFICULTY_META[difficulty].rewardMult
      : 1;
  return {
    title: base.title,
    gold: Math.round(base.gold * mult),
    diamonds: Math.round(base.diamonds * mult),
  };
}

export const CAMPAIGN_MAP_ART: Record<CampaignDifficulty, string> = {
  easy: "/trails/campaign-easy.jpg",
  medium: "/trails/campaign-medium.jpg",
  hard: "/trails/campaign-hard.jpg",
};

export type CampaignPoint = { x: number; y: number };

const PLACED_FLAGS_KEY = "orakul-map-flags-v1";
const LEGACY_PLACED_FLAGS_KEY = "orakul-campaign-flags-v1";

function validFlagList(pts: unknown): pts is CampaignPoint[] {
  return (
    Array.isArray(pts) &&
    pts.length === CAMPAIGN_NODES &&
    pts.every(
      (p) =>
        p &&
        typeof p === "object" &&
        Number.isFinite((p as CampaignPoint).x) &&
        Number.isFinite((p as CampaignPoint).y),
    )
  );
}

export function loadPlacedCampaignFlags(): Partial<
  Record<CampaignDifficulty, CampaignPoint[]>
> {
  try {
    const raw =
      localStorage.getItem(PLACED_FLAGS_KEY) ||
      localStorage.getItem(LEGACY_PLACED_FLAGS_KEY);
    if (!raw) return {};
    if (!localStorage.getItem(PLACED_FLAGS_KEY)) {
      localStorage.setItem(PLACED_FLAGS_KEY, raw);
    }
    const parsed = JSON.parse(raw) as Partial<
      Record<CampaignDifficulty, unknown>
    >;
    const out: Partial<Record<CampaignDifficulty, CampaignPoint[]>> = {};
    for (const diff of ["easy", "medium", "hard"] as CampaignDifficulty[]) {
      const pts = parsed[diff];
      if (validFlagList(pts)) {
        out[diff] = pts.map((p) => ({ x: p.x, y: p.y }));
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function savePlacedCampaignFlags(
  diff: CampaignDifficulty,
  pts: CampaignPoint[],
): void {
  const all = loadPlacedCampaignFlags();
  all[diff] = pts.map((p) => ({
    x: Math.round(p.x * 10) / 10,
    y: Math.round(p.y * 10) / 10,
  }));
  localStorage.setItem(PLACED_FLAGS_KEY, JSON.stringify(all));
}

/** Флаги снизу вверх по нарисованной тропе, финиш у сокровища или портала. */
export const CAMPAIGN_NODE_POS: Record<
  CampaignDifficulty,
  CampaignPoint[]
> = {
  easy: [
    { x: 48, y: 89 },
    { x: 54, y: 84 },
    { x: 59, y: 79 },
    { x: 56, y: 74 },
    { x: 50, y: 69 },
    { x: 45, y: 66 },
    { x: 44, y: 61 },
    { x: 56, y: 56 },
    { x: 64, y: 51 },
    { x: 58, y: 45 },
    { x: 52, y: 39 },
    { x: 46, y: 33 },
    { x: 58, y: 27 },
    { x: 62, y: 20 },
    { x: 60, y: 12 },
  ],
  medium: [
    { x: 51.8, y: 97 },
    { x: 45.2, y: 89.7 },
    { x: 53.2, y: 81 },
    { x: 58.8, y: 72.9 },
    { x: 64.4, y: 65.7 },
    { x: 72.4, y: 61.1 },
    { x: 56, y: 56.2 },
    { x: 54, y: 49.4 },
    { x: 37.3, y: 44.8 },
    { x: 49.5, y: 37.3 },
    { x: 55.2, y: 32.3 },
    { x: 48, y: 26.2 },
    { x: 55, y: 20.6 },
    { x: 52.5, y: 16.2 },
    { x: 50, y: 13.2 },
  ],
  hard: [
    { x: 56, y: 97 },
    { x: 59.7, y: 89.9 },
    { x: 55.9, y: 82.2 },
    { x: 44.8, y: 76.1 },
    { x: 44.2, y: 71.1 },
    { x: 53.3, y: 66.3 },
    { x: 62.8, y: 61.4 },
    { x: 47.9, y: 57.1 },
    { x: 48.8, y: 49.9 },
    { x: 62.6, y: 44.9 },
    { x: 55.3, y: 37.5 },
    { x: 54.4, y: 31 },
    { x: 68.2, y: 25.8 },
    { x: 63.8, y: 18.4 },
    { x: 57.6, y: 12 },
  ],
};

export type CampaignState = {
  cleared: number;
  claimed: number[];
  /** День поражения без попыток — тропа закрыта. */
  lostDay: string | null;
  day: string;
  /** Выбранная сложность на сегодня (пока не сменится день). */
  difficulty: CampaignDifficulty | null;
  /** Сколько доп. попыток осталось. */
  retriesLeft: number;
};

function todayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function freshCampaign(day = todayKey()): CampaignState {
  return {
    cleared: 0,
    claimed: [],
    lostDay: null,
    day,
    difficulty: null,
    retriesLeft: 0,
  };
}

function parseDifficulty(raw: unknown): CampaignDifficulty | null {
  if (raw === "easy" || raw === "medium" || raw === "hard") return raw;
  return null;
}

/** Нормализация + ежедневный сброс. */
export function normalizeCampaign(
  raw?: Partial<CampaignState> | null,
): CampaignState {
  const today = todayKey();
  if (!raw || raw.day !== today) {
    return freshCampaign(today);
  }
  const difficulty = parseDifficulty(raw.difficulty);
  const meta = difficulty ? CAMPAIGN_DIFFICULTY_META[difficulty] : null;
  const retriesLeft = Math.max(
    0,
    Math.min(
      meta?.retries ?? 2,
      Math.floor(Number(raw.retriesLeft) || 0),
    ),
  );
  return {
    cleared: Math.min(
      CAMPAIGN_NODES,
      Math.max(0, Math.floor(raw.cleared ?? 0)),
    ),
    claimed: Array.isArray(raw.claimed) ? raw.claimed.map(Number) : [],
    lostDay: raw.lostDay === today ? today : null,
    day: today,
    difficulty,
    retriesLeft: difficulty ? retriesLeft : 0,
  };
}

export function loadCampaign(): CampaignState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CampaignState>;
      const next = normalizeCampaign(parsed);
      if (parsed.day !== next.day) saveCampaign(next);
      return next;
    }
    // Миграция со старого ключа: без сложности бои закрыты — сброс прогресса дня,
    // чтобы сразу показать выбор лёгкая/средняя/сложная.
    const legacy = localStorage.getItem("orakul-campaign-v1");
    if (legacy) {
      try {
        localStorage.removeItem("orakul-campaign-v1");
      } catch {
        /* ignore */
      }
      const next = freshCampaign();
      saveCampaign(next);
      return next;
    }
  } catch {
    /* ignore */
  }
  const fresh = freshCampaign();
  saveCampaign(fresh);
  return fresh;
}

export function refreshCampaignDay(state: CampaignState): CampaignState {
  const next = normalizeCampaign(state);
  if (
    next.day !== state.day ||
    next.cleared !== state.cleared ||
    next.lostDay !== state.lostDay ||
    next.difficulty !== state.difficulty ||
    next.retriesLeft !== state.retriesLeft
  ) {
    saveCampaign(next);
  }
  return next;
}

export function saveCampaign(state: CampaignState): void {
  localStorage.setItem(
    KEY,
    JSON.stringify({ ...state, day: state.day || todayKey() }),
  );
}

export function resetCampaignProgress(): CampaignState {
  const next = freshCampaign();
  saveCampaign(next);
  return next;
}

/** Выбрать сложность (только в начале дня, пока нет прогресса). */
export function selectCampaignDifficulty(
  campaign: CampaignState,
  difficulty: CampaignDifficulty,
): CampaignState {
  const s = normalizeCampaign(campaign);
  if (s.lostDay === todayKey()) return s;
  if (s.cleared > 0 && s.difficulty) return s;
  const meta = CAMPAIGN_DIFFICULTY_META[difficulty];
  const next: CampaignState = {
    ...s,
    difficulty,
    retriesLeft: meta.retries,
    lostDay: null,
    day: todayKey(),
  };
  saveCampaign(next);
  return next;
}

/** Пока нет ни одной победы и ни одного поражения, сложность можно выбрать заново. */
export function canRepickCampaignDifficulty(state: CampaignState): boolean {
  const s = normalizeCampaign(state);
  if (!s.difficulty || s.cleared > 0 || isCampaignLockedToday(s)) return false;
  return s.retriesLeft === CAMPAIGN_DIFFICULTY_META[s.difficulty].retries;
}

export function clearCampaignDifficulty(state: CampaignState): CampaignState {
  const s = normalizeCampaign(state);
  if (!canRepickCampaignDifficulty(s)) return s;
  const next: CampaignState = {
    ...s,
    difficulty: null,
    retriesLeft: 0,
  };
  saveCampaign(next);
  return next;
}

export function isCampaignLockedToday(state: CampaignState): boolean {
  const s = normalizeCampaign(state);
  return !!s.lostDay && s.lostDay === todayKey();
}

export function nextCampaignNode(state: CampaignState): number | null {
  if (state.cleared >= CAMPAIGN_NODES) return null;
  return state.cleared + 1;
}

export function canFightNode(state: CampaignState, node: number): boolean {
  if (isCampaignLockedToday(state)) return false;
  if (!state.difficulty) return false;
  if (node < 1 || node > CAMPAIGN_NODES) return false;
  return node === state.cleared + 1;
}

export function campaignFoeLevel(
  playerLevel: number,
  node: number,
  difficulty: CampaignDifficulty | null | undefined = null,
): number {
  const lv = Math.max(1, Math.min(MAX_PLAYER_LEVEL, playerLevel));
  const n = Math.max(1, Math.min(CAMPAIGN_NODES, node));
  const bump =
    difficulty && CAMPAIGN_DIFFICULTY_META[difficulty]
      ? CAMPAIGN_DIFFICULTY_META[difficulty].foeBump
      : 0;
  const offset = [
    -5, -4, -3, -2, -1, 0, 1, 1, 2, 2, 3, 4, 5, 6, 7,
  ][n - 1]!;
  const milestone = Math.floor(n / 5);
  const spike =
    milestone === 1 ? 1 : milestone === 2 ? 2 : milestone === 3 ? 3 : 0;
  let foe = Math.max(
    1,
    Math.min(MAX_PLAYER_LEVEL, lv + offset + spike + bump),
  );
  if (n <= 3) {
    const soft = difficulty === "hard" ? 8 : difficulty === "medium" ? 7 : 5;
    foe = Math.min(foe, soft);
  } else if (n <= 5) {
    const soft = difficulty === "hard" ? 12 : difficulty === "medium" ? 10 : 9;
    foe = Math.min(foe, Math.max(1, lv + bump), soft);
  }
  return Math.max(1, foe);
}

export function campaignFoeName(node: number): string {
  const names = [
    "Разбойник тропы",
    "Охотник тумана",
    "Страж рощи",
    "Клинок болота",
    "Капитан заставы",
    "Рыцарь пепла",
    "Ведьма ущелья",
    "Палач моста",
    "Воевода холмов",
    "Герцог бури",
    "Архимаг разлома",
    "Тень цитадели",
    "Чемпион врат",
    "Хранитель шпиля",
    "Владыка вершины",
  ];
  return names[Math.max(0, Math.min(14, node - 1))]!;
}

export type CampaignBattleResult = {
  campaign: CampaignState;
  owned: OwnedState;
  milestoneGold: number;
  milestoneDiamonds: number;
  milestoneTitle: string | null;
  shardPackTotal: number;
  shardPackLine: string | null;
  usedRetry: boolean;
  lockedOut: boolean;
};

export function applyCampaignWin(
  campaign: CampaignState,
  owned: OwnedState,
  node: number,
): CampaignBattleResult {
  const empty: CampaignBattleResult = {
    campaign,
    owned,
    milestoneGold: 0,
    milestoneDiamonds: 0,
    milestoneTitle: null,
    shardPackTotal: 0,
    shardPackLine: null,
    usedRetry: false,
    lockedOut: false,
  };
  if (node !== campaign.cleared + 1) return empty;
  if (!campaign.difficulty) return empty;

  const cleared = Math.min(CAMPAIGN_NODES, campaign.cleared + 1);
  const claimed = [...campaign.claimed];
  let milestoneGold = 0;
  let milestoneDiamonds = 0;
  let milestoneTitle: string | null = null;

  if (
    (cleared === 5 || cleared === 10 || cleared === 15) &&
    !claimed.includes(cleared)
  ) {
    const reward = campaignMilestoneReward(
      cleared as 5 | 10 | 15,
      campaign.difficulty,
    );
    milestoneGold = reward.gold;
    milestoneDiamonds = reward.diamonds;
    milestoneTitle = reward.title;
    claimed.push(cleared);
  }

  const nextCamp: CampaignState = {
    cleared,
    claimed,
    lostDay: null,
    day: todayKey(),
    difficulty: campaign.difficulty,
    retriesLeft: campaign.retriesLeft,
  };
  saveCampaign(nextCamp);

  let nextOwned: OwnedState = {
    ...owned,
    gold: (owned.gold ?? 0) + milestoneGold,
    diamonds: (owned.diamonds ?? 0) + milestoneDiamonds,
  };

  let shardPackTotal = 0;
  let shardPackLine: string | null = null;
  if (cleared >= CAMPAIGN_NODES) {
    const pack = CAMPAIGN_SHARD_PACK[campaign.difficulty];
    const drop = grantModeShardPack(nextOwned, pack);
    nextOwned = drop.owned;
    shardPackTotal = pack;
    shardPackLine = formatShardPackLine(drop.gains);
  }

  return {
    campaign: nextCamp,
    owned: nextOwned,
    milestoneGold,
    milestoneDiamonds,
    milestoneTitle,
    shardPackTotal,
    shardPackLine,
    usedRetry: false,
    lockedOut: false,
  };
}

/**
 * Поражение: тратим попытку или закрываем день.
 */
export function applyCampaignLoss(campaign: CampaignState): {
  campaign: CampaignState;
  usedRetry: boolean;
  lockedOut: boolean;
} {
  const today = todayKey();
  const s = normalizeCampaign(campaign);
  if (s.retriesLeft > 0) {
    const next: CampaignState = {
      ...s,
      retriesLeft: s.retriesLeft - 1,
      lostDay: null,
      day: today,
    };
    saveCampaign(next);
    return { campaign: next, usedRetry: true, lockedOut: false };
  }
  const next: CampaignState = {
    ...s,
    lostDay: today,
    day: today,
  };
  saveCampaign(next);
  return { campaign: next, usedRetry: false, lockedOut: true };
}
