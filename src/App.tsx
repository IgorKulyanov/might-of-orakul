import { useEffect, useRef, useState } from "react";
import { alog } from "./game/actionLog";
import { ArenaHub } from "./components/ArenaHub";
import { AuthScreen } from "./components/AuthScreen";
import { Battle } from "./components/Battle";
import { Cabinet } from "./components/Cabinet";
import { CampaignMap } from "./components/CampaignMap";
import { Collection } from "./components/Collection";
import { DailyPanel } from "./components/DailyPanel";
import { FloatingBackButton } from "./components/FloatingBackButton";
import {
  trackCampaignClearedForDailies,
} from "./game/dailies";
import {
  clearOpenDailyFight,
  markOpenDailyFight,
  resolveAbandonedDailyFight,
} from "./game/dailyFightGuard";
import {
  syncLifetimeFromOwned,
  trackLifetimeTrailCleared,
} from "./game/lifetimeQuests";
import { DevSandbox } from "./components/DevSandbox";
import { HeroSelect } from "./components/HeroSelect";
import { MultiMenu } from "./components/MultiMenu";
import { OnboardingScreen } from "./components/OnboardingScreen";
import { NameOnboarding } from "./components/NameOnboarding";
import { PrologueScreen } from "./components/PrologueScreen";
import { TrailsWelcomeScreen } from "./components/TrailsWelcomeScreen";
import { SchoolTrailsScreen } from "./components/SchoolTrailsScreen";
import { HubTutorial } from "./components/HubTutorial";
import { FactionWarMap } from "./components/FactionWarMap";
import { SplashMenu } from "./components/SplashMenu";
import {
  apiWarBattleResult,
  apiWarChallengeStatus,
  type WarAttackResponse,
} from "./game/warApi";
import {
  clearPrologueSeen,
  clearTrailsWelcomeSeen,
  hasSeenPrologue,
  hasSeenTrailsWelcome,
  markPrologueSeen,
  markTrailsWelcomeSeen,
  playerHasSeenPrologue,
  withPrologueSeen,
} from "./game/prologue";
import { resetBattleTutorial } from "./game/battleTutorial";
import {
  hasSeenHubTutorial,
  HUB_TUTORIAL_TIPS,
  type HubTutorialScreen,
} from "./game/hubTutorial";
import {
  isDevToolsEnabled,
  resolveDevBattle,
  type DevBattleSetup,
} from "./game/devMode";
import { useAdminDebugSession } from "./game/useAdminDebugSession";
import {
  ARENA_ROUNDS,
  applyArenaLoss,
  applyArenaWin,
  arenaFoeLevel,
  arenaModsForRound,
  loadArena,
  refreshArenaDay,
  resetArenaProgress,
  resetArenaRun,
  type ArenaState,
} from "./game/arena";
import {
  canEnterPvp,
  clearPvpFleeLocal,
  exportPvpFleeForSync,
  recordPvpFlee,
  syncPvpFleeFromServer,
} from "./game/pvpFleeBan";
import { applyArenaRules } from "./game/battleRules";
import { FACTION_LABEL } from "./game/cards";
import { getMapNode } from "./game/mapNodes";
import {
  applyCampaignLoss,
  applyCampaignWin,
  campaignFoeLevel,
  selectCampaignDifficulty,
  clearCampaignDifficulty,
  refreshCampaignDay,
  loadCampaign,
  resetCampaignProgress,
  type CampaignState,
} from "./game/campaign";
import {
  applySchoolTrailWin,
  claimSchoolTrailGrandReward,
  prepareSchoolTrailBattle,
  resetSchoolTrailProgress,
  schoolTrailBattleDeck,
  schoolTrailDraft,
  schoolTrailEnemyHeroId,
  schoolTrailEnemyUpgrades,
  clearTrailFinaleSeen,
  clearTrailIntroSeen,
  markTrailFinaleSeen,
  markTrailIntroSeen,
  SCHOOL_TRAIL_STEPS,
  shouldShowTrailIntro,
  trailVictoryLead,
  trailVictoryTitle,
  type SchoolTrailBeat,
} from "./game/schoolTrails";
import { TrailFinaleScreen } from "./components/TrailFinaleScreen";
import { TrailIntroScreen } from "./components/TrailIntroScreen";
import {
  apiMe,
  apiPaymentOrder,
  apiPresence,
  apiTelegramAuth,
  apiRewardsBattle,
  apiRewardsClaim,
  apiUpdateMe,
  type ApiUser,
} from "./game/api";
import {
  botLevelNear,
  freshBotSeed,
  rollBotOpponent,
} from "./game/botDeck";
import { getHero } from "./game/heroes";
import {
  battleDeck,
  activeHeroId,
  applyBattleResult,
  backupOwnedForLogin,
  claimDailyQuest,
  claimLifetimeQuestReward,
  clearActiveOwned,
  clearOwnedBackup,
  hasOwnedProgress,
  hasSchoolTrailProgress,
  loadOwned,
  loadOwnedBackup,
  playerLevel,
  restoreHomeGrantedCopies,
  saveOwned,
  setHero,
  stripAccidentalHomeFaction,
} from "./game/owned";
import { catchUpShopTierShardsIfNeeded } from "./game/cardUpgrades";
import { applySkillStateToOwned } from "./game/oracleSkills";
import {
  clearSession,
  getCachedUser,
  getLastLogin,
  getToken,
  setSession,
  updateCachedUser,
} from "./game/session";
import { PvpSocket } from "./game/pvpClient";
import {
  PVP_MAX_TIMEOUTS,
  PVP_RECONNECT_MS,
  PVP_TURN_SEC,
  type PvpSeat,
  type PvpServerMsg,
  type SeatOpeningDice,
} from "./game/pvpProtocol";
import {
  clearPvpRoom,
  loadPvpRoom,
  savePvpRoom,
} from "./game/pvpSession";
import { startBattleMusic, startMenuMusic, unlockSfx } from "./game/sfx";
import { detectTelegramUser } from "./game/telegram";
import type { BattleState, Faction, OwnedState } from "./game/types";
import "./App.css";

type PvpClock = {
  turnEndsAt: number | null;
  yourTimeouts: number;
  foeTimeouts: number;
  maxTimeouts: number;
  turnLimitSec: number;
  endMessage: string | null;
  openingDice: SeatOpeningDice | null;
  openingLocked: boolean;
  needRoll: boolean;
  youRolled: boolean;
  foeRolled: boolean;
};

type PvpLink = {
  selfOnline: boolean;
  foeOnline: boolean;
  foeOfflineSince: number | null;
  reconnectDeadline: number | null;
};

type Screen =
  | "menu"
  | "campaign"
  | "arena"
  | "faction_war"
  | "war_challenge"
  | "battle"
  | "battle_bot"
  | "battle_war"
  | "battle_campaign"
  | "battle_arena"
  | "battle_school_trail"
  | "battle_pvp"
  | "battle_dev"
  | "dev"
  | "collection"
  | "hero"
  | "cabinet"
  | "multi"
  | "dailies"
  | "school_trails"
  | "school_pick"
  | "trail_intro"
  | "trail_finale"
  | "prologue";

function richerDecks(
  a: OwnedState["decks"] | undefined,
  b: OwnedState["decks"] | undefined,
): OwnedState["decks"] {
  const ids = new Set([
    ...Object.keys(a ?? {}),
    ...Object.keys(b ?? {}),
    "starter",
  ]);
  const out: OwnedState["decks"] = {};
  for (const id of ids) {
    const left = a?.[id] ?? [];
    const right = b?.[id] ?? [];
    out[id] = left.length >= right.length ? left : right;
  }
  return out;
}

/** Нужен только ник. Школа — позже через «Путь оракула», не стена на входе. */
function accountNeedsOnboarding(user: ApiUser): boolean {
  if (user.displayName && user.displayName.trim().length >= 2) return false;
  if (user.needsOnboarding && !user.displayName) return true;
  if (!user.displayName) return true;
  return false;
}

/**
 * Чистый лист для онбординга: без homeFaction, нейтральная колода (тропы вкуса).
 * Раньше setHero(hero_life) сам ставил школу «жизнь» → экран выбора скипался.
 */
function blankOnboardingOwned(): OwnedState {
  // clearActiveOwned → freshOwned уже даёт нейтралов без homeFaction.
  const next = clearActiveOwned();
  saveOwned(next);
  return next;
}

function wipeSeenKey(login: string): string {
  return `orakul-wipe-seen:${login.trim().toLowerCase()}`;
}

function readWipeSeen(login: string): number {
  try {
    return Math.max(0, Math.floor(Number(localStorage.getItem(wipeSeenKey(login))) || 0));
  } catch {
    return 0;
  }
}

function writeWipeSeen(login: string, id: number): void {
  try {
    localStorage.setItem(wipeSeenKey(login), String(Math.max(0, id)));
  } catch {
    /* ignore */
  }
}

/** Админский wipe: не поднимать старый локальный ур./кейсы поверх сервера. */
function forceBlankFromServerWipe(user: ApiUser): OwnedState {
  if (user.login) clearOwnedBackup(user.login);
  const blank = blankOnboardingOwned();
  saveOwned(blank);
  if (user.login && user.ownedWipeId) writeWipeSeen(user.login, user.ownedWipeId);
  return blank;
}

/** Слить осколки: по каждой карте берём большее (ПК/телефон не затирают друг друга). */
function mergeShardMaps(
  a?: Record<string, number> | null,
  b?: Record<string, number> | null,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const src of [a, b]) {
    if (!src || typeof src !== "object") continue;
    for (const [k, v] of Object.entries(src)) {
      const n = Math.max(0, Math.floor(Number(v) || 0));
      if (n <= 0) continue;
      out[k] = Math.max(out[k] ?? 0, n);
    }
  }
  return out;
}

function mergeUpgradeMaps(
  a?: Record<string, number> | null,
  b?: Record<string, number> | null,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const src of [a, b]) {
    if (!src || typeof src !== "object") continue;
    for (const [k, v] of Object.entries(src)) {
      const n = Math.min(3, Math.max(1, Math.floor(Number(v) || 0)));
      if (!Number.isFinite(n)) continue;
      out[k] = Math.max(out[k] ?? 1, n);
    }
  }
  return out;
}

/** Тропы: берём max по школе — иначе старый локальный 0/2 затирает серверные 5. */
function mergeTrailClearedMaps(
  ...maps: Array<Partial<Record<Faction, number>> | null | undefined>
): Partial<Record<Faction, number>> {
  const out: Partial<Record<Faction, number>> = {};
  for (const src of maps) {
    if (!src || typeof src !== "object") continue;
    for (const [k, v] of Object.entries(src)) {
      const n = Math.max(0, Math.min(5, Math.floor(Number(v) || 0)));
      if (!n) continue;
      const f = k as Faction;
      out[f] = Math.max(out[f] ?? 0, n);
    }
  }
  return out;
}

function mergeTrailDraftMaps(
  ...maps: Array<Partial<Record<Faction, string[]>> | null | undefined>
): Partial<Record<Faction, string[]>> {
  const out: Partial<Record<Faction, string[]>> = {};
  const keys = new Set<string>();
  for (const src of maps) {
    if (!src || typeof src !== "object") continue;
    for (const k of Object.keys(src)) keys.add(k);
  }
  for (const k of keys) {
    const f = k as Faction;
    const ids: string[] = [];
    for (const src of maps) {
      if (!src || typeof src !== "object") continue;
      for (const id of src[f] ?? []) ids.push(String(id));
    }
    out[f] = [...new Set(ids)];
  }
  return out;
}

/** Не выводить школу из дефолтного hero_life. */
function explicitHomeFaction(
  owned: OwnedState | null | undefined,
  heroId: string | null | undefined,
): Faction | undefined {
  if (owned?.homeFaction) return owned.homeFaction;
  if (heroId && heroId !== "hero_life") return getHeroSafeFaction(heroId);
  return undefined;
}

/** Админ «В тропы школ»: чистый искатель, мир с нуля (логин/ник на сервере). */
function freshSeekerAfterBackToTrails(user: ApiUser): OwnedState {
  if (user.login) clearOwnedBackup(user.login);
  clearActiveOwned();
  clearTrailIntroSeen();
  clearTrailFinaleSeen();
  // Две заставки пролога снова с нуля (не выкидывать искателя сразу на карту).
  if (user.login) clearPrologueSeen(user.login);
  if (user.displayName) clearPrologueSeen(user.displayName);
  if (user.login) clearTrailsWelcomeSeen(user.login);
  if (user.displayName) clearTrailsWelcomeSeen(user.displayName);
  // Обучение бою — снова на первом бое тропы.
  resetBattleTutorial();
  const next = blankOnboardingOwned();
  saveOwned(next);
  if (user.login) {
    backupOwnedForLogin(user.login, next);
    const wipeId = Math.max(0, Math.floor(Number(user.ownedWipeId) || 0));
    if (wipeId > 0) writeWipeSeen(user.login, wipeId);
  }
  return next;
}

function mergeOwnedFromServer(user: ApiUser): OwnedState {
  const wipeId = Math.max(0, Math.floor(Number(user.ownedWipeId) || 0));
  const wipeSeen = user.login ? readWipeSeen(user.login) : 0;
  const serverHasProgress =
    Boolean(user.owned?.homeFaction) ||
    hasOwnedProgress(user.owned as OwnedState);

  // Админ вернул в школы: мир/тропы/оракул обнулены, логин остаётся.
  if (user.pendingBackToTrails) {
    return freshSeekerAfterBackToTrails(user);
  }

  // Любой wipe: чистый лист. Даже если сервер уже снова «толстый»
  // (старый клиент успел залить сейв) — новый wipeId важнее локали/бэкапа.
  if (
    user.pendingWipeOwned ||
    (wipeId > 0 && wipeId > wipeSeen) ||
    (wipeId > 0 && !serverHasProgress)
  ) {
    return forceBlankFromServerWipe(user);
  }
  // Wipe уже применён на сервере, тут ещё старый сейв — выкинуть локальное.
  const dropStaleLocal = Boolean(user.login) && wipeId > 0 && wipeId > wipeSeen;
  if (dropStaleLocal && user.login) {
    clearOwnedBackup(user.login);
    clearActiveOwned();
    writeWipeSeen(user.login, wipeId);
  } else if (user.login && wipeId > wipeSeen) {
    writeWipeSeen(user.login, wipeId);
  }

  const backup = dropStaleLocal
    ? null
    : user.login
      ? loadOwnedBackup(user.login)
      : null;
  const localRaw = dropStaleLocal ? blankOnboardingOwned() : loadOwned();

  // Новый/пустой аккаунт: не тянуть чужой локальный сейв с этого ПК
  // и не угадывать школу по hero_life по умолчанию.
  if (accountNeedsOnboarding(user)) {
    // Только ЯВНЫЙ homeFaction — иначе fallthrough выводил «life» из hero_life
    // и кидал искателя с троп в основное меню.
    if (user.owned?.homeFaction) {
      /* fall through to normal merge */
    } else if (
      hasSchoolTrailProgress(user.owned as OwnedState) ||
      hasSchoolTrailProgress(localRaw) ||
      hasSchoolTrailProgress(backup)
    ) {
      const trailBase = !localRaw.homeFaction
        ? localRaw
        : backup && !backup.homeFaction
          ? backup
          : blankOnboardingOwned();
      const next = stripAccidentalHomeFaction({
        ...trailBase,
        homeFaction: undefined,
        heroId: "hero_life",
        schoolTrailCleared: mergeTrailClearedMaps(
          trailBase.schoolTrailCleared,
          user.owned?.schoolTrailCleared,
          backup?.schoolTrailCleared,
          localRaw.schoolTrailCleared,
        ),
        schoolTrailWins: Math.max(
          Math.floor(Number(trailBase.schoolTrailWins) || 0),
          Math.floor(Number(user.owned?.schoolTrailWins) || 0),
          Math.floor(Number(backup?.schoolTrailWins) || 0),
          Math.floor(Number(localRaw.schoolTrailWins) || 0),
        ),
        schoolTrailDrafts: mergeTrailDraftMaps(
          trailBase.schoolTrailDrafts,
          user.owned?.schoolTrailDrafts,
          backup?.schoolTrailDrafts,
          localRaw.schoolTrailDrafts,
        ),
        schoolTrailGrandRewardClaimed: Boolean(
          trailBase.schoolTrailGrandRewardClaimed ||
            user.owned?.schoolTrailGrandRewardClaimed ||
            backup?.schoolTrailGrandRewardClaimed ||
            localRaw.schoolTrailGrandRewardClaimed,
        ),
      });
      saveOwned(next);
      if (user.login) backupOwnedForLogin(user.login, next);
      return next;
    } else if (
      // Только если аккаунт НИКОГДА не вайпили — иначе wipe снова «оживёт».
      wipeId <= 0 &&
      backup?.homeFaction &&
      hasOwnedProgress(backup)
    ) {
      const restored = stripAccidentalHomeFaction({ ...backup });
      saveOwned(restored);
      return restored;
    } else if (
      wipeId <= 0 &&
      localRaw.homeFaction &&
      hasOwnedProgress(localRaw)
    ) {
      const restored = stripAccidentalHomeFaction(localRaw);
      saveOwned(restored);
      return restored;
    } else {
      return blankOnboardingOwned();
    }
  }

  // Бэкап по логину важнее «пустого» текущего сейва после сброса сервера
  const local =
    backup && hasOwnedProgress(backup) && !hasOwnedProgress(localRaw)
      ? backup
      : backup && hasOwnedProgress(backup)
        ? {
            ...localRaw,
            gold: Math.max(Number(localRaw.gold) || 0, Number(backup.gold) || 0),
            diamonds: Math.max(
              Number(localRaw.diamonds) || 0,
              Number(backup.diamonds) || 0,
            ),
            level: Math.max(Number(localRaw.level) || 1, Number(backup.level) || 1),
            collection: {
              ...(backup.collection ?? {}),
              ...(localRaw.collection ?? {}),
            },
            decks: richerDecks(localRaw.decks, backup.decks),
            purchased: [
              ...new Set([
                ...(backup.purchased ?? []),
                ...(localRaw.purchased ?? []),
              ]),
            ],
            unlockedHeroes: [
              ...new Set([
                ...(backup.unlockedHeroes ?? []),
                ...(localRaw.unlockedHeroes ?? []),
              ]),
            ],
            homeFaction: localRaw.homeFaction ?? backup.homeFaction,
            heroId: localRaw.heroId ?? backup.heroId,
            schoolTrailCleared: mergeTrailClearedMaps(
              backup.schoolTrailCleared,
              localRaw.schoolTrailCleared,
            ),
            schoolTrailWins: Math.max(
              Math.floor(Number(backup.schoolTrailWins) || 0),
              Math.floor(Number(localRaw.schoolTrailWins) || 0),
            ),
            schoolTrailDrafts: mergeTrailDraftMaps(
              backup.schoolTrailDrafts,
              localRaw.schoolTrailDrafts,
            ),
            schoolTrailGrandRewardClaimed: Boolean(
              backup.schoolTrailGrandRewardClaimed ||
                localRaw.schoolTrailGrandRewardClaimed,
            ),
            prologueSeen: Boolean(
              backup.prologueSeen || localRaw.prologueSeen,
            ),
          }
        : localRaw;
  const serverOwned = user.owned;
  // После wipe сервер — источник правды по герою/уровню/школе.
  const serverLeads =
    dropStaleLocal ||
    (wipeId > 0 &&
      Boolean(serverOwned?.homeFaction) &&
      local.homeFaction !== serverOwned?.homeFaction);
  // Оракул/эпики/кейсы — локальный сейв главнее: иначе после покупки эпика
  // сервер со старым heroId откатывал облик на базового.
  // Эпики только с сервера (касса); без сервера — локальный сейв.
  const unlockedHeroes = [
    ...new Set(
      serverOwned
        ? [
            ...(local.unlockedHeroes ?? []).filter(
              (id) => !/_epic$/i.test(id),
            ),
            ...(serverOwned.unlockedHeroes ?? []),
          ]
        : [...(local.unlockedHeroes ?? [])],
    ),
  ];
  const serverHero =
    user.heroId ?? serverOwned?.heroId ?? null;
  const localHero = local.heroId ?? null;
  let heroId: string;
  if (serverLeads) {
    heroId = serverHero ?? localHero ?? "hero_life";
  } else {
    // Локальный сейв главнее, НО если раса разошлась с аккаунтом на сервере —
    // это след бага «угадай расу по кейсу»; тогда верим серверу/аккаунту.
    heroId =
      localHero && localHero !== "hero_life"
        ? localHero
        : (serverHero ?? localHero ?? "hero_life");
    if (
      serverHero &&
      localHero &&
      getHeroSafeFaction(serverHero) !== getHeroSafeFaction(localHero) &&
      (Number(serverOwned?.level) || 1) > 1
    ) {
      heroId = serverHero;
    }
  }
  // homeFaction только явный — НЕ выводить из hero_life (это кидало искателя в меню).
  const homeFaction = serverLeads
    ? (explicitHomeFaction(serverOwned, serverHero) ??
      explicitHomeFaction(local, localHero))
    : (explicitHomeFaction(local, localHero) ??
      explicitHomeFaction(serverOwned, serverHero));
  if (!homeFaction) {
    // Не сносим тропы вкуса: сливаем локаль + сервер (max по школам).
    const localOnboard = loadOwned();
    const trailOwned: OwnedState = {
      ...(!localOnboard.homeFaction ? localOnboard : blankOnboardingOwned()),
      schoolTrailCleared: mergeTrailClearedMaps(
        localOnboard.schoolTrailCleared,
        serverOwned?.schoolTrailCleared,
      ),
      schoolTrailWins: Math.max(
        Math.floor(Number(localOnboard.schoolTrailWins) || 0),
        Math.floor(Number(serverOwned?.schoolTrailWins) || 0),
      ),
      schoolTrailDrafts: mergeTrailDraftMaps(
        localOnboard.schoolTrailDrafts,
        serverOwned?.schoolTrailDrafts,
      ),
      schoolTrailGrandRewardClaimed: Boolean(
        localOnboard.schoolTrailGrandRewardClaimed ||
          serverOwned?.schoolTrailGrandRewardClaimed,
      ),
      prologueSeen: Boolean(
        localOnboard.prologueSeen ||
          serverOwned?.prologueSeen ||
          (user.login && hasSeenPrologue(user.login)) ||
          (user.displayName && hasSeenPrologue(user.displayName)),
      ),
    };
    if (!trailOwned.homeFaction || hasSchoolTrailProgress(trailOwned)) {
      const next = !trailOwned.homeFaction
        ? trailOwned
        : {
            ...blankOnboardingOwned(),
            schoolTrailCleared: trailOwned.schoolTrailCleared,
            schoolTrailWins: trailOwned.schoolTrailWins,
            schoolTrailDrafts: trailOwned.schoolTrailDrafts,
            schoolTrailGrandRewardClaimed:
              trailOwned.schoolTrailGrandRewardClaimed,
            prologueSeen: trailOwned.prologueSeen,
          };
      saveOwned(next);
      if (user.login) backupOwnedForLogin(user.login, next);
      return next;
    }
    return blankOnboardingOwned();
  }
  // Коллекция/покупки: сервер — касса. Локальный max раньше оставлял бесплатные карты.
  const collection: Record<string, number> = {};
  const serverCol =
    serverOwned?.collection && typeof serverOwned.collection === "object"
      ? serverOwned.collection
      : null;
  if (serverCol) {
    for (const [id, n] of Object.entries(serverCol)) {
      const v = Math.max(0, Math.floor(Number(n) || 0));
      if (v > 0) collection[id] = v;
    }
  } else if (!serverLeads) {
    for (const [id, n] of Object.entries(local.collection ?? {})) {
      const v = Math.max(0, Math.floor(Number(n) || 0));
      if (v > 0) collection[id] = v;
    }
  }
  const unlocked = [
    ...new Set([
      ...(serverOwned?.unlocked ?? (serverLeads ? [] : local.unlocked) ?? []),
      ...Object.keys(collection),
    ]),
  ];
  const purchased = [
    ...new Set([...(serverOwned?.purchased ?? (serverLeads ? [] : local.purchased) ?? [])]),
  ];
  const decks = serverLeads
    ? richerDecks(serverOwned?.decks, { starter: [] })
    : richerDecks(local.decks, serverOwned?.decks);
  const serverLevel = Math.max(1, Number(serverOwned?.level) || 1);
  const localLevel = Math.max(1, Number(local.level) || 1);
  const level = serverLeads
    ? serverLevel
    : serverOwned != null
      ? Math.max(serverLevel, localLevel)
      : localLevel;
  const xp = serverLeads
    ? (serverOwned?.xp ?? 0)
    : serverOwned?.level && serverOwned.level > (local.level ?? 1)
      ? (serverOwned.xp ?? local.xp)
      : (local.xp ?? serverOwned?.xp);
  // Умения оракула: union — иначе ПК со старым сейвом прячет покупки с телефона
  // и потом PUT затирает сервер.
  const localSkills = Array.isArray(local.oracleSkillsOwned)
    ? local.oracleSkillsOwned.map(String)
    : [];
  const serverSkills = Array.isArray(serverOwned?.oracleSkillsOwned)
    ? serverOwned.oracleSkillsOwned.map(String)
    : [];
  const oracleSkillsOwned = serverLeads
    ? [...new Set(serverSkills)]
    : [...new Set([...localSkills, ...serverSkills])];
  const ownedSkillSet = new Set(oracleSkillsOwned);
  const loadoutFilled = (lo: unknown): number =>
    Array.isArray(lo)
      ? lo.filter((id) => typeof id === "string" && ownedSkillSet.has(id))
          .length
      : 0;
  const localLoadout = local.oracleSkillLoadout;
  const serverLoadout = serverOwned?.oracleSkillLoadout;
  const oracleSkillLoadout = serverLeads
    ? serverLoadout
    : loadoutFilled(serverLoadout) >= loadoutFilled(localLoadout)
      ? (serverLoadout ?? localLoadout)
      : (localLoadout ?? serverLoadout);
  let willPoints: number | undefined;
  if (serverLeads) {
    willPoints =
      serverOwned?.willPoints != null
        ? Math.max(0, Math.floor(Number(serverOwned.willPoints) || 0))
        : undefined;
  } else if (serverOwned?.willPoints != null && local.willPoints != null) {
    // У кого больше купленных умений — его остаток очков (уже потратил).
    if (serverSkills.length > localSkills.length) {
      willPoints = Math.max(0, Math.floor(Number(serverOwned.willPoints) || 0));
    } else if (localSkills.length > serverSkills.length) {
      willPoints = Math.max(0, Math.floor(Number(local.willPoints) || 0));
    } else {
      willPoints = Math.min(
        Math.max(0, Math.floor(Number(local.willPoints) || 0)),
        Math.max(0, Math.floor(Number(serverOwned.willPoints) || 0)),
      );
    }
  } else if (serverOwned?.willPoints != null) {
    willPoints = Math.max(0, Math.floor(Number(serverOwned.willPoints) || 0));
  } else if (local.willPoints != null) {
    willPoints = Math.max(0, Math.floor(Number(local.willPoints) || 0));
  }

  const merged: OwnedState = {
    ...local,
    // Валюта: сервер главнее (покупки/штрафы). Награды боя уходят PUT-ом до релогина.
    gold:
      serverOwned != null && serverOwned.gold != null
        ? Math.max(0, Number(serverOwned.gold) || 0)
        : Math.max(0, Number(local.gold) || 0),
    diamonds:
      serverOwned != null && serverOwned.diamonds != null
        ? Math.max(0, Number(serverOwned.diamonds) || 0)
        : Math.max(0, Number(local.diamonds) || 0),
    level,
    xp,
    heroId,
    homeFaction,
    unlockedHeroes,
    unlocked,
    purchased,
    collection,
    decks,
    // Осколки/кач: max(локаль, сервер) — иначе пустой {} с телефона затирает покупки с ПК.
    cardUpgrades: mergeUpgradeMaps(
      serverLeads ? undefined : local.cardUpgrades,
      serverOwned?.cardUpgrades,
    ),
    // Онлайн осколки пишет только сервер. Локальный max воскрешал старый счётчик.
    cardShards:
      serverOwned?.cardShards && typeof serverOwned.cardShards === "object"
        ? serverOwned.cardShards
        : mergeShardMaps(local.cardShards, undefined),
    activeDeckId: serverLeads
      ? (serverOwned?.activeDeckId ?? "starter")
      : (local.activeDeckId ?? serverOwned?.activeDeckId ?? "starter"),
    oracleSkillsOwned,
    oracleSkillLoadout: Array.isArray(oracleSkillLoadout)
      ? oracleSkillLoadout
      : undefined,
    willPoints,
    shopTierShardCatchUp: Math.max(
      Math.floor(Number(local.shopTierShardCatchUp) || 0),
      Math.floor(Number(serverOwned?.shopTierShardCatchUp) || 0),
    ),
    schoolTrailWins: Math.max(
      Math.floor(Number(local.schoolTrailWins) || 0),
      Math.floor(Number(serverOwned?.schoolTrailWins) || 0),
    ),
    schoolTrailCleared: mergeTrailClearedMaps(
      local.schoolTrailCleared,
      serverOwned?.schoolTrailCleared,
    ),
    schoolTrailDrafts: mergeTrailDraftMaps(
      local.schoolTrailDrafts,
      serverOwned?.schoolTrailDrafts,
    ),
    schoolTrailGrandRewardClaimed: Boolean(
      local.schoolTrailGrandRewardClaimed ||
        serverOwned?.schoolTrailGrandRewardClaimed,
    ),
    prologueSeen: Boolean(
      local.prologueSeen ||
        serverOwned?.prologueSeen ||
        (user.login && hasSeenPrologue(user.login)) ||
        (user.displayName && hasSeenPrologue(user.displayName)),
    ),
  };
  let next = homeFaction
    ? applySkillStateToOwned(setHero(merged, heroId), homeFaction)
    : merged;
  next = stripAccidentalHomeFaction(next);
  // Уже на 15+ без осколков нового тира — разовый догон (старый дроп их топил).
  next = catchUpShopTierShardsIfNeeded(next).owned;
  next = restoreHomeGrantedCopies(next);
  saveOwned(next);
  if (user.login) backupOwnedForLogin(user.login, next);
  return next;
}

/** Админ-флаги с сервера: полный wipe / сброс тропы / снятие бана PvP. */
async function applyServerAdminFlags(
  token: string,
  user: ApiUser,
  setCampaignState: (c: CampaignState) => void,
  setArenaState?: (a: ArenaState) => void,
): Promise<ApiUser> {
  const patch: Parameters<typeof apiUpdateMe>[1] = {};
  if (user.pendingClearPvpBan) {
    clearPvpFleeLocal();
    patch.clearPendingClearPvpBan = true;
  } else if (user.pvpFlee) {
    syncPvpFleeFromServer(user.pvpFlee);
  }
  const wipeId = Math.max(0, Math.floor(Number(user.ownedWipeId) || 0));
  const wipeSeen = user.login ? readWipeSeen(user.login) : 0;
  const serverBlank =
    !user.owned?.homeFaction &&
    !(user.owned && hasOwnedProgress(user.owned as OwnedState));
  // Админ: назад в школы — мир с нуля, ник/логин на сервере.
  if (user.pendingBackToTrails) {
    freshSeekerAfterBackToTrails(user);
    setCampaignState(resetCampaignProgress());
    setArenaState?.(resetArenaProgress());
    try {
      for (const k of Object.keys(localStorage)) {
        if (
          /^(orakul-arena|orakul-dailies|orakul-daily-missions|orakul-campaign(?!-flags)|orakul-trail-|orakul-prologue-seen:|orakul_battle_tutorial)/i.test(
            k,
          )
        ) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      /* ignore */
    }
    patch.clearPendingBackToTrails = true;
    patch.clearPendingResetCampaign = true;
  } else if (
    user.pendingWipeOwned ||
    (wipeId > 0 && wipeId > wipeSeen && serverBlank)
  ) {
    // wipeSeen пишем только в forceBlank/merge — иначе Math.max вернёт ур.
    clearActiveOwned();
    if (user.login) clearOwnedBackup(user.login);
    try {
      for (const k of Object.keys(localStorage)) {
        if (
          /^(arcane-duel-|orakul-owned-backup:|orakul-arena|orakul-dailies|orakul-daily-missions|orakul-campaign(?!-flags)|orakul_action)/i.test(
            k,
          )
        ) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      /* ignore */
    }
    clearActiveOwned();
    setCampaignState(resetCampaignProgress());
    setArenaState?.(resetArenaProgress());
    if (user.pendingWipeOwned) {
      patch.clearPendingWipeOwned = true;
      patch.clearPendingResetCampaign = true;
    } else if (user.pendingResetCampaign) {
      patch.clearPendingResetCampaign = true;
    }
  } else if (user.pendingResetCampaign) {
    setCampaignState(resetCampaignProgress());
    patch.clearPendingResetCampaign = true;
  }
  // Всегда подстраховать сервер актуальным локальным баном (если строже)
  const localFlee = exportPvpFleeForSync();
  if (localFlee.fleeCount > 0 || localFlee.bannedUntil > Date.now()) {
    patch.pvpFlee = localFlee;
  }
  if (Object.keys(patch).length === 0) return user;
  try {
    const { user: synced } = await apiUpdateMe(token, patch, {
      timeoutMs: 3500,
      retries: 1,
    });
    return synced;
  } catch {
    return user;
  }
}

function getHeroSafeFaction(heroId: string) {
  try {
    return getHero(heroId).faction;
  } catch {
    return "life" as const;
  }
}

function WarChallengeWait({
  battle,
  authToken,
  onBot,
  onLive,
  onCancel,
}: {
  battle: WarAttackResponse;
  authToken: string | null;
  onBot: (payload: WarAttackResponse) => void;
  onLive: (battleId: string, pvpCode: string) => void;
  onCancel: () => void;
}) {
  const [leftSec, setLeftSec] = useState(() => {
    const exp = battle.challengeExpiresAt || Date.now() + 30_000;
    return Math.max(0, Math.ceil((exp - Date.now()) / 1000));
  });
  const settled = useRef(false);
  const onBotRef = useRef(onBot);
  const onLiveRef = useRef(onLive);
  onBotRef.current = onBot;
  onLiveRef.current = onLive;

  useEffect(() => {
    const tick = window.setInterval(() => {
      const exp = battle.challengeExpiresAt || 0;
      setLeftSec(Math.max(0, Math.ceil((exp - Date.now()) / 1000)));
    }, 250);
    return () => window.clearInterval(tick);
  }, [battle.challengeExpiresAt]);

  useEffect(() => {
    if (!authToken || settled.current) return;
    let dead = false;
    const pull = async () => {
      try {
        const st = await apiWarChallengeStatus(authToken, battle.battleId);
        if (dead || settled.current) return;
        if (st.status === "accepted" && st.pvpCode) {
          settled.current = true;
          onLiveRef.current(battle.battleId, st.pvpCode);
          return;
        }
        if (st.status === "bot") {
          settled.current = true;
          onBotRef.current({
            ...battle,
            mode: "bot",
            snapshot: st.snapshot || battle.snapshot,
          });
        }
      } catch {
        /* сеть */
      }
    };
    void pull();
    const id = window.setInterval(pull, 1500);
    return () => {
      dead = true;
      window.clearInterval(id);
    };
  }, [authToken, battle]);

  return (
    <div className="auth-screen war-challenge-wait">
      <h1>Ждём ответа</h1>
      <p className="hint">
        {battle.defenderName} онлайн. Может принять бой сам или отказать —
        тогда сразишься с ботом его колоды.
      </p>
      <p className="war-challenge-timer">{leftSec}с</p>
      <button type="button" className="ghost" onClick={onCancel}>
        ← К карте (бой решится без тебя)
      </button>
    </div>
  );
}

export default function App() {
  const [boot, setBoot] = useState(true);
  const [pvpInviteCode, setPvpInviteCode] = useState("");
  const [token, setToken] = useState<string | null>(() => getToken());
  const [user, setUser] = useState<ApiUser | null>(() => getCachedUser());
  const [screen, setScreen] = useState<Screen>("menu");
  const [trailsWelcomeClosed, setTrailsWelcomeClosed] = useState(false);

  useEffect(() => {
    setTrailsWelcomeClosed(false);
  }, [user?.login, user?.displayName]);
  const [owned, setOwned] = useState<OwnedState>(() => loadOwned());
  const [campaign, setCampaign] = useState<CampaignState>(() => {
    // Брошенный бой тропы/арены (закрыл вкладку) = поражение на сегодня.
    resolveAbandonedDailyFight();
    return loadCampaign();
  });
  const [campaignNode, setCampaignNode] = useState(1);
  const [arena, setArena] = useState<ArenaState>(() => loadArena());
  const [arenaRound, setArenaRound] = useState(1);
  const [devSetup, setDevSetup] = useState<DevBattleSetup | null>(null);
  /** Seed соперника: новый на вход в бой и на «Новая битва». */
  const [botSeed, setBotSeed] = useState(() => freshBotSeed());
  /** Атака Войны фракций: снимок защитника с сервера. */
  const [warBattle, setWarBattle] = useState<WarAttackResponse | null>(null);
  const warBattleRef = useRef<WarAttackResponse | null>(null);
  warBattleRef.current = warBattle;
  /** Живой PvP после принятия вызова войны. */
  const warLiveRef = useRef<{
    battleId: string;
    role: "attacker" | "defender";
  } | null>(null);
  const warExitToMapRef = useRef(false);
  /** Текущий бой тропы вкуса (онбординг). id стабилен — иначе смена draft на победе ремаунтит Battle. */
  const [trailFight, setTrailFight] = useState<{
    faction: Faction;
    step: number;
    id: string;
  } | null>(null);
  const trailFightRef = useRef(trailFight);
  trailFightRef.current = trailFight;
  /** Вступление перед 1-м флагом — после слайдов открывается карточка «В бой». */
  const [pendingTrailFight, setPendingTrailFight] = useState<{
    faction: Faction;
    step: number;
    id: string;
  } | null>(null);
  /** После интро — открыть короткую карточку боя на карте. */
  const [trailFightConfirm, setTrailFightConfirm] = useState<{
    faction: Faction;
    step: number;
  } | null>(null);
  /** После 5/5 — заставка «Поздравляем» перед возвратом на карту. */
  const [pendingTrailFinale, setPendingTrailFinale] = useState<Faction | null>(
    null,
  );
  const pendingTrailFinaleRef = useRef<Faction | null>(null);

  const openTrailFinale = (faction: Faction) => {
    pendingTrailFinaleRef.current = faction;
    setPendingTrailFinale(faction);
    setScreen("trail_finale");
  };

  const clearTrailFinale = () => {
    pendingTrailFinaleRef.current = null;
    setPendingTrailFinale(null);
  };

  /** Выход из боя тропы → финал школы (если 5/5), иначе карта. */
  const leaveSchoolTrailBattle = () => {
    setTrailFight(null);
    const finale = pendingTrailFinaleRef.current;
    if (finale) {
      openTrailFinale(finale);
      return;
    }
    setScreen("school_trails");
  };

  /** Пауза после победы на тропе — пока открыта, следующий бой нельзя. */
  const [trailBeat, setTrailBeat] = useState<SchoolTrailBeat | null>(null);
  const trailBeatRef = useRef<SchoolTrailBeat | null>(null);
  trailBeatRef.current = trailBeat;
  const adminDebug = useAdminDebugSession();
  const devToolsOn = adminDebug.active && isDevToolsEnabled();
  /** После арены/тропы/заданий открыть подменю ежедневных, не корень хаба. */
  const [openDailyHub, setOpenDailyHub] = useState(false);
  const backToDailyHub = () => {
    setOpenDailyHub(true);
    setScreen("menu");
  };
  const [hubTutStep, setHubTutStep] = useState<number | null>(() =>
    hasSeenHubTutorial() ? null : 0,
  );
  const [pvpState, setPvpState] = useState<BattleState | null>(null);
  const [pvpRemoteFx, setPvpRemoteFx] = useState<{
    fx: import("./game/engine").BattleFx;
    seq: number;
    atState?: BattleState;
  } | null>(null);
  const [pvpSeat, setPvpSeat] = useState<PvpSeat>("host");
  const [pvpMatchKey, setPvpMatchKey] = useState(0);
  const [pvpClock, setPvpClock] = useState<PvpClock>({
    turnEndsAt: null,
    yourTimeouts: 0,
    foeTimeouts: 0,
    maxTimeouts: PVP_MAX_TIMEOUTS,
    turnLimitSec: PVP_TURN_SEC,
    endMessage: null,
    openingDice: null,
    openingLocked: false,
    needRoll: false,
    youRolled: false,
    foeRolled: false,
  });
  const [pvpLink, setPvpLink] = useState<PvpLink>({
    selfOnline: true,
    foeOnline: true,
    foeOfflineSince: null,
    reconnectDeadline: null,
  });
  const pvpSocketRef = useRef<PvpSocket | null>(null);
  const pvpSettledRef = useRef(false);
  const pvpBattleSeqRef = useRef(0);
  /** Код комнаты — для возврата в бой после звонка/свёртки. */
  const pvpRoomCodeRef = useRef<string | null>(null);
  const pvpReconnectingRef = useRef(false);
  /** Анти-thrash: раньше этого момента новый сокет не открываем (backoff после неудач). */
  const pvpReconnectNotBeforeRef = useRef(0);
  const pvpReconnectFailsRef = useRef(0);
  const pvpReconnectTimerRef = useRef<number | null>(null);
  /** Возврат во вкладку: старый lastMsgAt не считаем «мёртвым» каналом сразу. */
  const pvpResumeAtRef = useRef(0);
  /** Блокировка двойной отправки хода, пока сервер не подтвердил новый seq. */
  const pvpSendLockRef = useRef<{ seq: number; at: number } | null>(null);
  const pvpAutoRejoinTriedRef = useRef(false);
  const userRef = useRef(user);
  userRef.current = user;
  /** Не перезапускать FX на догон-пакетах с тем же fxSeq (300/900ms / sync). */
  const pvpRemoteFxSeqRef = useRef(0);
  /** Сбежал из PvP — без наград (даже утешительных). */
  const pvpFledRef = useRef(false);
  /** Вышел из тропы/арены до конца — поражение без наград боя. */
  const runForfeitRef = useRef(false);
  const pvpStateRef = useRef(pvpState);
  pvpStateRef.current = pvpState;
  const ownedRef = useRef(owned);
  ownedRef.current = owned;
  const campaignRef = useRef(campaign);
  campaignRef.current = campaign;
  const campaignNodeRef = useRef(campaignNode);
  campaignNodeRef.current = campaignNode;
  const arenaRef = useRef(arena);
  arenaRef.current = arena;
  const arenaRoundRef = useRef(arenaRound);
  arenaRoundRef.current = arenaRound;
  const screenRef = useRef(screen);
  screenRef.current = screen;

  useEffect(() => {
    alog("nav", "screen", { screen });
  }, [screen]);

  const handlePvpServerMsg = (msg: PvpServerMsg) => {
    if (msg.type === "battle") {
      const finished = Boolean(msg.matchEnded) || Boolean(msg.state.winner);
      if (pvpSettledRef.current && !finished) return;
      if (finished) {
        pvpSettledRef.current = true;
        clearPvpRoom();
      }
      const seq = msg.battleSeq ?? 0;
      // Старый снимок не разблокирует ход: только clock/state с seq >= текущего.
      if (seq > 0 && seq < pvpBattleSeqRef.current && !finished) return;
      if (seq > pvpBattleSeqRef.current) pvpBattleSeqRef.current = seq;
      const lock = pvpSendLockRef.current;
      if (lock && seq > lock.seq) pvpSendLockRef.current = null;
      if (msg.code) {
        pvpRoomCodeRef.current = msg.code;
        savePvpRoom(msg.code, msg.youAre, userRef.current?.login);
      }
      setPvpSeat(msg.youAre);
      setPvpState({
        ...msg.state,
        // Сервер — истина по чьему ходу; не оставляем «залипший» ход с прошлого пакета.
        active: msg.state.active,
      });
      setPvpLink({
        selfOnline: msg.youOnline !== false,
        foeOnline: msg.foeOnline !== false,
        foeOfflineSince: msg.foeOfflineSince ?? null,
        reconnectDeadline:
          msg.reconnectDeadline ??
          (msg.foeOfflineSince != null
            ? msg.foeOfflineSince + PVP_RECONNECT_MS
            : null),
      });
      if (
        msg.fx &&
        msg.fxSeq != null &&
        msg.fxSeq > pvpRemoteFxSeqRef.current
      ) {
        pvpRemoteFxSeqRef.current = msg.fxSeq;
        setPvpRemoteFx({
          fx: msg.fx,
          seq: msg.fxSeq,
          atState: msg.state,
        });
      }
      setPvpClock((c) => ({
        ...c,
        turnEndsAt: finished ? null : msg.turnEndsAt,
        yourTimeouts: msg.yourTimeouts,
        foeTimeouts: msg.foeTimeouts,
        maxTimeouts: msg.maxTimeouts,
        turnLimitSec: msg.turnLimitSec,
        openingDice: null,
        openingLocked: false,
        needRoll: false,
        youRolled: true,
        foeRolled: true,
        endMessage: finished
          ? (c.endMessage ??
            msg.endMessage ??
            (msg.youWon ? "Победа!" : "Поражение"))
          : c.endMessage,
      }));
      if (screenRef.current !== "battle_pvp") {
        setScreen("battle_pvp");
      }
    }
    if (msg.type === "ended") {
      pvpSettledRef.current = true;
      clearPvpRoom();
      pvpSendLockRef.current = null;
      setPvpClock((c) => ({
        ...c,
        turnEndsAt: null,
        endMessage: msg.message,
        openingLocked: false,
        needRoll: false,
      }));
      setPvpState((s) => {
        if (!s) return s;
        if (s.winner) return s;
        const won = msg.youWon;
        return {
          ...s,
          winner: won ? "you" : "enemy",
          you: won ? s.you : { ...s.you, hp: 0 },
          enemy: won ? { ...s.enemy, hp: 0 } : s.enemy,
          log: [msg.message, ...s.log].slice(0, 12),
        };
      });
    }
    if (msg.type === "peer_left" || msg.type === "error") {
      // Отказ в ходе приходит без нового seq — иначе блок висит до 2.5с.
      pvpSendLockRef.current = null;
      const deadRoom =
        /комната не найдена|бой уже закончился|не твой бой/i.test(
          msg.message || "",
        );
      if (deadRoom) {
        clearPvpRoom();
        pvpRoomCodeRef.current = null;
      }
      setPvpState((s) =>
        s
          ? {
              ...s,
              log: [msg.message, ...s.log].slice(0, 12),
            }
          : s,
      );
      if (/соперник без связи|ждём/i.test(msg.message || "")) {
        setPvpLink((l) => ({
          ...l,
          foeOnline: false,
          foeOfflineSince: l.foeOfflineSince ?? Date.now(),
          reconnectDeadline:
            l.reconnectDeadline ?? Date.now() + PVP_RECONNECT_MS,
        }));
      }
      if (/соперник вернулся/i.test(msg.message || "")) {
        setPvpLink((l) => ({
          ...l,
          foeOnline: true,
          foeOfflineSince: null,
          reconnectDeadline: null,
        }));
      }
    }
  };

  /** После звонка/свёртки/F5: новый сокет + rejoin по коду комнаты. */
  const reconnectPvpBattle = async (opts?: { force?: boolean }) => {
    if (pvpReconnectingRef.current || pvpSettledRef.current) return;
    const code =
      pvpRoomCodeRef.current ||
      loadPvpRoom(userRef.current?.login)?.code ||
      null;
    const t = token ?? getToken();
    if (!code || !t) return;
    const live = pvpSocketRef.current;
    if (!opts?.force && live?.connected && screenRef.current === "battle_pvp") {
      try {
        live.ping();
        live.sync();
        unlockSfx();
        setPvpLink((l) => ({ ...l, selfOnline: true }));
      } catch {
        /* fall through to full reconnect */
      }
      if (live.connected) return;
    }
    // focus+visibility+pageshow+тик+drop приходят пачкой — один новый сокет, не пять.
    const wait = pvpReconnectNotBeforeRef.current - Date.now();
    if (wait > 0) {
      if (pvpReconnectTimerRef.current == null) {
        pvpReconnectTimerRef.current = window.setTimeout(() => {
          pvpReconnectTimerRef.current = null;
          if (screenRef.current !== "battle_pvp") return;
          void reconnectPvpBattle(opts);
        }, wait);
      }
      return;
    }
    pvpReconnectingRef.current = true;
    pvpReconnectNotBeforeRef.current = Date.now() + 2_000;
    setPvpLink((l) => ({ ...l, selfOnline: false }));
    setPvpState((s) =>
      s
        ? {
            ...s,
            log: ["Восстанавливаем связь с боем…", ...s.log].slice(0, 12),
          }
        : s,
    );
    try {
      try {
        // Не leave: живой старый сокет закроет сервер после rejoin — без ложного «офлайн».
        pvpSocketRef.current?.retire();
      } catch {
        /* ignore */
      }
      const next = new PvpSocket();
      pvpSocketRef.current = next;
      next.setDropHandler(() => {
        void reconnectPvpBattle();
      });
      await next.connect(t, handlePvpServerMsg);
      // Пока ждали connect — вышли из боя или начали новый.
      if (pvpSocketRef.current !== next) {
        next.leave({ silent: true });
        return;
      }
      pvpRoomCodeRef.current = code;
      next.rejoin(code, t);
      pvpReconnectFailsRef.current = 0;
      pvpReconnectNotBeforeRef.current = Date.now() + 2_000;
      setPvpLink((l) => ({ ...l, selfOnline: true }));
      unlockSfx();
    } catch {
      pvpReconnectFailsRef.current += 1;
      pvpReconnectNotBeforeRef.current =
        Date.now() + Math.min(15_000, 1_000 * 2 ** pvpReconnectFailsRef.current);
      setPvpLink((l) => ({ ...l, selfOnline: false }));
      setPvpState((s) =>
        s
          ? {
              ...s,
              log: [
                "Нет связи — открой вкладку снова или обнови страницу",
                ...s.log,
              ].slice(0, 12),
            }
          : s,
      );
    } finally {
      pvpReconnectingRef.current = false;
    }
  };

  // Пока бой — тянем стол + пульс; при обрыве/возврате с звонка — reconnect.
  useEffect(() => {
    if (screen !== "battle_pvp") return;
    let lastTickAt = Date.now();
    let resumeTimer: number | null = null;
    const tick = () => {
      const now = Date.now();
      // Вкладка спала (таймеры заморожены) — сначала дать пингу ответить.
      if (now - lastTickAt > 3_000) pvpResumeAtRef.current = now;
      lastTickAt = now;
      if (pvpSettledRef.current) return;
      const sock = pvpSocketRef.current;
      if (!sock?.connected) {
        setPvpLink((l) => ({ ...l, selfOnline: false }));
        void reconnectPvpBattle();
        return;
      }
      const age = sock.linkAgeMs();
      if (
        age != null &&
        age > 12_000 &&
        now - pvpResumeAtRef.current > 5_000
      ) {
        // OPEN, но молчит (зомби после сна) — без force ветка ping/sync вернулась бы сразу.
        setPvpLink((l) => ({ ...l, selfOnline: false }));
        void reconnectPvpBattle({ force: true });
        return;
      }
      try {
        sock.ping();
        sock.sync();
        setPvpLink((l) => ({ ...l, selfOnline: true }));
      } catch {
        setPvpLink((l) => ({ ...l, selfOnline: false }));
        void reconnectPvpBattle();
      }
      const lock = pvpSendLockRef.current;
      if (lock && Date.now() - lock.at > 2500) pvpSendLockRef.current = null;
    };
    tick();
    const id = window.setInterval(tick, 1000);
    const onResume = () => {
      if (document.visibilityState !== "visible") return;
      unlockSfx();
      pvpResumeAtRef.current = Date.now();
      if (resumeTimer != null) return;
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        void reconnectPvpBattle();
      }, 300);
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("focus", onResume);
    return () => {
      window.clearInterval(id);
      if (resumeTimer != null) window.clearTimeout(resumeTimer);
      if (pvpReconnectTimerRef.current != null) {
        window.clearTimeout(pvpReconnectTimerRef.current);
        pvpReconnectTimerRef.current = null;
      }
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("focus", onResume);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, pvpMatchKey]);

  // После F5/закрытия вкладки — сразу вернуть в тот же бой.
  useEffect(() => {
    if (boot || !token || !user) return;
    if (user.needsEmailVerify) return;
    if (pvpAutoRejoinTriedRef.current) return;
    if (screenRef.current === "battle_pvp" && pvpStateRef.current) return;
    const stored = loadPvpRoom(user.login);
    if (!stored) return;
    pvpAutoRejoinTriedRef.current = true;
    pvpRoomCodeRef.current = stored.code;
    pvpSettledRef.current = false;
    pvpFledRef.current = false;
    setPvpSeat(stored.seat);
    setPvpMatchKey((n) => n + 1);
    setScreen("battle_pvp");
    setPvpLink({
      selfOnline: false,
      foeOnline: true,
      foeOfflineSince: null,
      reconnectDeadline: null,
    });
    void reconnectPvpBattle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boot, token, user?.login]);

  // Пульс «онлайн» для админки (раз в ~30с + при смене экрана).
  useEffect(() => {
    if (boot || !token) return;
    const mapScreen = (s: Screen): string => {
      if (s === "battle_pvp") return "battle_pvp";
      if (
        s === "battle" ||
        s === "battle_bot" ||
        s === "battle_war" ||
        s === "battle_campaign" ||
        s === "battle_arena" ||
        s === "battle_dev"
      ) {
        return "battle";
      }
      if (s === "multi") return "multi";
      if (s === "cabinet" || s === "collection" || s === "hero") {
        return "cabinet";
      }
      return "menu";
    };
    let cancelled = false;
    const beat = () => {
      if (cancelled || document.visibilityState === "hidden") return;
      const t = token ?? getToken();
      if (!t) return;
      void apiPresence(t, mapScreen(screenRef.current)).catch(() => {
        /* сеть/сон — не мешаем игре */
      });
    };
    beat();
    const id = window.setInterval(beat, 30_000);
    const onVis = () => {
      if (document.visibilityState === "visible") beat();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [boot, token, screen]);

  // Только классический ложный homeFaction (life/hero_life). НЕ кидать на school_trails —
  // иначе логин/кэш выкидывал всех искателей с хаба.
  useEffect(() => {
    if (boot || !token || !user) return;
    const cur = ownedRef.current;
    if (!cur.homeFaction) return;
    const fixed = stripAccidentalHomeFaction(cur);
    if (fixed.homeFaction === cur.homeFaction) return;
    if (!fixed.homeFaction) {
      saveOwned(fixed);
      setOwned(fixed);
      ownedRef.current = fixed;
    }
  }, [boot, token, user?.login, owned.homeFaction]);

  // Сервер/другой ПК уже выбрал школу — увести с карты троп в мир.
  useEffect(() => {
    if (boot || !token || !user) return;
    if (!owned.homeFaction) return;
    setScreen((s) =>
      s === "school_trails" || s === "school_pick" || s === "prologue"
        ? "menu"
        : s,
    );
  }, [boot, token, user?.login, owned.homeFaction]);

  // Выпускник не должен снова попасть на экран выбора оракула.
  useEffect(() => {
    if (boot || !token || !user) return;
    if (!owned.homeFaction) return;
    if (screen !== "school_pick") return;
    setScreen("school_trails");
  }, [boot, token, user?.login, owned.homeFaction, screen]);

  // Музыку не автозапускаем: тихий вход. Боевой трек — только если уже включили в ⚙.
  useEffect(() => {
    if (boot) return;
    const inBattle =
      screen === "battle" ||
      screen === "battle_bot" ||
      screen === "battle_war" ||
      screen === "battle_campaign" ||
      screen === "battle_arena" ||
      screen === "battle_school_trail" ||
      screen === "battle_pvp" ||
      screen === "battle_dev";
    unlockSfx();
    if (inBattle) void startBattleMusic();
    else void startMenuMusic(); // при mute только помечает «меню», play нет
  }, [boot, screen]);

  useEffect(() => {
    let cancelled = false;

    async function bootSession() {
      const tg = detectTelegramUser();
      const existing = getToken();
      const cached = getCachedUser();

      // Сразу в UI из кэша — не ждём VPS/CF. Сервер догоняем фоном.
      if (existing && cached) {
        setToken(existing);
        setUser(cached);
        setOwned(loadOwned());
        setBoot(false);
      } else if (!tg) {
        setBoot(false);
      }

      if (tg) {
        try {
          const res = await apiTelegramAuth({
            telegramId: tg.telegramId,
            firstName: tg.firstName,
            initData: tg.initData,
          });
          if (cancelled) return;
          setSession(res.token, res.user);
          setToken(res.token);
          const flagged = await applyServerAdminFlags(
            res.token,
            res.user,
            setCampaign,
            setArena,
          );
          setUser(flagged);
          setOwned(mergeOwnedFromServer(flagged));
          setBoot(false);
          return;
        } catch {
          if (!cancelled) setBoot(false);
          /* fall through to token refresh */
        }
      }

      if (!existing) return;

      try {
        const { user: me } = await apiMe(existing, {
          timeoutMs: 4000,
          retries: 1,
        });
        if (cancelled) return;
        setToken(existing);
        const flagged = await applyServerAdminFlags(
          existing,
          me,
          setCampaign,
          setArena,
        );
        updateCachedUser(flagged);
        setUser(flagged);
        const merged = mergeOwnedFromServer(flagged);
        setOwned(merged);
        // Кэш мог быть «искатель», а сервер уже в мире — не оставлять на тропах.
        if (merged.homeFaction || flagged.owned?.homeFaction) {
          setScreen((s) =>
            s === "school_trails" ||
            s === "prologue" ||
            s === "school_pick" ||
            s === "menu"
              ? "menu"
              : s,
          );
        } else if (!merged.homeFaction) {
          setScreen((s) =>
            s === "menu" || s === "cabinet" || s === "collection"
              ? "school_trails"
              : s,
          );
        }
      } catch (e) {
        const status =
          e && typeof e === "object" && "status" in e
            ? Number((e as { status?: number }).status)
            : 0;
        // Мёртвый токен: кэш рисовал «как будто вошёл», а в комнату PvP не пускало.
        if (status === 401 || status === 403) {
          if (!cancelled) {
            clearSession();
            setToken(null);
            setUser(null);
          }
        }
        // Иначе кэш уже на экране — ничего не сбрасываем.
      } finally {
        if (!cancelled) setBoot(false);
      }
    }

    void bootSession();
    return () => {
      cancelled = true;
    };
  }, []);

  // Ссылка из Telegram: ?pvp=CODE → сразу в мульти.
  useEffect(() => {
    if (boot) return;
    if (!token || !user) return;
    if (user.needsEmailVerify) return;
    try {
      const q = new URLSearchParams(window.location.search);
      const raw = String(q.get("pvp") || q.get("room") || "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
      if (raw.length < 3) return;
      setPvpInviteCode(raw);
      setScreen("multi");
      const u = new URL(window.location.href);
      u.searchParams.delete("pvp");
      u.searchParams.delete("room");
      window.history.replaceState({}, "", u.pathname + u.search + u.hash);
    } catch {
      /* ignore */
    }
  }, [boot, token, user]);

  // Возврат с ЮKassa (?paid=1&order=…) — дотянуть алмазы с сервера.
  useEffect(() => {
    if (boot) return;
    const t = token ?? getToken();
    if (!t) return;
    let orderId: string | null = null;
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("paid") === "1") {
        orderId = q.get("order");
      }
      if (!orderId) {
        orderId = sessionStorage.getItem("orakul_pending_order");
      }
    } catch {
      return;
    }
    if (!orderId) return;

    let cancelled = false;
    const cleanUrl = () => {
      try {
        const u = new URL(window.location.href);
        if (u.searchParams.has("paid") || u.searchParams.has("order")) {
          u.searchParams.delete("paid");
          u.searchParams.delete("order");
          window.history.replaceState({}, "", u.pathname + u.hash);
        }
        sessionStorage.removeItem("orakul_pending_order");
      } catch {
        /* ignore */
      }
    };

    void (async () => {
      for (let i = 0; i < 8; i++) {
        if (cancelled) return;
        try {
          const { order } = await apiPaymentOrder(t, orderId!);
          if (order?.status === "paid") {
            const { user: me } = await apiMe(t);
            if (cancelled) return;
            updateCachedUser(me);
            setUser(me);
            setOwned(mergeOwnedFromServer(me));
            cleanUrl();
            window.alert(
              `Оплата прошла! Начислено ${order.diamonds} алм. Приятной игры.`,
            );
            setScreen("collection");
            return;
          }
          if (order?.status === "canceled") {
            cleanUrl();
            window.alert("Оплата отменена.");
            return;
          }
        } catch {
          /* retry */
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (!cancelled) {
        cleanUrl();
        window.alert(
          "Платёж ещё обрабатывается. Зайди в магазин через минуту — алмазы появятся после подтверждения ЮKassa.",
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [boot, token]);

  const persistOwnedChainRef = useRef(Promise.resolve());
  const persistOwned = async (next: OwnedState) => {
    const ready = restoreHomeGrantedCopies(next);
    saveOwned(ready);
    setOwned(ready);
    ownedRef.current = ready;
    const t = token ?? getToken();
    if (!t) return;
    // Очередь: параллельные PUT не должны откатывать более новый сейв ответом старше.
    const snap = ready;
    const run = async () => {
      try {
        const { user: me } = await apiUpdateMe(t, {
          owned: snap,
          heroId: snap.heroId,
        });
        updateCachedUser(me);
        setUser(me);
        if (me.owned) {
          // База — актуальный локальный сейв (не устаревший snap).
          // Школу/тропы с ответа не трогаем — иначе PUT откатит свежий прогресс.
          const base = ownedRef.current;
          const synced: OwnedState = {
            ...base,
            gold: me.owned.gold ?? base.gold,
            diamonds: me.owned.diamonds ?? base.diamonds,
            collection: me.owned.collection ?? base.collection,
            purchased: me.owned.purchased ?? base.purchased,
            unlocked: me.owned.unlocked ?? base.unlocked,
            unlockedHeroes: me.owned.unlockedHeroes ?? base.unlockedHeroes,
            level: me.owned.level ?? base.level,
            xp: me.owned.xp ?? base.xp,
            cardShards:
              me.owned.cardShards && typeof me.owned.cardShards === "object"
                ? me.owned.cardShards
                : base.cardShards,
            cardUpgrades: mergeUpgradeMaps(
              base.cardUpgrades,
              me.owned.cardUpgrades,
            ),
          };
          const syncedReady = restoreHomeGrantedCopies(synced);
          saveOwned(syncedReady);
          setOwned(syncedReady);
          ownedRef.current = syncedReady;
          if (me.login) backupOwnedForLogin(me.login, syncedReady);
          return;
        }
      } catch {
        /* offline */
      }
    };
    const queued = persistOwnedChainRef.current.then(run, run);
    persistOwnedChainRef.current = queued.then(
      () => undefined,
      () => undefined,
    );
    await queued;
  };

  const updateOwned = (o: OwnedState) => {
    void persistOwned(o);
  };

  /** Ответ shop/buy|unlock|buy-hero уже на сервере — только локально, без PUT. */
  const applyServerOwned = (o: OwnedState) => {
    const ready = restoreHomeGrantedCopies(o);
    saveOwned(ready);
    setOwned(ready);
    ownedRef.current = ready;
    const login = user?.login ?? getCachedUser()?.login;
    if (login) backupOwnedForLogin(login, ready);
  };

  const onAuthed = (t: string, u: ApiUser) => {
    setSession(t, u);
    setToken(t);
    unlockSfx();
    // Сброс «пролог видели» ДО выбора экрана — иначе две заставки пропадают.
    if (u.pendingBackToTrails) {
      if (u.login) clearPrologueSeen(u.login);
      if (u.displayName) clearPrologueSeen(u.displayName);
      if (u.login) clearTrailsWelcomeSeen(u.login);
      if (u.displayName) clearTrailsWelcomeSeen(u.displayName);
      try {
        for (const k of Object.keys(localStorage)) {
          if (/^orakul-prologue-seen:/i.test(k)) localStorage.removeItem(k);
          if (/^orakul-trails-welcome-seen:/i.test(k)) localStorage.removeItem(k);
        }
      } catch {
        /* ignore */
      }
    }
    void (async () => {
      const flagged = await applyServerAdminFlags(t, u, setCampaign, setArena);
      setUser(flagged);
      const next = mergeOwnedFromServer(flagged);
      setOwned(next);
      try {
        // Пустышку не «дозаполняем» логином как ником — идём в выбор оракула.
        if (!next.homeFaction || accountNeedsOnboarding(flagged)) {
          if (flagged.login) backupOwnedForLogin(flagged.login, next);
          return;
        }
        // Готовый аккаунт: синк сейва. heroId — только если школа уже выбрана.
        const { user: synced } = await apiUpdateMe(t, {
          owned: next,
          heroId: next.heroId,
        });
        updateCachedUser(synced);
        setUser(synced);
        if (synced.login) backupOwnedForLogin(synced.login, next);
      } catch {
        /* offline */
      }
    })();
    // Со школой — хаб. Искатель: пролог один раз, потом сразу тропы.
    // Админ «в тропы» сбрасывает флаг — снова ролик.
    if (u.pendingBackToTrails) {
      setScreen("prologue");
    } else if (u.owned?.homeFaction) {
      setScreen("menu");
    } else if (
      u.displayName &&
      !playerHasSeenPrologue(u.login || u.displayName, u.owned as OwnedState)
    ) {
      setScreen("prologue");
    } else {
      setScreen("school_trails");
    }
  };

  const logout = () => {
    const login = user?.login || getLastLogin();
    if (login) backupOwnedForLogin(login, ownedRef.current);
    setOwned(clearActiveOwned());
    clearSession();
    setToken(null);
    setUser(null);
    setScreen("menu");
  };

  const finishNameOnly = async (displayName: string) => {
    const t = token ?? getToken();
    if (!t) throw new Error("Нет сессии");
    const { user: me } = await apiUpdateMe(t, { displayName });
    updateCachedUser(me);
    setUser(me);
    const key = me.login || displayName;
    // Ролик только один раз после регистрации.
    if (playerHasSeenPrologue(key, ownedRef.current)) {
      setScreen("school_trails");
    } else {
      setScreen("prologue");
    }
  };

  const finishPrologue = (login: string, after: "trails" | "menu") => {
    // Пишем под всеми ключами личности — иначе гейт снова ловит пролог
    // (login vs ник / рассинхрон кэша) и кнопка «К пути оракула» «не работает».
    markPrologueSeen(login);
    if (user?.login) markPrologueSeen(user.login);
    if (user?.displayName) markPrologueSeen(user.displayName);
    const next = withPrologueSeen(ownedRef.current);
    saveOwned(next);
    setOwned(next);
    ownedRef.current = next;
    if (user?.login) backupOwnedForLogin(user.login, next);
    const t = token ?? getToken();
    if (t) {
      void apiUpdateMe(t, { owned: next }).catch(() => undefined);
    }
    setScreen(after === "menu" ? "menu" : "school_trails");
  };

  const finishOnboarding = async (
    displayName: string,
    nextOwned: OwnedState,
  ) => {
    const t = token ?? getToken();
    if (!t) throw new Error("Нет сессии");
    if (ownedRef.current.homeFaction) {
      throw new Error("Школа уже выбрана — оракула сменить нельзя");
    }
    // nextOwned уже из beginWithHero: база или сразу эпик + homeFaction + старт-карты.
    saveOwned(nextOwned);
    setOwned(nextOwned);
    const { user: me } = await apiUpdateMe(t, {
      displayName,
      heroId: nextOwned.heroId,
      owned: nextOwned,
    });
    updateCachedUser(me);
    setUser(me);
    setScreen("menu");
  };

  const onBattleEnd = (won: boolean) => {
    // Песочница: ноль наград, сейв не трогаем
    if (screenRef.current === "battle_dev") {
      return {
        won,
        xpGained: 0,
        gainedLevels: 0,
        goldReward: 0,
        diamondReward: 0,
        giftLine: "🧪 Тест — прогресс не изменён",
      };
    }
    // Война фракций (бот): победителя пишет сервер — ждём ответ API.
    if (screenRef.current === "battle_war") {
      const wb = warBattleRef.current;
      const t = getToken();
      const pack = (serverWon: boolean, note?: string) => ({
        won: serverWon,
        xpGained: 0,
        gainedLevels: 0,
        goldReward: 0,
        diamondReward: 0,
        giftLine: note
          ? note
          : serverWon
            ? "Точка войны: защитник выбит"
            : "Точка удержана защитником",
      });
      if (!wb || !t) return pack(won);
      return apiWarBattleResult(
        t,
        wb.battleId,
        won ? "attacker" : "defender",
      )
        .then((res) => {
          const serverWon = String(res.winner || "") === "attacker";
          return pack(
            serverWon,
            serverWon !== won
              ? serverWon
                ? "По серверу: точка взята"
                : "По серверу: точка удержана"
              : undefined,
          );
        })
        .catch((e) => {
          console.warn("[war] battle-result", e);
          return pack(won, "Сервер не ответил — показан исход боя на экране");
        });
    }
    // Тропы вкуса: без XP/лута, только прогресс шага
    if (screenRef.current === "battle_school_trail") {
      const fight = trailFightRef.current;
      if (!won || !fight) {
        return {
          won: false,
          xpGained: 0,
          gainedLevels: 0,
          goldReward: 0,
          diamondReward: 0,
          giftLine: "Попробуй ещё раз — тропа ждёт",
        };
      }
      const applied = applySchoolTrailWin(ownedRef.current, fight.faction);
      saveOwned(applied.owned);
      setOwned(applied.owned);
      ownedRef.current = applied.owned;
      // Награда только на слайде после боя — без второй «поясниловки» на карте.
      trailBeatRef.current = null;
      setTrailBeat(null);
      // 5-й флаг — сразу заставка с артом, без промежуточной таблички
      const schoolDone =
        fight.step >= SCHOOL_TRAIL_STEPS - 1 ||
        applied.newlyCleared >= SCHOOL_TRAIL_STEPS;
      if (schoolDone) {
        pendingTrailFinaleRef.current = fight.faction;
        setPendingTrailFinale(fight.faction);
      }
      const t = token ?? getToken();
      if (t) {
        void apiUpdateMe(t, { owned: applied.owned }).then(({ user: me }) => {
          updateCachedUser(me);
          setUser(me);
        });
      }
      if (schoolDone) {
        return {
          won: true,
          xpGained: 0,
          gainedLevels: 0,
          goldReward: 0,
          diamondReward: 0,
          giftLine: null,
          skipResultToExit: true,
        };
      }
      return {
        won: true,
        xpGained: 0,
        gainedLevels: 0,
        goldReward: 0,
        diamondReward: 0,
        celebration: true,
        resultEyebrow: `Флаг ${applied.newlyCleared}/5`,
        resultTitle: trailVictoryTitle(
          applied.newlyCleared,
          applied.rewardCardId,
        ),
        resultLead: trailVictoryLead(
          fight.faction,
          applied.newlyCleared,
          applied.rewardCardId,
        ),
        giftLine: null,
        rewardCardId: applied.rewardCardId,
      };
    }
    const isCampaign = screenRef.current === "battle_campaign";
    const isArena = screenRef.current === "battle_arena";
    const isPvp = screenRef.current === "battle_pvp";
    if (isCampaign || isArena) clearOpenDailyFight();
    const fledPvp = isPvp && pvpFledRef.current;
    if (fledPvp) pvpFledRef.current = false;
    const runForfeit = runForfeitRef.current;
    if (runForfeit) runForfeitRef.current = false;

    // Побег из PvP: ни XP, ни золота (анти-накрут вдвоём).
    if (fledPvp) {
      const warLive = warLiveRef.current;
      if (warLive) {
        const t = getToken();
        const winner =
          warLive.role === "attacker" ? "defender" : "attacker";
        if (t) {
          void apiWarBattleResult(t, warLive.battleId, winner).catch((e) => {
            console.warn("[war] live flee result", e);
          });
        }
        warLiveRef.current = null;
        return {
          won: false,
          xpGained: 0,
          gainedLevels: 0,
          goldReward: 0,
          diamondReward: 0,
          giftLine: "Побег с точки войны — без наград",
        };
      }
      return {
        won: false,
        xpGained: 0,
        gainedLevels: 0,
        goldReward: 0,
        diamondReward: 0,
        giftLine: "Побег из дуэли — без наград",
      };
    }

    // Выход из тропы/арены: поражение в прогрессе, без XP/лута за бой.
    if (runForfeit && (isCampaign || isArena)) {
      if (isCampaign) {
        const loss = applyCampaignLoss(campaignRef.current);
        setCampaign(loss.campaign);
        return {
          won: false,
          xpGained: 0,
          gainedLevels: 0,
          goldReward: 0,
          diamondReward: 0,
          giftLine: loss.usedRetry
            ? `Выход из боя — попытка потрачена (осталось ${loss.campaign.retriesLeft})`
            : "Выход из боя — поражение, тропа закрыта на сегодня",
        };
      }
      if (isArena) setArena(applyArenaLoss(arenaRef.current));
      return {
        won: false,
        xpGained: 0,
        gainedLevels: 0,
        goldReward: 0,
        diamondReward: 0,
        giftLine: "Выход из боя — поражение, арена закрыта на сегодня",
      };
    }

    // Тропа: только XP (+ вехи). Арена: своя таблица. PvP: повышенные XP/золото (без алмазов).
    const beforeWallet = {
      gold: Math.floor(Number(ownedRef.current.gold) || 0),
      diamonds: Math.floor(Number(ownedRef.current.diamonds) || 0),
      shards: { ...(ownedRef.current.cardShards ?? {}) },
    };
    let res = applyBattleResult(ownedRef.current, won, {
      xpOnly: isCampaign,
      pvp: isPvp,
      mode: isPvp
        ? "pvp"
        : isArena
          ? "arena"
          : isCampaign
            ? "campaign"
            : "bot",
    });
    let goldReward = res.goldReward;
    let diamondReward = res.diamondReward;
    let giftLine = res.giftLine;
    let resultEyebrow: string | null = null;
    let resultTitle: string | null = null;
    let resultLead: string | null = null;
    let celebration = false;
    let bonusGold = 0;
    let bonusDiamonds = 0;

    if (isCampaign) {
      if (won) {
        const camp = applyCampaignWin(
          campaignRef.current,
          res.owned,
          campaignNodeRef.current,
        );
        setCampaign(camp.campaign);
        res = { ...res, owned: camp.owned };
        bonusGold += camp.milestoneGold;
        bonusDiamonds += camp.milestoneDiamonds;
        goldReward += camp.milestoneGold;
        diamondReward += camp.milestoneDiamonds;
        trackCampaignClearedForDailies(camp.campaign.cleared);
        trackLifetimeTrailCleared(camp.campaign.cleared);
        if (camp.shardPackLine) {
          giftLine = camp.shardPackLine;
        } else if (camp.milestoneTitle) {
          giftLine = `Веха: ${camp.milestoneTitle}`;
        }
        if (camp.campaign.cleared >= 15) {
          celebration = true;
          resultEyebrow = "Поздравляем!";
          resultTitle = "Тропа пройдена!";
          const bits: string[] = [];
          if (goldReward > 0) bits.push(`+${goldReward} зол.`);
          if (diamondReward > 0) bits.push(`+${diamondReward} алм.`);
          if (camp.shardPackTotal > 0) {
            bits.push(`+${camp.shardPackTotal} оск.`);
          }
          if (res.xpGained > 0) bits.push(`+${res.xpGained} XP`);
          resultLead = bits.length
            ? `Ваша награда: ${bits.join(" · ")}`
            : "Ваша награда уже у вас";
        }
      } else {
        const loss = applyCampaignLoss(campaignRef.current);
        setCampaign(loss.campaign);
        if (loss.usedRetry) {
          giftLine = `Поражение — попытка потрачена (осталось ${loss.campaign.retriesLeft})`;
        } else {
          giftLine = "Поражение — тропа закрыта на сегодня";
        }
      }
    }

    if (isArena) {
      if (won) {
        const ar = applyArenaWin(
          arenaRef.current,
          res.owned,
          arenaRoundRef.current,
        );
        setArena(ar.arena);
        res = { ...res, owned: ar.owned };
        bonusGold += ar.gold;
        bonusDiamonds += ar.diamonds;
        goldReward += ar.gold;
        diamondReward += ar.diamonds;
        if (ar.arena.cleared >= ARENA_ROUNDS) {
          celebration = true;
          resultEyebrow = "Поздравляем!";
          resultTitle = "Арена пройдена!";
          const bits: string[] = [];
          if (goldReward > 0) bits.push(`+${goldReward} зол.`);
          if (diamondReward > 0) bits.push(`+${diamondReward} алм.`);
          if (ar.shardPackTotal > 0) bits.push(`+${ar.shardPackTotal} оск.`);
          if (res.xpGained > 0) bits.push(`+${res.xpGained} XP`);
          resultLead = bits.length
            ? `Ваша награда: ${bits.join(" · ")}`
            : "Ваша награда уже у вас";
          giftLine = ar.shardPackLine ?? "Все 5 боёв арены пройдены";
        }
      } else {
        setArena(applyArenaLoss(arenaRef.current));
      }
    }

    if (isPvp) {
      const warLive = warLiveRef.current;
      if (warLive) {
        const t = getToken();
        const winner =
          (won && warLive.role === "attacker") ||
          (!won && warLive.role === "defender")
            ? "attacker"
            : "defender";
        if (t) {
          void apiWarBattleResult(t, warLive.battleId, winner).catch((e) => {
            console.warn("[war] live battle-result", e);
          });
        }
        warLiveRef.current = null;
        return {
          won,
          xpGained: 0,
          gainedLevels: 0,
          goldReward: 0,
          diamondReward: 0,
          giftLine: won
            ? "Живой бой войны: победа"
            : "Живой бой войны: поражение",
        };
      }
      const bonus = giftLine ? ` · ${giftLine}` : "";
      giftLine = won
        ? `Сетевая дуэль: победа · награды выше бота${bonus}`
        : `Сетевая дуэль: поражение · утешительные награды${bonus}`;
    }

    // Экран сразу, кошелёк закрепляет сервер (PUT валюту больше не минтит).
    saveOwned(res.owned);
    setOwned(res.owned);
    ownedRef.current = res.owned;

    const t = token ?? getToken();
    if (t) {
      const afterShards = res.owned.cardShards ?? {};
      const shardGains: Array<{ cardId: string; amount: number }> = [];
      for (const [cardId, raw] of Object.entries(afterShards)) {
        const now = Math.floor(Number(raw) || 0);
        const was = Math.floor(Number(beforeWallet.shards[cardId]) || 0);
        if (now > was) shardGains.push({ cardId, amount: now - was });
      }
      const clientRewardId = `br-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      void apiRewardsBattle(t, {
        clientRewardId,
        won,
        mode: isPvp
          ? "pvp"
          : isArena
            ? "arena"
            : isCampaign
              ? "campaign"
              : "bot",
        xpOnly: isCampaign,
        bonusGold,
        bonusDiamonds,
        shardGains,
      })
        .then(({ user: me }) => {
          if (!me.owned) return;
          updateCachedUser(me);
          setUser(me);
          applyServerOwned(me.owned);
        })
        .catch((e) => {
          console.warn("[rewards/battle]", e);
        });
    }

    return {
      won,
      xpGained: res.xpGained,
      gainedLevels: res.gainedLevels,
      goldReward,
      diamondReward,
      giftLine,
      shardLine: res.shardLine,
      shardGains: res.shardGains,
      resultEyebrow,
      resultTitle,
      resultLead,
      celebration,
    };
  };

  const beginWarLivePvp = (
    battleId: string,
    pvpCode: string,
    role: "attacker" | "defender",
  ) => {
    warLiveRef.current = { battleId, role };
    warExitToMapRef.current = true;
    setWarBattle(null);
    setPvpInviteCode(pvpCode);
    unlockSfx();
    void startBattleMusic();
    setScreen("multi");
  };

  const exitAfterPvp = () => {
    if (warExitToMapRef.current) {
      warExitToMapRef.current = false;
      setPvpInviteCode("");
      setScreen("faction_war");
      return;
    }
    setScreen("multi");
  };

  const leavePvp = () => {
    const fighting = Boolean(
      pvpStateRef.current &&
        !pvpStateRef.current.winner &&
        !pvpSettledRef.current,
    );
    if (fighting) {
      if (
        !window.confirm(
          "Покидаете PvP-бой?\n\n" +
            "• Вам будет засчитано поражение\n" +
            "• Ни опыта, ни золота (наград нет)\n" +
            "• Соперник получит победу\n\n" +
            "Сбегать некрасиво. На 3-й раз за день — бан 5 мин, на 4-й — 10 мин, дальше — 30 мин. Счётчик обнуляется завтра.\n\n" +
            "Всё равно выйти?",
        )
      ) {
        return;
      }
      pvpFledRef.current = true;
      pvpSettledRef.current = true;
      clearPvpRoom();
      pvpRoomCodeRef.current = null;
      pvpSendLockRef.current = null;
      const flee = recordPvpFlee();
      const t = token ?? getToken();
      if (t) {
        void apiUpdateMe(t, { pvpFlee: exportPvpFleeForSync() }).catch(
          () => undefined,
        );
      }
      try {
        pvpSocketRef.current?.leave();
      } catch {
        /* ignore */
      }
      setPvpState((s) => {
        if (!s || s.winner) return s;
        return {
          ...s,
          winner: "enemy",
          you: { ...s.you, hp: 0 },
          log: ["Ты сбежал — поражение без наград", ...s.log].slice(0, 12),
        };
      });
      setPvpClock((c) => ({
        ...c,
        turnEndsAt: null,
        endMessage: flee.message,
      }));
      window.setTimeout(() => window.alert(flee.message), 50);
      return;
    }
    try {
      pvpSocketRef.current?.leave();
    } catch {
      /* ignore */
    }
    pvpSocketRef.current = null;
    clearPvpRoom();
    pvpRoomCodeRef.current = null;
    pvpSendLockRef.current = null;
    setPvpState(null);
    setPvpLink({
      selfOnline: true,
      foeOnline: true,
      foeOfflineSince: null,
      reconnectDeadline: null,
    });
    setPvpClock({
      turnEndsAt: null,
      yourTimeouts: 0,
      foeTimeouts: 0,
      maxTimeouts: PVP_MAX_TIMEOUTS,
      turnLimitSec: PVP_TURN_SEC,
      endMessage: null,
      openingDice: null,
      openingLocked: false,
      needRoll: false,
      youRolled: false,
      foeRolled: false,
    });
    exitAfterPvp();
  };

  if (boot) {
    return (
      <div className="auth-screen">
        <p className="hint">Загрузка…</p>
      </div>
    );
  }

  if (!token || !user) {
    return <AuthScreen onAuthed={onAuthed} />;
  }

  // Сессия есть, но почта не подтверждена — снова экран кода (не пускаем в игру).
  if (user.needsEmailVerify) {
    const remember = getLastLogin();
    return (
      <AuthScreen
        onAuthed={onAuthed}
        forceVerifyLogin={
          remember.includes("@") ? remember : user.login
        }
        forceVerifyEmail={user.email}
      />
    );
  }

  // Только ник обязателен. Дальше — обучение «Путь оракула» (хаб до школы закрыт).
  if (accountNeedsOnboarding(user)) {
    return (
      <NameOnboarding
        initialName={user.displayName ?? ""}
        onComplete={finishNameOnly}
      />
    );
  }

  const liveOwned = stripAccidentalHomeFaction(owned);
  const hero = getHero(activeHeroId(liveOwned));
  const displayName = user.displayName ?? user.login ?? "Игрок";
  const level = playerLevel(liveOwned);
  const foeLevel = botLevelNear(level);
  const seeker = !liveOwned.homeFaction;
  const loginKey = user.login || displayName;

  // Пролог: первый раз после ника, или пересмотр из хаба.
  if (screen === "prologue") {
    return (
      <PrologueScreen
        displayName={displayName}
        rewatch={!seeker || playerHasSeenPrologue(loginKey, liveOwned)}
        onDone={() =>
          finishPrologue(loginKey, seeker ? "trails" : "menu")
        }
      />
    );
  }

  // Искатель ещё не видел пролог — сначала он (не хаб).
  // Не перехватывать school_trails / school_pick: иначе после «К пути оракула»
  // (setScreen → тропы) гейт снова показывает пролог, если mark не закрепился.
  if (
    seeker &&
    !playerHasSeenPrologue(loginKey, liveOwned) &&
    screen !== "battle_school_trail" &&
    screen !== "trail_intro" &&
    screen !== "trail_finale" &&
    screen !== "school_trails" &&
    screen !== "school_pick"
  ) {
    return (
      <PrologueScreen
        displayName={displayName}
        onDone={() => finishPrologue(loginKey, "trails")}
      />
    );
  }

  // Искатель: не пускаем шариться по меню. Тропы / выбор школы / бой тропы.
  if (seeker) {
    if (screen === "trail_intro" && pendingTrailFight) {
      return (
        <TrailIntroScreen
          faction={pendingTrailFight.faction}
          onDone={() => {
            markTrailIntroSeen(pendingTrailFight.faction);
            const fight = pendingTrailFight;
            setPendingTrailFight(null);
            setTrailFightConfirm({
              faction: fight.faction,
              step: fight.step,
            });
            setScreen("school_trails");
          }}
        />
      );
    }

    if (screen === "trail_finale" && pendingTrailFinale) {
      return (
        <TrailFinaleScreen
          faction={pendingTrailFinale}
          onDone={() => {
            markTrailFinaleSeen(pendingTrailFinale);
            clearTrailFinale();
            setScreen("school_trails");
          }}
        />
      );
    }

    if (screen === "battle_school_trail" && trailFight) {
      const foeHero = schoolTrailEnemyHeroId(trailFight.faction);
      const trailDraft = schoolTrailDraft(owned, trailFight.faction);
      return (
        <Battle
          key={trailFight.id}
          yourDeck={schoolTrailBattleDeck(owned, trailFight.faction)}
          enemyDeck={[]}
          yourHeroId={activeHeroId(owned)}
          enemyHeroId={foeHero}
          yourName={displayName}
          yourLevel={level}
          enemyLevel={8}
          cardUpgrades={owned.cardUpgrades}
          enemyCardUpgrades={schoolTrailEnemyUpgrades(
            trailFight.faction,
            trailFight.step,
          )}
          oracleSkills={[]}
          enemyOracleSkills={[]}
          prepareBattle={(s) =>
            prepareSchoolTrailBattle(
              s,
              trailFight.faction,
              trailFight.step,
              trailDraft,
            )
          }
          enableBattleTutorial
          allowRematch={false}
          exitPolicy="free"
          resultExitLabel={(won) =>
            won ? "Забрать награду" : "На карту"
          }
          onExit={leaveSchoolTrailBattle}
          onBattleEnd={onBattleEnd}
        />
      );
    }

    if (screen === "school_pick") {
      if (owned.homeFaction) return null;
      return (
        <OnboardingScreen
          owned={owned}
          initialName={displayName}
          afterTrails
          onBack={() => setScreen("school_trails")}
          onComplete={finishOnboarding}
        />
      );
    }

    const persistOwnedPatch = (next: OwnedState) => {
      saveOwned(next);
      setOwned(next);
      ownedRef.current = next;
      const t = token ?? getToken();
      if (t) {
        void apiUpdateMe(t, { owned: next }).then(({ user: me }) => {
          updateCachedUser(me);
          setUser(me);
        });
      }
    };

    const resetTrailsForDev = () => {
      const next = resetSchoolTrailProgress(ownedRef.current);
      trailBeatRef.current = null;
      setTrailBeat(null);
      setTrailFight(null);
      setPendingTrailFight(null);
      setTrailFightConfirm(null);
      clearTrailFinale();
      clearTrailIntroSeen();
      clearTrailFinaleSeen();
      if (user?.login) clearTrailsWelcomeSeen(user.login);
      if (user?.displayName) clearTrailsWelcomeSeen(user.displayName);
      setTrailsWelcomeClosed(false);
      persistOwnedPatch(next);
    };

    const claimGrandReward = () => {
      persistOwnedPatch(claimSchoolTrailGrandReward(ownedRef.current));
    };

    return (
      <SchoolTrailsScreen
        owned={owned}
        displayName={displayName}
        asTutorial
        trailBeat={trailBeat}
        openFightConfirm={
          trailFightConfirm
            ? {
                faction: trailFightConfirm.faction,
                stepIndex: trailFightConfirm.step,
              }
            : null
        }
        onOpenFightConfirmConsumed={() => setTrailFightConfirm(null)}
        onDismissTrailBeat={() => {
          trailBeatRef.current = null;
          setTrailBeat(null);
        }}
        onResetTrails={adminDebug.active ? resetTrailsForDev : undefined}
        onClaimGrandReward={claimGrandReward}
        onPlayTrail={(faction, stepIndex) => {
          if (trailBeatRef.current) return;
          const fight = {
            faction,
            step: stepIndex,
            id: `trail-${faction}-${stepIndex}-${Date.now()}`,
          };
          if (shouldShowTrailIntro(ownedRef.current, faction, stepIndex)) {
            setPendingTrailFight(fight);
            setScreen("trail_intro");
            return;
          }
          unlockSfx();
          void startBattleMusic();
          setTrailFight(fight);
          setScreen("battle_school_trail");
        }}
        onPickSchool={() => {
          if (ownedRef.current.homeFaction) return;
          setScreen("school_pick");
        }}
      />
    );
  }

  if (screen === "trail_intro" && pendingTrailFight) {
    return (
      <TrailIntroScreen
        faction={pendingTrailFight.faction}
        onDone={() => {
          markTrailIntroSeen(pendingTrailFight.faction);
          const fight = pendingTrailFight;
          setPendingTrailFight(null);
          setTrailFightConfirm({
            faction: fight.faction,
            step: fight.step,
          });
          setScreen("school_trails");
        }}
      />
    );
  }

  if (screen === "trail_finale" && pendingTrailFinale) {
    return (
      <TrailFinaleScreen
        faction={pendingTrailFinale}
        onDone={() => {
          markTrailFinaleSeen(pendingTrailFinale);
          clearTrailFinale();
          setScreen("school_trails");
        }}
      />
    );
  }

  if (screen === "battle_school_trail" && trailFight) {
    const foeHero = schoolTrailEnemyHeroId(trailFight.faction);
    const trailDraft = schoolTrailDraft(owned, trailFight.faction);
    return (
      <Battle
        key={trailFight.id}
        yourDeck={schoolTrailBattleDeck(owned, trailFight.faction)}
        enemyDeck={[]}
        yourHeroId={activeHeroId(owned)}
        enemyHeroId={foeHero}
        yourName={displayName}
        yourLevel={level}
        enemyLevel={8}
        cardUpgrades={owned.cardUpgrades}
        enemyCardUpgrades={schoolTrailEnemyUpgrades(
          trailFight.faction,
          trailFight.step,
        )}
        oracleSkills={owned.oracleSkillLoadout}
        enemyOracleSkills={[]}
        prepareBattle={(s) =>
          prepareSchoolTrailBattle(
            s,
            trailFight.faction,
            trailFight.step,
            trailDraft,
          )
        }
        enableBattleTutorial
        allowRematch={false}
        exitPolicy="free"
        resultExitLabel={(won) =>
          won ? "Забрать награду" : "На карту"
        }
        onExit={leaveSchoolTrailBattle}
        onBattleEnd={onBattleEnd}
      />
    );
  }

  if (screen === "school_pick") {
    if (owned.homeFaction) return null;
    return (
      <OnboardingScreen
        owned={owned}
        initialName={displayName}
        afterTrails
        onBack={() => setScreen("school_trails")}
        onComplete={finishOnboarding}
      />
    );
  }

  if (screen === "school_trails") {
    if (
      seeker &&
      !trailsWelcomeClosed &&
      !hasSeenTrailsWelcome(loginKey)
    ) {
      return (
        <TrailsWelcomeScreen
          onDone={() => {
            markTrailsWelcomeSeen(loginKey);
            if (user.login) markTrailsWelcomeSeen(user.login);
            if (user.displayName) markTrailsWelcomeSeen(user.displayName);
            setTrailsWelcomeClosed(true);
          }}
        />
      );
    }
    return (
      <SchoolTrailsScreen
        owned={owned}
        displayName={displayName}
        onBack={() => setScreen("menu")}
        trailBeat={trailBeat}
        onDismissTrailBeat={() => {
          trailBeatRef.current = null;
          setTrailBeat(null);
        }}
        openFightConfirm={
          trailFightConfirm
            ? {
                faction: trailFightConfirm.faction,
                stepIndex: trailFightConfirm.step,
              }
            : null
        }
        onOpenFightConfirmConsumed={() => setTrailFightConfirm(null)}
        onResetTrails={
          adminDebug.active
            ? () => {
                const next = resetSchoolTrailProgress(ownedRef.current);
                trailBeatRef.current = null;
                setTrailBeat(null);
                setTrailFight(null);
                setPendingTrailFight(null);
                setTrailFightConfirm(null);
                clearTrailFinale();
                clearTrailIntroSeen();
                clearTrailFinaleSeen();
                if (user?.login) clearTrailsWelcomeSeen(user.login);
                if (user?.displayName) clearTrailsWelcomeSeen(user.displayName);
                setTrailsWelcomeClosed(false);
                saveOwned(next);
                setOwned(next);
                ownedRef.current = next;
                const t = token ?? getToken();
                if (t) {
                  void apiUpdateMe(t, { owned: next }).then(({ user: me }) => {
                    updateCachedUser(me);
                    setUser(me);
                  });
                }
              }
            : undefined
        }
        onClaimGrandReward={() => {
          const next = claimSchoolTrailGrandReward(ownedRef.current);
          saveOwned(next);
          setOwned(next);
          ownedRef.current = next;
          const t = token ?? getToken();
          if (t) {
            void apiUpdateMe(t, { owned: next }).then(({ user: me }) => {
              updateCachedUser(me);
              setUser(me);
            });
          }
        }}
        onPlayTrail={(faction, stepIndex) => {
          if (trailBeatRef.current) return;
          const fight = {
            faction,
            step: stepIndex,
            id: `trail-${faction}-${stepIndex}-${Date.now()}`,
          };
          if (shouldShowTrailIntro(ownedRef.current, faction, stepIndex)) {
            setPendingTrailFight(fight);
            setScreen("trail_intro");
            return;
          }
          unlockSfx();
          void startBattleMusic();
          setTrailFight(fight);
          setScreen("battle_school_trail");
        }}
        onPickSchool={() => {
          if (ownedRef.current.homeFaction) return;
          setScreen("school_pick");
        }}
      />
    );
  }

  if (screen === "battle_dev" && devSetup) {
    const resolved = resolveDevBattle(devSetup);
    return (
      <Battle
        yourDeck={resolved.yourDeck}
        enemyDeck={resolved.enemyDeck}
        yourHeroId={resolved.yourHeroId}
        enemyHeroId={resolved.enemyHeroId}
        yourName={`${displayName} (тест)`}
        yourLevel={resolved.yourLevel}
        enemyLevel={resolved.enemyLevel}
        cardUpgrades={resolved.yourCardUpgrades}
        enemyCardUpgrades={resolved.enemyCardUpgrades}
        oracleSkills={owned.oracleSkillLoadout}
        onExit={() => setScreen("dev")}
        onBattleEnd={onBattleEnd}
      />
    );
  }

  if (
    screen === "battle" ||
    screen === "battle_bot" ||
    screen === "battle_campaign" ||
    screen === "battle_arena"
  ) {
    const vsBot = screen === "battle_bot";
    const vsCamp = screen === "battle_campaign";
    const vsArena = screen === "battle_arena";
    const foeLv = vsCamp
      ? campaignFoeLevel(level, campaignNode, campaign.difficulty)
      : vsArena
        ? arenaFoeLevel(level, arena.cleared)
        : vsBot
          ? foeLevel
          : level;
    const yourHero = activeHeroId(owned);
    // Генератор: другой герой / персона / колода на каждый nonce
    // Лёгкая тропа 1–3: midrange. Сложная — злее. Арена — чуть агрессивнее.
    const botPersona =
      vsCamp && campaign.difficulty === "hard"
        ? ("aggro" as const)
        : vsCamp &&
            campaign.difficulty === "easy" &&
            campaignNode <= 3
          ? ("midrange" as const)
          : vsArena
            ? ("aggro" as const)
            : undefined;
    const bot = rollBotOpponent(
      yourHero,
      foeLv,
      botSeed,
      botPersona ? { persona: botPersona } : undefined,
    );
    const foeHero = bot.heroId;
    // Раунд из прогресса хаба (не из стейта кнопки — иначе гонка setState).
    const fightRound = vsArena ? arena.cleared + 1 : arenaRound;
    const arenaMods = vsArena
      ? arenaModsForRound(arena, fightRound)
      : null;
    return (
      <Battle
        key={
          vsArena
            ? `arena-${arena.day}-${fightRound}-${botSeed}`
            : `bot-${screen}-${botSeed}`
        }
        yourDeck={battleDeck(owned)}
        enemyDeck={bot.deck}
        yourHeroId={yourHero}
        enemyHeroId={foeHero}
        yourName={displayName}
        yourLevel={level}
        enemyLevel={foeLv}
        cardUpgrades={owned.cardUpgrades}
        enemyCardUpgrades={bot.cardUpgrades}
        oracleSkills={owned.oracleSkillLoadout}
        enemyOracleSkills={bot.skills}
        aiPersona={bot.persona}
        aiSeed={bot.seed}
        prepareBattle={
          arenaMods
            ? (s) => applyArenaRules(s, arenaMods)
            : undefined
        }
        allowRematch={!vsArena && !vsCamp}
        rematchLabel={vsBot ? "Новая битва" : "Ещё раз"}
        onRematch={
          vsBot
            ? () => {
                unlockSfx();
                void startBattleMusic();
                setBotSeed(freshBotSeed());
              }
            : undefined
        }
        exitPolicy={vsCamp || vsArena ? "defeat" : "free"}
        resultExitLabel={(won) => {
          if (vsArena) {
            if (won && arena.cleared < ARENA_ROUNDS) {
              return `К правилам боя ${arena.cleared + 1}`;
            }
            return "В меню арены";
          }
          if (vsCamp) return "К карте тропы";
          if (vsBot) return "Выйти";
          return "В меню";
        }}
        onForfeitExit={
          vsCamp || vsArena
            ? () => {
                runForfeitRef.current = true;
              }
            : undefined
        }
        onExit={() =>
          setScreen(
            vsCamp
              ? "campaign"
              : vsArena
                ? "arena"
                : vsBot
                  ? "multi"
                  : "menu",
          )
        }
        onBattleEnd={onBattleEnd}
      />
    );
  }

  if (screen === "dev") {
    if (!devToolsOn) {
      return (
        <div className="multi-screen">
          <header className="page-bar">
            <button
              type="button"
              className="ghost"
              onClick={() => setScreen("menu")}
            >
              ← Меню
            </button>
            <h1>Тест</h1>
            <span />
          </header>
          <p className="hint" style={{ margin: "1rem" }}>
            Песочница доступна только после «Отладка клиента» в админке
            (#ora-admin) — на 5 минут.
          </p>
        </div>
      );
    }
    return (
      <DevSandbox
        onBack={() => setScreen("menu")}
        onStart={(setup) => {
          setDevSetup(setup);
          unlockSfx();
          void startBattleMusic();
          setScreen("battle_dev");
        }}
      />
    );
  }

  if (screen === "campaign") {
    return (
      <CampaignMap
        owned={owned}
        campaign={campaign}
        onBack={backToDailyHub}
        onOpen={() => setCampaign(refreshCampaignDay(campaignRef.current))}
        onSelectDifficulty={(d) =>
          setCampaign(selectCampaignDifficulty(campaignRef.current, d))
        }
        onRepickDifficulty={() =>
          setCampaign(clearCampaignDifficulty(campaignRef.current))
        }
        onAcceptFight={(node) => {
          setCampaignNode(node);
          setBotSeed(freshBotSeed());
          unlockSfx();
          void startBattleMusic();
          markOpenDailyFight("campaign");
          setScreen("battle_campaign");
        }}
      />
    );
  }

  if (screen === "arena") {
    return (
      <ArenaHub
        owned={owned}
        arena={arena}
        onBack={backToDailyHub}
        onOpen={() => setArena(refreshArenaDay(arenaRef.current))}
        onAcceptFight={(round) => {
          arenaRoundRef.current = round;
          setArenaRound(round);
          setBotSeed(freshBotSeed());
          unlockSfx();
          void startBattleMusic();
          markOpenDailyFight("arena");
          setScreen("battle_arena");
        }}
        onResetRun={
          devToolsOn
            ? () => setArena(resetArenaRun(arenaRef.current))
            : undefined
        }
      />
    );
  }

  if (screen === "battle_war" && warBattle) {
    const snap = warBattle.snapshot;
    const yourHero = activeHeroId(owned);
    const level = playerLevel(owned);
    const npc = Boolean(snap.npc) || snap.deck.length < 4;
    const bot = npc
      ? rollBotOpponent(yourHero, snap.level || level, botSeed)
      : null;
    const enemyDeck = npc ? bot!.deck : snap.deck;
    const enemyHeroId = npc ? bot!.heroId : snap.heroId;
    const enemySkills = npc ? bot!.skills : snap.oracleSkills;
    const enemyUpgrades = npc ? bot!.cardUpgrades : snap.cardUpgrades;
    const zoneSchool = getMapNode(warBattle.nodeId)?.homeFaction ?? null;
    return (
      <Battle
        key={`war-${warBattle.battleId}`}
        yourDeck={battleDeck(owned)}
        enemyDeck={enemyDeck}
        yourHeroId={yourHero}
        enemyHeroId={enemyHeroId}
        yourName={displayName}
        yourLevel={level}
        enemyLevel={snap.level || level}
        cardUpgrades={owned.cardUpgrades}
        oracleSkills={owned.oracleSkillLoadout}
        enemyOracleSkills={enemySkills}
        enemyCardUpgrades={enemyUpgrades}
        aiPersona={bot?.persona ?? "midrange"}
        aiSeed={bot?.seed ?? botSeed}
        allowRematch={false}
        exitPolicy="defeat"
        resultExitLabel={() => "К карте войны"}
        prepareBattle={(s) => {
          if (!zoneSchool) return s;
          return {
            ...s,
            rules: { ...s.rules, zoneSchool },
            log: [
              `Земля «${FACTION_LABEL[zoneSchool]}»: чужакам мана этой школы не капает.`,
              ...(s.log ?? []),
            ].slice(0, 16),
          };
        }}
        onExit={() => {
          setWarBattle(null);
          setScreen("faction_war");
        }}
        onBattleEnd={onBattleEnd}
      />
    );
  }

  if (screen === "war_challenge" && warBattle) {
    return (
      <WarChallengeWait
        battle={warBattle}
        authToken={token ?? getToken()}
        onBot={(payload) => {
          setWarBattle(payload);
          setBotSeed(freshBotSeed());
          unlockSfx();
          void startBattleMusic();
          setScreen("battle_war");
        }}
        onLive={(battleId, pvpCode) => {
          beginWarLivePvp(battleId, pvpCode, "attacker");
        }}
        onCancel={() => {
          setWarBattle(null);
          setScreen("faction_war");
        }}
      />
    );
  }

  if (screen === "faction_war") {
    return (
      <FactionWarMap
        owned={owned}
        displayName={displayName}
        authToken={token ?? getToken()}
        onBack={() => setScreen("menu")}
        onBuyActionDiamonds={(diamonds) => {
          updateOwned({ ...owned, diamonds });
        }}
        onStartBattle={(payload) => {
          setWarBattle(payload);
          if (payload.mode === "challenge") {
            setScreen("war_challenge");
            return;
          }
          setBotSeed(freshBotSeed());
          unlockSfx();
          void startBattleMusic();
          setScreen("battle_war");
        }}
        onAcceptLive={({ battleId, pvpCode }) => {
          beginWarLivePvp(battleId, pvpCode, "defender");
        }}
      />
    );
  }

  if (screen === "collection") {
    const hubTip =
      hubTutStep != null ? HUB_TUTORIAL_TIPS[hubTutStep] : undefined;
    return (
      <>
        <Collection
          owned={owned}
          onChange={updateOwned}
          onApplyServerOwned={applyServerOwned}
          onBack={() => setScreen("menu")}
          forcedTab={hubTip?.collectionTab}
          authToken={token}
        />
        {hubTutStep != null && (
          <HubTutorial
            step={hubTutStep}
            onStep={setHubTutStep}
            onNavigate={(s: HubTutorialScreen) => setScreen(s)}
          />
        )}
      </>
    );
  }

  if (screen === "hero") {
    return (
      <HeroSelect
        owned={owned}
        onChange={updateOwned}
        onApplyServerOwned={applyServerOwned}
        onBack={() => setScreen("cabinet")}
        authToken={token}
        onBattle={() => {
          unlockSfx();
          void startBattleMusic();
          setScreen("battle");
        }}
      />
    );
  }

  if (screen === "cabinet") {
    const hubTip =
      hubTutStep != null ? HUB_TUTORIAL_TIPS[hubTutStep] : undefined;
    return (
      <>
        <Cabinet
          owned={owned}
          displayName={displayName}
          onChange={updateOwned}
          onBack={() => setScreen("menu")}
          onChooseHero={() => setScreen("hero")}
          forcedTab={hubTip?.cabinetTab}
        />
        {hubTutStep != null && (
          <HubTutorial
            step={hubTutStep}
            onStep={setHubTutStep}
            onNavigate={(s: HubTutorialScreen) => setScreen(s)}
          />
        )}
      </>
    );
  }

  if (screen === "dailies") {
    return (
      <>
        <div className="multi-screen multi-screen-dailies">
          <header className="page-bar">
            <span className="page-bar-slot" aria-hidden />
            <h1>Задания</h1>
            <span />
          </header>
          <DailyPanel
            owned={owned}
            onClaim={(id) => {
              const res = claimDailyQuest(ownedRef.current, id);
              if (res.ok) {
                saveOwned(res.owned);
                setOwned(res.owned);
                ownedRef.current = res.owned;
                const t = token ?? getToken();
                if (t) {
                  const clientRewardId = `daily-${id}-${Date.now().toString(36)}`;
                  void apiRewardsClaim(t, {
                    clientRewardId,
                    kind: "daily",
                    gold: res.gold,
                    diamonds: res.diamonds,
                    xp: res.xp,
                  })
                    .then(({ user: me }) => {
                      if (!me.owned) return;
                      updateCachedUser(me);
                      setUser(me);
                      applyServerOwned(me.owned);
                    })
                    .catch(() => undefined);
                }
              }
              return res;
            }}
            onClaimLifetime={(id) => {
              syncLifetimeFromOwned(ownedRef.current);
              const res = claimLifetimeQuestReward(ownedRef.current, id);
              if (res.ok) {
                saveOwned(res.owned);
                setOwned(res.owned);
                ownedRef.current = res.owned;
                const t = token ?? getToken();
                if (t) {
                  const clientRewardId = `life-${id}-${Date.now().toString(36)}`;
                  void apiRewardsClaim(t, {
                    clientRewardId,
                    kind: "lifetime",
                    gold: res.gold,
                    diamonds: res.diamonds,
                    xp: res.xp,
                  })
                    .then(({ user: me }) => {
                      if (!me.owned) return;
                      updateCachedUser(me);
                      setUser(me);
                      applyServerOwned(me.owned);
                    })
                    .catch(() => undefined);
                }
              }
              return res;
            }}
          />
          <FloatingBackButton onBack={backToDailyHub} />
        </div>
        {hubTutStep != null && (
          <HubTutorial
            step={hubTutStep}
            onStep={setHubTutStep}
            onNavigate={(s: HubTutorialScreen) => setScreen(s)}
          />
        )}
      </>
    );
  }

  if (screen === "battle_pvp" && !pvpState) {
    return (
      <div className="auth-screen">
        <p className="hint">Восстанавливаем бой…</p>
        <p className="hint" style={{ opacity: 0.75 }}>
          Если стол не появится за ~20 сек — зайди в Мульти ещё раз.
        </p>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            clearPvpRoom();
            pvpRoomCodeRef.current = null;
            exitAfterPvp();
          }}
        >
          ← Назад
        </button>
      </div>
    );
  }

  if (screen === "battle_pvp" && pvpState && pvpSocketRef.current) {
    const sock = pvpSocketRef.current;
    return (
      <Battle
        key={`pvp-${pvpSeat}-${pvpMatchKey}`}
        yourDeck={battleDeck(owned)}
        enemyDeck={battleDeck(owned)}
        yourHeroId={pvpState.you.heroId}
        enemyHeroId={pvpState.enemy.heroId}
        yourName={pvpState.you.name}
        yourLevel={pvpState.you.level ?? level}
        enemyLevel={pvpState.enemy.level ?? 1}
        externalState={pvpState}
        remoteFx={pvpRemoteFx}
        network={{
          sendAction: (action) => {
            const lock = pvpSendLockRef.current;
            // Бросаем, а не молча выходим: Battle снимет своё «ждём сервер».
            if (lock && Date.now() - lock.at < 2500) {
              throw new Error("Прошлый ход ещё в пути");
            }
            try {
              pvpSendLockRef.current = {
                seq: pvpBattleSeqRef.current,
                at: Date.now(),
              };
              sock.action(action);
              // Догоняем стол у обоих — мало ли пакет battle потерялся.
              window.setTimeout(() => {
                try {
                  sock.sync();
                } catch {
                  /* ignore */
                }
              }, 400);
            } catch (e) {
              pvpSendLockRef.current = null;
              void reconnectPvpBattle();
              throw e;
            }
          },
          turnEndsAt: pvpClock.turnEndsAt,
          yourTimeouts: pvpClock.yourTimeouts,
          foeTimeouts: pvpClock.foeTimeouts,
          maxTimeouts: pvpClock.maxTimeouts,
          turnLimitSec: pvpClock.turnLimitSec,
          openingDice: pvpClock.openingDice,
          openingLocked: pvpClock.openingLocked,
          needRoll: pvpClock.needRoll,
          youRolled: pvpClock.youRolled,
          foeRolled: pvpClock.foeRolled,
          ended: Boolean(pvpClock.endMessage),
          selfOnline: pvpLink.selfOnline,
          foeOnline: pvpLink.foeOnline,
          reconnectDeadline: pvpLink.reconnectDeadline,
          rollDice: () => {
            try {
              sock.rollDice();
            } catch {
              /* ignore */
            }
          },
          sync: () => {
            try {
              sock.sync();
            } catch {
              /* ignore */
            }
          },
          exitLabel: "Сдаться",
        }}
        allowRematch={false}
        onExit={leavePvp}
        onBattleEnd={onBattleEnd}
      />
    );
  }

  if (screen === "multi") {
    return (
      <MultiMenu
        playerLevel={level}
        heroId={activeHeroId(owned)}
        displayName={displayName}
        deck={battleDeck(owned)}
        oracleSkills={owned.oracleSkillLoadout}
        initialCode={pvpInviteCode}
        onBack={() => {
          setPvpInviteCode("");
          if (warExitToMapRef.current) {
            warExitToMapRef.current = false;
            warLiveRef.current = null;
            setScreen("faction_war");
            return;
          }
          setScreen("menu");
        }}
        onFightBot={() => {
          setBotSeed(freshBotSeed());
          unlockSfx();
          void startBattleMusic();
          setScreen("battle_bot");
        }}
        canStartPvp={() => {
          const gate = canEnterPvp();
          if (!gate.ok) {
            window.alert(gate.message);
            return false;
          }
          return true;
        }}
        onPvpStart={({
          socket,
          state,
          youAre,
          code,
          turnEndsAt,
          yourTimeouts,
          foeTimeouts,
          maxTimeouts,
          turnLimitSec,
          openingDice: _openingDice,
          openingLocked: _openingLocked,
          needRoll: _needRoll,
          youRolled: _youRolled,
          foeRolled: _foeRolled,
        }) => {
          pvpFledRef.current = false;
          pvpSettledRef.current = false;
          pvpBattleSeqRef.current = 0;
          pvpRemoteFxSeqRef.current = 0;
          pvpSendLockRef.current = null;
          pvpRoomCodeRef.current = code;
          pvpReconnectingRef.current = false;
          pvpReconnectFailsRef.current = 0;
          pvpReconnectNotBeforeRef.current = 0;
          pvpAutoRejoinTriedRef.current = true;
          pvpSocketRef.current = socket;
          savePvpRoom(code, youAre, userRef.current?.login);
          setPvpMatchKey((n) => n + 1);
          setPvpSeat(youAre);
          setPvpState(state);
          setPvpRemoteFx(null);
          setPvpLink({
            selfOnline: true,
            foeOnline: true,
            foeOfflineSince: null,
            reconnectDeadline: null,
          });
          setPvpClock({
            turnEndsAt,
            yourTimeouts,
            foeTimeouts,
            maxTimeouts,
            turnLimitSec,
            endMessage: null,
            openingDice: null,
            // Оверлей жеребья отключён: иначе один в бою, у второго трясутся кубики.
            openingLocked: false,
            needRoll: false,
            youRolled: true,
            foeRolled: true,
          });
          socket.setHandler(handlePvpServerMsg);
          socket.setDropHandler(() => {
            void reconnectPvpBattle();
          });
          unlockSfx();
          void startBattleMusic();
          setScreen("battle_pvp");
        }}
      />
    );
  }

  return (
    <>
      <SplashMenu
        heroName={owned.homeFaction ? hero.name : "Искатель"}
        displayName={displayName}
        gold={owned.gold ?? 0}
        diamonds={owned.diamonds ?? 0}
        showDev={devToolsOn}
        openSoloPanel={openDailyHub}
        onOpenSoloPanelConsumed={() => setOpenDailyHub(false)}
        onSolo={() => {
          setCampaign(refreshCampaignDay(campaignRef.current));
          setScreen("campaign");
        }}
        onArena={() => {
          if (!owned.homeFaction) {
            window.alert("Арена — после выбора школы.");
            return;
          }
          setArena(refreshArenaDay(arenaRef.current));
          setScreen("arena");
        }}
        onFactionWar={() => {
          if (!owned.homeFaction) {
            window.alert("Война фракций — после выбора школы.");
            return;
          }
          setScreen("faction_war");
        }}
        onMulti={() => setScreen("multi")}
        onCabinet={() => setScreen("cabinet")}
        onCollection={() => setScreen("collection")}
        onDailies={() => setScreen("dailies")}
        onOraclePath={() => setScreen("school_trails")}
        onRewatchPrologue={() => setScreen("prologue")}
        onDev={() => setScreen("dev")}
        onLogout={logout}
        owned={owned}
        onOwnedChange={updateOwned}
        initialMailUnread={user?.mailUnread ?? 0}
        onMailUser={(u) => {
          setUser(u);
          if (u.owned) setOwned(mergeOwnedFromServer(u));
        }}
      />
      {hubTutStep != null && (
        <HubTutorial
          step={hubTutStep}
          onStep={setHubTutStep}
          onNavigate={(s: HubTutorialScreen) => setScreen(s)}
        />
      )}
    </>
  );
}
