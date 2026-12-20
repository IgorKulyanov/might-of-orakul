import {
  DECK_SIZE,
  MIN_DECK_SIZE,
  expandDeckForBattle,
  getCard,
  maxCopiesForCard,
} from "./cards";
import { clampUpgradeLevel } from "./cardUpgrades";
import { getHero, isEpicHero } from "./heroes";
import { applySkillStateToOwned } from "./oracleSkills";
import { normalizeProgress } from "./progression";
import type { Faction, OwnedState } from "./types";

export type PvpLoadout = {
  deck: string[];
  heroId: string;
  level: number;
  skills: (string | null)[];
  cardUpgrades: Record<string, number>;
};

const BASE_HERO: Record<Faction, string> = {
  water: "hero_water",
  hell: "hero_hell",
  death: "hero_death",
  life: "hero_life",
  nature: "hero_nature",
};

function upgradeMap(raw: OwnedState["cardUpgrades"]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, value] of Object.entries(raw)) {
    if (!id) continue;
    out[id] = clampUpgradeLevel(value);
  }
  return out;
}

function ownedCount(owned: OwnedState, cardId: string): number {
  const collection = owned.collection;
  if (collection && typeof collection === "object") {
    return Math.max(0, Math.floor(Number(collection[cardId]) || 0));
  }
  return (owned.unlocked ?? []).includes(cardId) ? 1 : 0;
}

function battleDeckFromOwned(owned: OwnedState): string[] {
  const cards = owned.decks?.[owned.activeDeckId] ?? [];
  const rentals = owned.cardRentals;
  const now = Date.now();
  const out: string[] = [];
  const used: Record<string, number> = {};
  for (const id of cards) {
    if (!id) continue;
    try {
      getCard(id);
    } catch {
      continue;
    }
    const cap = maxCopiesForCard(id);
    const permanentN = ownedCount(owned, id);
    const rentalOk =
      rentals != null && Math.floor(Number(rentals[id]) || 0) > now;
    const haveN = permanentN > 0 ? permanentN : rentalOk ? 1 : 0;
    if (haveN <= 0) continue;
    const have = used[id] ?? 0;
    if (have >= cap || have >= haveN) continue;
    if (out.length >= DECK_SIZE) break;
    out.push(id);
    used[id] = have + 1;
  }
  return expandDeckForBattle(out);
}

function resolveHeroId(owned: OwnedState, home: Faction): string {
  const wanted = owned.heroId || BASE_HERO[home];
  try {
    const hero = getHero(wanted);
    if (hero.faction !== home) return BASE_HERO[home];
    if (isEpicHero(wanted) && !(owned.unlockedHeroes ?? []).includes(wanted)) {
      return BASE_HERO[home];
    }
    return wanted;
  } catch {
    return BASE_HERO[home];
  }
}

/** Боевой набор дуэли только из сейва: уровень, оракул, умения, колода, прокачка. */
export function pvpLoadoutFromOwned(
  owned: OwnedState | null | undefined,
): { ok: true; loadout: PvpLoadout } | { ok: false; error: string } {
  if (!owned || typeof owned !== "object") {
    return { ok: false, error: "Нет сейва — зайди в игру ещё раз" };
  }
  let home = owned.homeFaction;
  if (!home || !BASE_HERO[home]) {
    try {
      home = getHero(owned.heroId || "hero_life").faction;
    } catch {
      return { ok: false, error: "Сначала выбери школу оракула" };
    }
  }

  const skilled = applySkillStateToOwned(owned, home);
  const deck = battleDeckFromOwned(skilled);
  if (deck.length < MIN_DECK_SIZE) {
    return {
      ok: false,
      error: `Собери колоду в кабинете (минимум ${MIN_DECK_SIZE} карты)`,
    };
  }
  if (deck.length > DECK_SIZE) {
    return { ok: false, error: `В колоде больше ${DECK_SIZE} карт` };
  }

  return {
    ok: true,
    loadout: {
      deck,
      heroId: resolveHeroId(skilled, home),
      level: normalizeProgress(skilled).level,
      skills: skilled.oracleSkillLoadout ?? [null, null, null, null],
      cardUpgrades: upgradeMap(skilled.cardUpgrades),
    },
  };
}
