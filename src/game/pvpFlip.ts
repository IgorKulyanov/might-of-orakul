import type { BattleState } from "./types";

export type PvpSeat = "host" | "guest";

/** Заглушка в сетевом снимке: id карты не отдаём клиенту. */
export const PVP_HIDDEN_CARD = "__hidden__";

function flipSide(
  side: "you" | "enemy" | undefined,
): "you" | "enemy" | undefined {
  if (side === "you") return "enemy";
  if (side === "enemy") return "you";
  return side;
}

function hideDeckOrder(deck: string[]): string[] {
  return deck.map(() => PVP_HIDDEN_CARD);
}

/**
 * Снимок для браузера: свои карты в руке видны; чужая рука/колоды —
 * только длина (рубашки). Истина остаётся в host-frame на сервере.
 */
export function maskForSeat(view: BattleState): BattleState {
  const next = structuredClone(view) as BattleState;
  // Порядок своей колоды тоже не светим — иначе F12 = знание добора.
  next.you.deck = hideDeckOrder(next.you.deck);
  next.enemy.deck = hideDeckOrder(next.enemy.deck);
  if (next.you.revealEnemyHandTurns <= 0) {
    next.enemy.hand = next.enemy.hand.map(() => PVP_HIDDEN_CARD);
  }
  // Уровни чужих карт в руке не светят коллекцию; на столе уже стоят статы существа.
  delete next.enemyCardUpgrades;
  return next;
}

/** Host-frame: host=you, guest=enemy. Flip so viewer is always you. */
export function flipBattle(state: BattleState): BattleState {
  const next = structuredClone(state) as BattleState;
  const tmp = next.you;
  next.you = next.enemy;
  next.enemy = tmp;
  next.you.id = "you";
  next.enemy.id = "enemy";
  next.active = state.active === "you" ? "enemy" : "you";
  if (state.pvpFirst === "you") next.pvpFirst = "enemy";
  else if (state.pvpFirst === "enemy") next.pvpFirst = "you";
  if (state.winner === "you") next.winner = "enemy";
  else if (state.winner === "enemy") next.winner = "you";
  else next.winner = null;
  // Иначе у гостя чужие касты остаются casterSide:"you" → всё зелёным.
  for (const sp of [...next.you.activeSpells, ...next.enemy.activeSpells]) {
    sp.casterSide = flipSide(sp.casterSide);
    sp.targetSide = flipSide(sp.targetSide);
  }
  next.selectedHand = null;
  next.selectedSlot = null;
  const youUps = next.youCardUpgrades;
  next.youCardUpgrades = next.enemyCardUpgrades;
  next.enemyCardUpgrades = youUps;
  return next;
}

export function viewForSeat(
  hostFrame: BattleState,
  seat: PvpSeat,
): BattleState {
  return seat === "host" ? hostFrame : flipBattle(hostFrame);
}

export function isSeatTurn(hostFrame: BattleState, seat: PvpSeat): boolean {
  if (hostFrame.winner) return false;
  if (seat === "host") return hostFrame.active === "you";
  return hostFrame.active === "enemy";
}
