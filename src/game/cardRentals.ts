/**
 * Аренда юнита из спец-бокса: срок кончился → играть нельзя.
 * Осколки и уровни прокачки не трогаем.
 */
import type { OwnedState } from "./types";

export function permanentCopies(owned: OwnedState, cardId: string): number {
  const n = owned.collection?.[cardId];
  if (n != null && n > 0) return n;
  return owned.unlocked.includes(cardId) ? 1 : 0;
}

export function rentalExpiresAt(
  owned: OwnedState,
  cardId: string,
): number | null {
  const t = Math.floor(Number(owned.cardRentals?.[cardId]) || 0);
  return t > 0 ? t : null;
}

export function hasActiveRental(
  owned: OwnedState,
  cardId: string,
  now = Date.now(),
): boolean {
  const t = rentalExpiresAt(owned, cardId);
  return t != null && t > now;
}

/** Можно класть в колоду / брать в бой. */
export function isCardPlayable(
  owned: OwnedState,
  cardId: string,
  now = Date.now(),
): boolean {
  return permanentCopies(owned, cardId) > 0 || hasActiveRental(owned, cardId, now);
}

/**
 * Аренда кончилась: убрать юнит из колод.
 * Осколки (cardShards) и апгрейды (cardUpgrades) не трогаем.
 */
export function expireCardRentals(
  owned: OwnedState,
  now = Date.now(),
): OwnedState {
  const rentals = { ...(owned.cardRentals ?? {}) };
  const expired: string[] = [];
  for (const [id, exp] of Object.entries(rentals)) {
    const t = Math.floor(Number(exp) || 0);
    if (t <= now) {
      expired.push(id);
      delete rentals[id];
    }
  }
  if (expired.length === 0) {
    if (owned.cardRentals === rentals) return owned;
    return { ...owned, cardRentals: rentals };
  }
  const expiredSet = new Set(expired);
  const decks: Record<string, string[]> = {};
  for (const [deckId, cards] of Object.entries(owned.decks ?? {})) {
    if (!Array.isArray(cards)) continue;
    decks[deckId] = cards.filter((cid) => {
      if (!expiredSet.has(cid)) return true;
      return permanentCopies(owned, cid) > 0;
    });
  }
  return { ...owned, cardRentals: rentals, decks };
}

export function formatRentalLeft(expiresAt: number, now = Date.now()): string {
  const ms = Math.max(0, expiresAt - now);
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  const hours = Math.floor((ms % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  if (days >= 1) return `${days}д ${hours}ч`;
  const mins = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000));
  if (hours >= 1) return `${hours}ч ${mins}м`;
  return `${Math.max(1, mins)}м`;
}

/** Короткое честное предупреждение перед покупкой бокса. */
export function shopBoxOwnWarn(
  owned: OwnedState,
  cardId: string,
  boxUnitLevelHint?: number,
): string | null {
  const have = permanentCopies(owned, cardId);
  if (have <= 0) {
    if (hasActiveRental(owned, cardId)) {
      return "Этот юнит уже в аренде. Покупка продлит срок и даст золото с алмазами. Купить?";
    }
    return null;
  }
  const myLv = Math.floor(Number(owned.cardUpgrades?.[cardId]) || 1);
  const boxLv = Math.max(1, Math.floor(Number(boxUnitLevelHint) || 1));
  if (myLv > boxLv) {
    return "У вас этот юнит выше уровнем. Аренда не даст вторую карту в бой и не даст осколки — только золото и алмазы. Купить?";
  }
  if (myLv < boxLv) {
    return "У вас этот юнит ниже уровнем. Аренда не поднимет уровень, второй в бой не встанет и осколков не даст — только золото и алмазы. Купить?";
  }
  return "У вас уже есть этот юнит. Вторая копия в бой не встанет — только золото и алмазы из бокса. Купить?";
}
