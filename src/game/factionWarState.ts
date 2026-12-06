/**
 * Локальный снимок Войны фракций (MVP до сервера).
 */
import {
  WAR_ACTION_MAX,
  WAR_ACTION_REGEN_MS,
  WAR_DAILY_CYCLE_MS,
  warGarrisonCap,
} from "./factionWarConfig";
import { MAP_NODES, type WarMapNode } from "./mapNodes";
import type { Faction } from "./types";

export type WarGarrisonMember = {
  id: string;
  name: string;
  /** ИИ-страж или игрок. */
  kind: "ai" | "player";
  power: number;
};

export type WarNodeState = {
  owner: Faction | null;
  garrison: WarGarrisonMember[];
};

export type FactionWarState = {
  nodes: Record<string, WarNodeState>;
  /** Заряды атаки игрока. */
  actions: number;
  actionsUpdatedAt: number;
  /** Следующая суточная выплата. */
  nextDailyAt: number;
  /** Debug: правки координат (поверх SEEDS). */
  debugOverrides?: Record<string, { x: number; y: number }>;
};

/** v2: север=смерть, ЮВ=жизнь (жёлтый). */
const KEY = "orakul-faction-war-v2";

function aiGuards(faction: Faction | null, count: number): WarGarrisonMember[] {
  const tag = faction ?? "neutral";
  return Array.from({ length: count }, (_, i) => ({
    id: `ai_${tag}_${i}`,
    name: faction ? `Страж · ${faction}` : "Нейтральный страж",
    kind: "ai" as const,
    power: 8 + (i % 5) * 2,
  }));
}

export function defaultWarState(): FactionWarState {
  const nodes: Record<string, WarNodeState> = {};
  for (const n of MAP_NODES) {
    const cap = warGarrisonCap(n.kind);
    const seed = n.kind === "citadel" ? 4 : n.kind === "center" ? 3 : 2;
    nodes[n.id] = {
      owner: n.homeFaction,
      garrison: aiGuards(n.homeFaction, Math.min(cap, seed)),
    };
  }
  const now = Date.now();
  return {
    nodes,
    actions: WAR_ACTION_MAX,
    actionsUpdatedAt: now,
    nextDailyAt: now + WAR_DAILY_CYCLE_MS,
  };
}

export function loadWarState(): FactionWarState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultWarState();
    const parsed = JSON.parse(raw) as FactionWarState;
    if (!parsed?.nodes) return defaultWarState();
    return tickActions(parsed);
  } catch {
    return defaultWarState();
  }
}

export function saveWarState(state: FactionWarState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export function tickActions(state: FactionWarState): FactionWarState {
  if (state.actions >= WAR_ACTION_MAX) {
    // Тот же объект — иначе таймер каждую секунду гоняет React и сейв.
    return state.actions === WAR_ACTION_MAX
      ? state
      : { ...state, actions: WAR_ACTION_MAX };
  }
  const now = Date.now();
  const elapsed = Math.max(0, now - (state.actionsUpdatedAt || now));
  const gained = Math.floor(elapsed / WAR_ACTION_REGEN_MS);
  if (gained <= 0) return state;
  const actions = Math.min(WAR_ACTION_MAX, state.actions + gained);
  return {
    ...state,
    actions,
    actionsUpdatedAt: state.actionsUpdatedAt + gained * WAR_ACTION_REGEN_MS,
  };
}

export function resolvedNode(
  node: WarMapNode,
  state: FactionWarState,
): WarMapNode {
  const o = state.debugOverrides?.[node.id];
  if (!o) return node;
  return { ...node, x: o.x, y: o.y };
}

export function ownedCount(
  state: FactionWarState,
  faction: Faction,
): number {
  let n = 0;
  for (const id of Object.keys(state.nodes)) {
    if (state.nodes[id]?.owner === faction) n += 1;
  }
  return n;
}

/** Сосед с нашей землёй → можно атаковать. */
export function canAttackNode(
  state: FactionWarState,
  nodeId: string,
  faction: Faction,
): boolean {
  const st = state.nodes[nodeId];
  if (!st) return false;
  if (st.owner === faction) return false;
  const node = MAP_NODES.find((n) => n.id === nodeId);
  if (!node) return false;
  return node.connections.some((c) => state.nodes[c]?.owner === faction);
}

export function frontNodeIds(
  state: FactionWarState,
  faction: Faction,
): string[] {
  return MAP_NODES.filter((n) => canAttackNode(state, n.id, faction)).map(
    (n) => n.id,
  );
}

export function spendAction(state: FactionWarState): FactionWarState | null {
  const ticked = tickActions(state);
  if (ticked.actions < 1) return null;
  return {
    ...ticked,
    actions: ticked.actions - 1,
    actionsUpdatedAt: Date.now(),
  };
}
