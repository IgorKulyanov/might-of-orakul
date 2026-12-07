/**
 * Клиентское состояние Войны фракций — кэш серверного снимка + локальные debug-координаты.
 */
import { WAR_ACTION_MAX, WAR_ACTION_REGEN_MS } from "./factionWarConfig";
import { MAP_NODES, type WarMapNode } from "./mapNodes";
import type { Faction } from "./types";
import type { WarMapResponse, WarNodePublic } from "./warApi";

export type WarGarrisonMember = {
  id: string;
  name: string;
  kind: "ai" | "player";
  power: number;
  locked?: boolean;
  faction?: Faction | null;
};

export type WarNodeState = {
  owner: Faction | null;
  garrison: WarGarrisonMember[];
};

export type FactionWarState = {
  nodes: Record<string, WarNodeState>;
  actions: number;
  actionsUpdatedAt: number;
  nextDailyAt: number;
  yourNodeId?: string | null;
  /** Debug: правки координат (локально). */
  debugOverrides?: Record<string, { x: number; y: number }>;
};

const PLACE_KEY = "orakul-faction-war-places-v1";

export function loadPlaceOverrides(): Record<string, { x: number; y: number }> {
  try {
    const raw = localStorage.getItem(PLACE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, { x: number; y: number }>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function savePlaceOverrides(
  overrides: Record<string, { x: number; y: number }>,
): void {
  try {
    localStorage.setItem(PLACE_KEY, JSON.stringify(overrides));
  } catch {
    /* ignore */
  }
}

export function emptyWarState(): FactionWarState {
  const nodes: Record<string, WarNodeState> = {};
  for (const n of MAP_NODES) {
    nodes[n.id] = { owner: n.homeFaction, garrison: [] };
  }
  const now = Date.now();
  return {
    nodes,
    actions: WAR_ACTION_MAX,
    actionsUpdatedAt: now,
    nextDailyAt: now,
    yourNodeId: null,
    debugOverrides: loadPlaceOverrides(),
  };
}

export function warStateFromServer(map: WarMapResponse): FactionWarState {
  const nodes: Record<string, WarNodeState> = {};
  for (const n of MAP_NODES) {
    const row: WarNodePublic | undefined = map.nodes[n.id];
    nodes[n.id] = {
      owner: (row?.owner ?? n.homeFaction) as Faction | null,
      garrison: (row?.garrison ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        kind: g.kind,
        power: g.power,
        locked: g.locked,
        faction: g.faction,
      })),
    };
  }
  return {
    nodes,
    actions: map.actions,
    actionsUpdatedAt: map.actionsUpdatedAt,
    nextDailyAt: map.nextDailyAt,
    yourNodeId: map.yourNodeId,
    debugOverrides: loadPlaceOverrides(),
  };
}

/** Локальный тик UI для таймера регена (сервер — источник истины при запросах). */
export function tickActions(state: FactionWarState): FactionWarState {
  if (state.actions >= WAR_ACTION_MAX) {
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

/** Фракционный фронт: враг рядом с любой своей точкой. */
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

/**
 * Личный удар: ты стоишь ровно на соседней своей точке цели.
 * Один слот — либо защита там, либо атака оттуда.
 */
export function canAttackFromYourPost(
  state: FactionWarState,
  nodeId: string,
  faction: Faction,
): boolean {
  if (!canAttackNode(state, nodeId, faction)) return false;
  const postId = state.yourNodeId;
  if (!postId) return false;
  if (state.nodes[postId]?.owner !== faction) return false;
  const node = MAP_NODES.find((n) => n.id === nodeId);
  if (!node) return false;
  return node.connections.includes(postId);
}

export function frontNodeIds(
  state: FactionWarState,
  faction: Faction,
): string[] {
  return MAP_NODES.filter((n) =>
    canAttackFromYourPost(state, n.id, faction),
  ).map((n) => n.id);
}

/** @deprecated локальный spend больше не авторитетен */
export function spendAction(state: FactionWarState): FactionWarState | null {
  const ticked = tickActions(state);
  if (ticked.actions < 1) return null;
  return {
    ...ticked,
    actions: ticked.actions - 1,
    actionsUpdatedAt: Date.now(),
  };
}

/** Совместимость со старыми импортами — no-op. */
export function loadWarState(): FactionWarState {
  return emptyWarState();
}

export function saveWarState(state: FactionWarState): void {
  if (state.debugOverrides) savePlaceOverrides(state.debugOverrides);
}
