/**
 * Клиент API Войны фракций.
 */
import { getApiBase } from "./api";
import type { Faction } from "./types";

export type WarDefenseSnapshot = {
  heroId: string;
  deck: string[];
  level: number;
  oracleSkills: string[];
  cardUpgrades: Record<string, number>;
  npc?: boolean;
};

export type WarGarrisonPublic = {
  id: string;
  name: string;
  kind: "ai" | "player";
  faction: Faction | null;
  power: number;
  locked?: boolean;
};

export type WarNodePublic = {
  owner: Faction | null;
  version: number;
  kind: "citadel" | "outpost" | "center";
  name: string;
  sector: string;
  garrison: WarGarrisonPublic[];
  count: number;
};

export type WarMapResponse = {
  nodes: Record<string, WarNodePublic>;
  actions: number;
  actionsUpdatedAt: number;
  nextDailyAt: number;
  yourFaction: Faction | null;
  yourNodeId: string | null;
  actionMax: number;
  actionRegenMs: number;
};

export type WarAttackResponse = {
  ok: true;
  mode: "bot" | "challenge";
  battleId: string;
  nodeId: string;
  nodeName?: string;
  defenderId: string;
  defenderName: string;
  defenderOnline?: boolean;
  challengeExpiresAt?: number | null;
  snapshot: WarDefenseSnapshot;
  actions: number;
  actionsUpdatedAt: number;
};

export type WarChallengeStatus = {
  ok: true;
  battleId: string;
  role: "attacker" | "defender";
  mode: string;
  challengeStatus: string;
  status: "pending" | "accepted" | "bot";
  challengeExpiresAt?: number | null;
  pvpCode?: string | null;
  nodeId: string;
  nodeName: string;
  attackerName?: string;
  defenderName?: string;
  snapshot?: WarDefenseSnapshot;
  resolved?: boolean;
};

async function warRequest<T>(
  path: string,
  opts: RequestInit & { token: string },
): Promise<T> {
  const { token, headers, ...rest } = opts;
  const base = getApiBase();
  const res = await fetch(`${base}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Ошибка ${res.status}`);
  }
  return data;
}

export function apiWarMap(token: string) {
  return warRequest<WarMapResponse>("/api/war/map", { token, method: "GET" });
}

export function apiWarJoin(token: string, nodeId: string) {
  return warRequest<{ ok: true; map: WarMapResponse }>("/api/war/join", {
    token,
    method: "POST",
    body: JSON.stringify({ nodeId }),
  });
}

export function apiWarLeave(token: string, nodeId: string) {
  return warRequest<{ ok: true; map: WarMapResponse }>("/api/war/leave", {
    token,
    method: "POST",
    body: JSON.stringify({ nodeId }),
  });
}

export function apiWarAttack(
  token: string,
  nodeId: string,
  defenderId: string,
) {
  return warRequest<WarAttackResponse>("/api/war/attack", {
    token,
    method: "POST",
    body: JSON.stringify({ nodeId, defenderId }),
  });
}

export function apiWarBattleResult(
  token: string,
  battleId: string,
  winner: "attacker" | "defender",
) {
  return warRequest<{ ok: true; winner: string; map: WarMapResponse }>(
    "/api/war/battle-result",
    {
      token,
      method: "POST",
      body: JSON.stringify({ battleId, winner }),
    },
  );
}

export function apiWarBuyAction(token: string) {
  return warRequest<{
    ok: true;
    diamonds: number;
    actions: number;
    actionsUpdatedAt: number;
    map: WarMapResponse;
  }>("/api/war/buy-action", {
    token,
    method: "POST",
    body: "{}",
  });
}

export function apiWarChallengeStatus(token: string, battleId: string) {
  return warRequest<WarChallengeStatus>(
    `/api/war/challenge/${encodeURIComponent(battleId)}`,
    { token, method: "GET" },
  );
}

export function apiWarChallenges(token: string) {
  return warRequest<{
    ok: true;
    challenges: Array<{
      battleId: string;
      nodeId: string;
      nodeName: string;
      attackerName: string;
      challengeExpiresAt: number;
    }>;
  }>("/api/war/challenges", { token, method: "GET" });
}

export function apiWarChallengeRespond(
  token: string,
  battleId: string,
  accept: boolean,
) {
  return warRequest<{
    ok: true;
    status: "accepted" | "bot";
    challengeStatus: string;
    pvpCode?: string | null;
    battleId: string;
    snapshot?: WarDefenseSnapshot;
  }>("/api/war/challenge/respond", {
    token,
    method: "POST",
    body: JSON.stringify({ battleId, accept }),
  });
}
