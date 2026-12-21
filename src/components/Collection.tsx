import { useEffect, useMemo, useRef, useState } from "react";
import { CardView } from "./CardView";
import {
  CARDS,
  DECK_SIZE,
  MIN_DECK_SIZE,
  SCHOOL_LABEL,
  cardArtUrl,
  getCard,
  maxCopiesForCard,
  sortCatalogCards,
} from "../game/cards";
import {
  formatRentalLeft,
  hasActiveRental,
  rentalExpiresAt,
  shopBoxOwnWarn,
} from "../game/cardRentals";
import {
  GameIcon,
  SchoolBadge,
  diamondText,
  goldText,
} from "./GameIcon";
import { analyzeDeck } from "../game/deckStats";
import { getHero } from "../game/heroes";
import {
  UNIT_TIER_NAME,
  isCardAvailableInShop,
  minPlayerLevelForShopCard,
  starterDeckForFaction,
} from "../game/progression";
import {
  apiCreatePayment,
  apiMe,
  apiShopBoxes,
  apiShopBuy,
  apiShopExchange,
  apiShopUnlock,
  apiShopUpgrade,
  type ShopBoxDto,
} from "../game/api";
import { trackShopBuyForDailies } from "../game/dailies";
import {
  syncLifetimeFromOwned,
  trackLifetimeShopBuy,
} from "../game/lifetimeQuests";
import {
  getCardShards,
  getCardUpgradeLevel,
  isUpgradeableCard,
  shardsNeededForNext,
  shardsNeededForUnlock,
  shardsPerShopBuy,
  tryUnlockCardFromShards,
} from "../game/cardUpgrades";
import {
  buyShardsWithDiamonds,
  buyShardsWithGold,
  canBuyShardsForCard,
  exchangeDiamondsAmount,
  isUnlocked,
  ownedCopies,
  playerLevel,
  saveDeck,
  saveOwned,
  tryUpgradeCard,
} from "../game/owned";
import { sfxCardUnlock } from "../game/sfx";
import type { CardKind, OwnedState, School } from "../game/types";
import { USER_AGREEMENT_URL } from "../game/legal";
import {
  DIAMOND_PACKS,
  EXCHANGE_QUICK_AMOUNTS,
  GOLD_PER_DIAMOND,
  goldForDiamonds,
  shopLootArtUrl,
  shopLootTierByRub,
} from "../game/shop";

type KindFilter = "all" | CardKind;
type ShopTab = "cards" | "deck" | "currency";

type Props = {
  owned: OwnedState;
  onChange: (o: OwnedState) => void;
  /**
   * Сейв уже применён на сервере (shop/buy|unlock).
   * Только локальный стейт — без PUT /api/me (иначе очередь и «подожди»).
   */
  onApplyServerOwned?: (o: OwnedState) => void;
  onBack: () => void;
  /** Обучалка хаба: принудительно открыть вкладку */
  forcedTab?: ShopTab;
  /** Токен сессии — для оплаты ЮKassa. */
  authToken?: string | null;
};

const SCHOOLS: Array<School | "all"> = [
  "all",
  "water",
  "hell",
  "death",
  "life",
  "nature",
  "neutral",
];

export function Collection({
  owned,
  onChange,
  onApplyServerOwned,
  onBack,
  forcedTab,
  authToken = null,
}: Props) {
  const deckId = owned.activeDeckId;
  const [deck, setDeck] = useState<string[]>(
    () => owned.decks[deckId] ?? [],
  );
  const [filter, setFilter] = useState<School | "all">("all");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [tab, setTab] = useState<ShopTab>("cards");
  const [flash, setFlash] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState<string | null>(null);
  const [shopBoxes, setShopBoxes] = useState<ShopBoxDto[]>([]);
  const [unlockReveal, setUnlockReveal] = useState<{
    id: string;
    name: string;
    level: 1 | 2 | 3;
  } | null>(null);
  const unlockTimer = useRef<number | null>(null);

  useEffect(() => {
    if (forcedTab) setTab(forcedTab);
  }, [forcedTab]);

  const shopEpoch = useRef(0);
  const shopHold = useRef(false);
  const shopOwnedRef = useRef(owned);
  const [shopOwned, setShopOwned] = useState(owned);

  const applyShopOwned = (userOwned: OwnedState, before: OwnedState): OwnedState => ({
    ...before,
    ...userOwned,
    // Серверный словарь осколков — правда для любой карты, включая нули после открытия.
    cardShards:
      userOwned.cardShards && typeof userOwned.cardShards === "object"
        ? userOwned.cardShards
        : before.cardShards,
    cardUpgrades: userOwned.cardUpgrades ?? before.cardUpgrades,
    collection: userOwned.collection ?? before.collection,
    unlocked: userOwned.unlocked ?? before.unlocked,
    purchased: userOwned.purchased ?? before.purchased,
    decks: userOwned.decks ?? before.decks,
    activeDeckId: userOwned.activeDeckId ?? before.activeDeckId,
    homeFaction: before.homeFaction ?? userOwned.homeFaction,
    gold: userOwned.gold ?? before.gold,
    diamonds: userOwned.diamonds ?? before.diamonds,
  });

  const showShopOwned = (next: OwnedState) => {
    shopOwnedRef.current = next;
    setShopOwned(next);
  };

  const commitShopOwned = (next: OwnedState) => {
    shopEpoch.current += 1;
    showShopOwned(next);
    if (onApplyServerOwned) onApplyServerOwned(next);
    else {
      saveOwned(next);
      onChange(next);
    }
  };

  const pullShopOwned = async (
    epoch = shopEpoch.current,
  ): Promise<OwnedState | null> => {
    if (!authToken) return null;
    const { user } = await apiMe(authToken, { timeoutMs: 8000, retries: 2 });
    if (!user.owned) return null;
    // Поздний /api/me не откатывает покупку любой карты.
    if (epoch !== shopEpoch.current) return shopOwnedRef.current;
    const next = applyShopOwned(user.owned, shopOwnedRef.current);
    showShopOwned(next);
    if (onApplyServerOwned) onApplyServerOwned(next);
    else {
      saveOwned(next);
      onChange(next);
    }
    return next;
  };

  const refreshShopFromServer = () => {
    if (!authToken || shopHold.current) return;
    const epoch = shopEpoch.current;
    void pullShopOwned(epoch).catch(() => {
      /* магазин остаётся на текущем сейве */
    });
  };

  // Пока магазин не в покупке, подтягиваем сейв родителя. Во время покупки
  // старый owned не должен вернуть счётчик любой карты назад.
  useEffect(() => {
    if (shopHold.current) return;
    shopOwnedRef.current = owned;
    setShopOwned(owned);
  }, [owned]);

  // Витрина должна показывать серверные осколки, а не вчерашний экран.
  useEffect(() => {
    refreshShopFromServer();
    const onVis = () => {
      if (document.visibilityState === "visible") refreshShopFromServer();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // Только вход в магазин и возврат во вкладку.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken]);
  const diaBalance = shopOwned.diamonds ?? 0;
  const [exchangeAmt, setExchangeAmt] = useState(1);

  useEffect(() => {
    if (!authToken || tab !== "currency") return;
    let cancelled = false;
    void apiShopBoxes(authToken)
      .then((res) => {
        if (!cancelled) setShopBoxes(res.boxes || []);
      })
      .catch(() => {
        if (!cancelled) setShopBoxes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [authToken, tab]);

  const homeFaction = useMemo(() => {
    try {
      return (
        owned.homeFaction ??
        getHero(owned.heroId ?? "hero_life").faction
      );
    } catch {
      return "life" as const;
    }
  }, [owned.homeFaction, owned.heroId]);

  const deckStats = useMemo(
    () => analyzeDeck(deck, homeFaction),
    [deck, homeFaction],
  );

  useEffect(() => {
    setDeck(owned.decks[deckId] ?? []);
  }, [owned.decks, deckId]);

  useEffect(() => {
    setExchangeAmt((n) => Math.min(Math.max(1, n), Math.max(1, diaBalance)));
  }, [diaBalance]);

  const catalogStats = useMemo(() => {
    const creatures = CARDS.filter((c) => c.kind === "creature").length;
    const spells = CARDS.filter((c) => c.kind === "spell").length;
    const unlocked = owned.unlocked.filter((id) =>
      CARDS.some((c) => c.id === id),
    ).length;
    return { total: CARDS.length, creatures, spells, unlocked };
  }, [owned.unlocked]);

  const list = useMemo(() => {
    return sortCatalogCards(
      CARDS.filter((c) => {
        if (filter !== "all" && c.school !== filter) return false;
        if (kindFilter !== "all" && c.kind !== kindFilter) return false;
        return true;
      }),
    );
  }, [filter, kindFilter]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const id of deck) m[id] = (m[id] ?? 0) + 1;
    return m;
  }, [deck]);

  const say = (msg: string) => {
    setFlash(msg);
    window.setTimeout(() => setFlash(null), 2200);
  };

  const showUnlockReveal = (id: string, name: string, level: 1 | 2 | 3 = 1) => {
    if (unlockTimer.current != null) {
      window.clearTimeout(unlockTimer.current);
    }
    sfxCardUnlock();
    setUnlockReveal({ id, name, level });
    // Прокачка дольше копилась — чуть дольше держим праздник.
    const holdMs = level >= 2 ? 4200 : 3200;
    unlockTimer.current = window.setTimeout(() => {
      setUnlockReveal(null);
      unlockTimer.current = null;
    }, holdMs);
  };

  const unlockBusy = useRef(false);

  /** Осколков хватает на ур.1 — игрок жмёт кнопку → карта в оракуле. */
  const unlockFromShards = async (id: string) => {
    if (unlockBusy.current) {
      say("Открытие ещё идёт…");
      return;
    }
    unlockBusy.current = true;
    shopHold.current = true;
    shopEpoch.current += 1;
    const cardName = CARDS.find((c) => c.id === id)?.name ?? id;
    try {
      if (authToken) {
        const { user } = await apiShopUnlock(authToken, id);
        if (!user.owned) {
          say("Сервер не вернул сейв");
          return;
        }
        const next = applyShopOwned(user.owned, shopOwnedRef.current);
        commitShopOwned(next);
        syncLifetimeFromOwned(next);
        showUnlockReveal(id, cardName);
        say(`«${cardName}» открыта в оракуле`);
        return;
      }
      const res = tryUnlockCardFromShards(shopOwnedRef.current, id);
      if (!res.ok) {
        say(res.reason ?? "Нельзя открыть");
        return;
      }
      saveOwned(res.owned);
      onChange(res.owned);
      syncLifetimeFromOwned(res.owned);
      showUnlockReveal(id, cardName);
      say(`«${cardName}» открыта в оракуле`);
    } catch (e) {
      say(e instanceof Error ? e.message : "Не удалось открыть");
    } finally {
      unlockBusy.current = false;
      if (!shopBusy.current) shopHold.current = false;
    }
  };

  useEffect(() => {
    return () => {
      if (unlockTimer.current != null) window.clearTimeout(unlockTimer.current);
      clearShopBusy();
    };
  }, []);

  const commitDeck = (next: string[]) => {
    const saved = saveDeck(owned, deckId, next);
    const normalized = saved.decks[deckId] ?? [];
    setDeck(normalized);
    onChange(saved);
  };

  const addToDeck = (id: string) => {
    if (!isUnlocked(owned, id)) return;
    const inDeck = counts[id] ?? 0;
    const permanentN = ownedCopies(owned, id);
    const ownedN = Math.max(
      permanentN,
      hasActiveRental(owned, id) ? 1 : 0,
    );
    const cap = Math.min(maxCopiesForCard(id), ownedN);
    if (inDeck >= cap) {
      say(
        inDeck >= ownedN
          ? permanentN > 0
            ? `Нет свободных копий (в коллекции ${ownedN})`
            : "Аренда уже в колоде (вторая копия недоступна)"
          : `Лимит копий: ${cap}`,
      );
      return;
    }
    if (deck.length >= DECK_SIZE) {
      say(`В колоде максимум ${DECK_SIZE} карт`);
      return;
    }
    commitDeck([...deck, id]);
  };

  const removeFromDeck = (index: number) => {
    commitDeck(deck.filter((_, i) => i !== index));
  };

  const removeOneFromDeck = (id: string) => {
    const idx = deck.lastIndexOf(id);
    if (idx < 0) return;
    commitDeck(deck.filter((_, i) => i !== idx));
  };

  const upgrade = (id: string) => {
    void (async () => {
      if (shopBusy.current || unlockBusy.current) {
        say("Подожди — идёт другая операция");
        return;
      }
      const cardName = CARDS.find((c) => c.id === id)?.name ?? id;
      if (authToken) {
        armShopBusy();
        try {
          const { user } = await apiShopUpgrade(authToken, id);
          if (!user.owned) {
            say("Сервер не вернул сейв");
            return;
          }
          const next = applyShopOwned(user.owned, shopOwnedRef.current);
          commitShopOwned(next);
          const lv = getCardUpgradeLevel(next, id);
          showUnlockReveal(id, cardName, lv <= 1 ? 2 : lv);
          say(
            lv >= 3
              ? `«${cardName}» — максимум, ур.3!`
              : `«${cardName}» прокачана до ур.${lv}`,
          );
        } catch (e) {
          say(e instanceof Error ? e.message : "Нельзя улучшить");
        } finally {
          clearShopBusy();
        }
        return;
      }
      const res = tryUpgradeCard(shopOwnedRef.current, id);
      if (!res.ok) {
        say(res.reason ?? "Нельзя улучшить");
        return;
      }
      shopEpoch.current += 1;
      showShopOwned(res.owned);
      onChange(res.owned);
      const lv = getCardUpgradeLevel(res.owned, id);
      showUnlockReveal(id, cardName, lv <= 1 ? 2 : lv);
      say(
        lv >= 3
          ? `«${cardName}» — максимум, ур.3!`
          : `«${cardName}» прокачана до ур.${lv}`,
      );
    })();
  };

  const shopBusy = useRef(false);
  const shopBusyTimer = useRef<number | null>(null);

  const clearShopBusy = () => {
    shopBusy.current = false;
    shopHold.current = false;
    if (shopBusyTimer.current != null) {
      window.clearTimeout(shopBusyTimer.current);
      shopBusyTimer.current = null;
    }
  };

  const armShopBusy = () => {
    shopBusy.current = true;
    shopHold.current = true;
    // Сразу гасим любой уже летящий /api/me: иначе он вернёт витрину назад.
    shopEpoch.current += 1;
    if (shopBusyTimer.current != null) {
      window.clearTimeout(shopBusyTimer.current);
    }
    // Жёсткий предохранитель: сеть без abort не должна навсегда глушить витрину.
    shopBusyTimer.current = window.setTimeout(() => {
      shopBusyTimer.current = null;
      if (!shopBusy.current) return;
      shopBusy.current = false;
      shopHold.current = false;
      say("Сеть зависла — нажми покупку ещё раз");
    }, 35_000);
  };

  /** Золото / алмазы: ровно 1 осколок за клик. В оракул — только после порога ур.1. */
  const buy = (id: string, withDiamonds = false) => {
    if (shopBusy.current) {
      say("Покупка ещё идёт — подожди секунду");
      return;
    }
    const card = CARDS.find((c) => c.id === id);
    if (!card) return;
    const bag = shopOwnedRef.current;
    const lv = playerLevel(bag);
    if (!isCardAvailableInShop(card, lv)) {
      say(`«${card.name}» с ${minPlayerLevelForShopCard(card)} ур.`);
      return;
    }
    if (!canBuyShardsForCard(bag, id)) {
      say(
        ownedCopies(bag, id) > 0
          ? `«${card.name}» уже макс — ценник не нужен`
          : `«${card.name}» пока недоступна`,
      );
      return;
    }
    const shardN = shardsPerShopBuy(id);
    const currency = withDiamonds ? "diamonds" : "gold";
    if (withDiamonds) {
      const price = card.priceDiamonds ?? 0;
      if (!price) return;
      if ((bag.diamonds ?? 0) < price) {
        alert(`Не хватает алмазов (нужно ${diamondText(price)}).`);
        return;
      }
    } else {
      const price = card.priceGold ?? 0;
      const gold = bag.gold ?? 0;
      if (gold < price) {
        alert(
          `Не хватает золота.\nНужно ${goldText(price)}, у тебя ${goldText(gold)}`,
        );
        return;
      }
    }
    armShopBusy();
    void commitBuy(id, currency, withDiamonds, shardN);
  };

  /** Только для экрана: без saveOwned/PUT. */
  const previewShardBuy = (
    bag: OwnedState,
    cardId: string,
    withDiamonds: boolean,
  ): OwnedState | null => {
    const card = CARDS.find((c) => c.id === cardId);
    if (!card || !canBuyShardsForCard(bag, cardId)) return null;
    if (withDiamonds) {
      const price = card.priceDiamonds ?? 0;
      const dia = bag.diamonds ?? 0;
      if (!price || dia < price) return null;
      const shards = { ...(bag.cardShards ?? {}) };
      shards[cardId] = (shards[cardId] ?? 0) + shardsPerShopBuy(cardId);
      return { ...bag, diamonds: dia - price, cardShards: shards };
    }
    const price = card.priceGold ?? 0;
    const gold = bag.gold ?? 0;
    if (gold < price) return null;
    const shards = { ...(bag.cardShards ?? {}) };
    shards[cardId] = (shards[cardId] ?? 0) + shardsPerShopBuy(cardId);
    return { ...bag, gold: gold - price, cardShards: shards };
  };

  const commitBuy = async (
    cardId: string,
    currency: "gold" | "diamonds",
    withDiamonds: boolean,
    shardN: number,
  ) => {
    const cardName =
      CARDS.find((c) => c.id === cardId)?.name ?? cardId;
    const before = shopOwnedRef.current;
    const hadCopy = ownedCopies(before, cardId) > 0;
    const flashAfter = (next: OwnedState) => {
      if (!hadCopy) {
        const need = shardsNeededForUnlock(cardId) ?? 0;
        const have = getCardShards(next, cardId);
        if (need > 0 && have >= need) {
          say(
            `«${cardName}» ${have}/${need} — жми зелёную кнопку осколков, чтобы открыть в оракуле`,
          );
          return;
        }
        say(`«${cardName}» +${shardN} осколок · ${have}/${need} до оракула`);
        return;
      }
      const lv = getCardUpgradeLevel(next, cardId);
      const need = shardsNeededForNext(cardId, lv);
      const have = getCardShards(next, cardId);
      if (need != null) {
        say(`«${cardName}» +${shardN} осколок · ${have}/${need} до ур.${lv + 1}`);
        return;
      }
      say(`«${cardName}» +${shardN} осколок`);
    };
    const markBought = (next: OwnedState) => {
      commitShopOwned(next);
      trackShopBuyForDailies(1);
      trackLifetimeShopBuy(1);
      syncLifetimeFromOwned(next);
      flashAfter(next);
    };
    try {
      // Офлайн: только локально. Онлайн: только API — иначе PUT сейва + POST покупки
      // начисляют осколок дважды за один клик.
      if (!authToken) {
        const next = withDiamonds
          ? buyShardsWithDiamonds(before, cardId)
          : buyShardsWithGold(before, cardId);
        showShopOwned(next);
        onChange(next);
        trackShopBuyForDailies(1);
        trackLifetimeShopBuy(1);
        syncLifetimeFromOwned(next);
        flashAfter(next);
        return;
      }
      // Сразу рисуем +1 без записи в localStorage: иначе откат врёт сейв.
      const optimistic = previewShardBuy(before, cardId, withDiamonds);
      if (optimistic) showShopOwned(optimistic);
      const clientBuyId = `buy-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      const res = await apiShopBuy(
        authToken,
        cardId,
        currency,
        clientBuyId,
      );
      if (!res.user?.owned) {
        const synced = await pullShopOwned();
        if (
          synced &&
          getCardShards(synced, cardId) > getCardShards(before, cardId)
        ) {
          markBought(synced);
          return;
        }
        showShopOwned(before);
        alert("Сервер не вернул сейв после покупки");
        return;
      }
      let next = applyShopOwned(res.user.owned, before);
      if (res.bought && typeof res.bought.shards === "number") {
        next = {
          ...next,
          cardShards: {
            ...(next.cardShards ?? {}),
            [cardId]: Math.max(0, Math.floor(res.bought.shards)),
          },
          gold:
            typeof res.bought.gold === "number" ? res.bought.gold : next.gold,
          diamonds:
            typeof res.bought.diamonds === "number"
              ? res.bought.diamonds
              : next.diamonds,
        };
      }
      // Повтор того же клика (replay) тоже успех: сервер уже записал покупку.
      if (
        !res.replay &&
        getCardShards(next, cardId) < getCardShards(before, cardId) + 1
      ) {
        const synced = await pullShopOwned();
        if (
          synced &&
          getCardShards(synced, cardId) > getCardShards(before, cardId)
        ) {
          markBought(synced);
          return;
        }
        showShopOwned(before);
        alert("Сервер не записал осколок — нажми ещё раз");
        return;
      }
      markBought(next);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Покупка не прошла";
      try {
        const synced = await pullShopOwned();
        if (
          synced &&
          getCardShards(synced, cardId) > getCardShards(before, cardId)
        ) {
          markBought(synced);
          return;
        }
        showShopOwned(before);
      } catch {
        showShopOwned(before);
      }
      alert(msg);
      say(msg);
    } finally {
      clearShopBusy();
    }
  };

  const persist = () => {
    if (deck.length < MIN_DECK_SIZE) {
      alert(
        `В колоде мало карт (${deck.length}). Нужно хотя бы ${MIN_DECK_SIZE} (лучше ${DECK_SIZE}).`,
      );
      return;
    }
    onChange(saveDeck(owned, deckId, deck));
    say("Колода сохранена");
  };

  return (
    <div className="collection">
      <header className="page-bar">
        <button type="button" className="ghost" onClick={onBack}>
          ← Меню
        </button>
        <h1>{tab === "deck" ? "Колода" : "Магазин"}</h1>
        <div className="wallet-row">
          <span className="wallet-chip gold">
            <GameIcon name="gold" size={16} /> {shopOwned.gold ?? 0}
          </span>
          <span className="wallet-chip dia">
            <GameIcon name="diamond" size={16} /> {shopOwned.diamonds ?? 0}
          </span>
        </div>
        <div className="tabs">
          <button
            type="button"
            className={tab === "cards" ? "primary" : "ghost"}
            onClick={() => setTab("cards")}
          >
            Карты
          </button>
          <button
            type="button"
            className={tab === "deck" ? "primary" : "ghost"}
            onClick={() => setTab("deck")}
          >
            Колода ({deck.length}/{DECK_SIZE})
          </button>
          <button
            type="button"
            className={tab === "currency" ? "primary" : "ghost"}
            data-tut="hub-shop-currency"
            onClick={() => setTab("currency")}
            title="Алмазы и золото"
          >
            <span className="shop-tab-icons" aria-hidden>
              <GameIcon name="diamond" size={14} />
              <span className="shop-tab-slash">/</span>
              <GameIcon name="gold" size={14} />
            </span>
            <span className="shop-tab-label">Валюта</span>
          </button>
        </div>
      </header>

      {flash && <div className="cabinet-flash">{flash}</div>}

      {unlockReveal ? (
        <button
          type="button"
          className={`shop-unlock-reveal${unlockReveal.level >= 2 ? " is-upgrade" : ""}${unlockReveal.level >= 3 ? " is-max" : ""}`}
          onClick={() => {
            if (unlockTimer.current != null) {
              window.clearTimeout(unlockTimer.current);
              unlockTimer.current = null;
            }
            setUnlockReveal(null);
          }}
          aria-label={
            unlockReveal.level >= 2
              ? `«${unlockReveal.name}» прокачана до уровня ${unlockReveal.level}`
              : `Карта «${unlockReveal.name}» открыта`
          }
        >
          <div className="shop-unlock-reveal-card">
            {(() => {
              const card = CARDS.find((c) => c.id === unlockReveal.id);
              if (!card) return null;
              return (
                <CardView
                  card={card}
                  upgradeLevel={unlockReveal.level}
                  flippable={false}
                />
              );
            })()}
          </div>
          <div className="shop-unlock-reveal-text">
            <span className="shop-unlock-reveal-eyebrow">
              {unlockReveal.level >= 3
                ? "Вершина"
                : unlockReveal.level >= 2
                  ? "Прокачка"
                  : "В оракуле"}
            </span>
            <strong>{unlockReveal.name}</strong>
            <span>
              {unlockReveal.level >= 3
                ? "Уровень 3 — максимум!"
                : unlockReveal.level >= 2
                  ? `Уровень ${unlockReveal.level} открыт!`
                  : "Уровень 1 открыт"}
            </span>
          </div>
        </button>
      ) : null}

      {(tab === "cards" || tab === "deck") && (
        <>
          <p className="hint catalog-status">
            Оракул: <strong>{catalogStats.unlocked}</strong> /{" "}
            {catalogStats.total}. Ценник = <strong>1 осколок</strong>. Набрал
            на <strong>ур.1</strong> — жми подсвеченную кнопку осколков (свечение
            + звук → карта в книге). Дальше осколки на ур.2/3. Тиры I–V: с 1 /
            10 / 15 / 25 / 30 ур.
          </p>
          {tab === "cards" && (
            <>
              <div className="filters">
                {(
                  [
                    ["all", "Все типы"],
                    ["creature", "Существа"],
                    ["spell", "Заклинания"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={kindFilter === k ? "chip on" : "chip"}
                    onClick={() => setKindFilter(k)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="filters">
                {SCHOOLS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={filter === s ? "chip on" : "chip"}
                    onClick={() => setFilter(s)}
                  >
                    {s === "all" ? (
                      "Все школы"
                    ) : (
                      <SchoolBadge school={s} size={13} />
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {tab === "cards" && (
        <div className="grid">
          {list.map((c, idx) => {
            const have = ownedCopies(shopOwned, c.id);
            const inOracle = have > 0;
            const levelOk = isCardAvailableInShop(c, playerLevel(shopOwned));
            const locked = !inOracle && !levelOk;
            const shopReady = !inOracle && levelOk;
            const canBuyShards = canBuyShardsForCard(shopOwned, c.id);
            const showPrice = canBuyShards;
            const firstBuy =
              showPrice &&
              !list
                .slice(0, idx)
                .some((x) => canBuyShardsForCard(shopOwned, x.id));
            const needLv = minPlayerLevelForShopCard(c);
            const tier =
              c.unitLevel && c.unitLevel >= 1 && c.unitLevel <= 5
                ? (c.unitLevel as 1 | 2 | 3 | 4 | 5)
                : null;
            return (
              <div
                key={c.id}
                className={`grid-item${inOracle ? " in-oracle" : ""}`}
              >
                <CardView
                  card={c}
                  locked={locked}
                  shopReady={shopReady}
                  flippable={!locked}
                  upgradeLevel={
                    isUpgradeableCard(c.id)
                      ? inOracle
                        ? getCardUpgradeLevel(shopOwned, c.id)
                        : null
                      : null
                  }
                />
                <div className="grid-meta">
                  <div className="card-live-tag">
                    <span className="card-live-kind">
                      {c.kind === "spell" ? "Заклинание" : "Существо"}
                      {tier != null ? ` · ${tier} ур.` : ""}
                    </span>
                    {tier != null ? (
                      <span className="card-live-tier">
                        {UNIT_TIER_NAME[tier]}
                      </span>
                    ) : null}
                  </div>
                  <div className="shop-meta shop-meta-shards">
                    {isUpgradeableCard(c.id) ? (
                      (() => {
                        const haveSh = getCardShards(shopOwned, c.id);
                        if (!inOracle) {
                          const need = shardsNeededForUnlock(c.id);
                          if (need == null) {
                            return (
                              <span
                                className="shard-upgrade-btn shard-slot-spacer"
                                aria-hidden
                              />
                            );
                          }
                          const ready =
                            !locked && need > 0 && haveSh >= need;
                          return (
                            <button
                              type="button"
                              className={`shard-upgrade-btn ${
                                ready ? "is-ready" : "is-farm-green"
                              }`}
                              disabled={!ready}
                              onClick={() => ready && void unlockFromShards(c.id)}
                              title={
                                locked
                                  ? `С ${needLv} ур. · в оракул: ${need} осколков`
                                  : ready
                                    ? `Открыть в оракуле (ур.1)`
                                    : `В оракул (ур.1): ${haveSh}/${need}`
                              }
                            >
                              {haveSh}/{need}
                            </button>
                          );
                        }
                        const lv = getCardUpgradeLevel(shopOwned, c.id);
                        const need = shardsNeededForNext(c.id, lv);
                        if (need == null) {
                          return (
                            <button
                              type="button"
                              className="shard-upgrade-btn is-max"
                              disabled
                              title="Максимум"
                            >
                              макс
                            </button>
                          );
                        }
                        const ready = haveSh >= need;
                        // Зелёный — только до открытия; ур.2/3 копим синим.
                        const tone = ready
                          ? "is-ready"
                          : "is-farm-blue";
                        return (
                          <button
                            type="button"
                            className={`shard-upgrade-btn ${tone}`}
                            disabled={!ready}
                            onClick={() => ready && upgrade(c.id)}
                            title={
                              ready
                                ? `Улучшить до ур.${lv + 1}`
                                : `К ур.${lv + 1}: ${haveSh}/${need}`
                            }
                          >
                            {haveSh}/{need}
                          </button>
                        );
                      })()
                    ) : (
                      <span
                        className="shard-upgrade-btn shard-slot-spacer"
                        aria-hidden
                      />
                    )}
                  </div>
                  <div
                    className={`shop-meta${showPrice ? "" : " is-price-locked"}`}
                    data-tut={firstBuy ? "hub-shop-buy" : undefined}
                  >
                    <button
                      type="button"
                      className="primary"
                      disabled={!showPrice}
                      onClick={() => showPrice && buy(c.id, false)}
                      title={
                        locked
                          ? `С ${needLv} ур.`
                          : showPrice
                            ? `Купить ${shardsPerShopBuy(c.id)} осколок за золото`
                            : "Максимум"
                      }
                    >
                      <GameIcon name="gold" size={14} /> {c.priceGold}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={!showPrice || !(c.priceDiamonds != null && c.priceDiamonds > 0)}
                      onClick={() =>
                        showPrice &&
                        c.priceDiamonds != null &&
                        c.priceDiamonds > 0 &&
                        buy(c.id, true)
                      }
                      title={
                        locked
                          ? `С ${needLv} ур.`
                          : showPrice
                            ? `Купить ${shardsPerShopBuy(c.id)} осколок за алмазы`
                            : "Максимум"
                      }
                    >
                      <GameIcon name="diamond" size={17} />{" "}
                      {c.priceDiamonds ?? 0}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === "deck" && (
        <div className="deck-edit">
          <p className="hint">
            Колода из оракула: до {DECK_SIZE} карт, по 1 копии. Кликни карту —
            убрать. Покупки идут в книгу — в колоду кладёшь сам. В бою
            колода крутится по кругу.
          </p>

          <div className="deck-builder-stats" aria-label="Анализ колоды">
            <div className="deck-stat-row">
              <span>
                Карт: <strong>{deckStats.size}/{DECK_SIZE}</strong>
              </span>
              <span>
                Существа {deckStats.creatures} · заклинания {deckStats.spells}
              </span>
              <span>
                Своя школа:{" "}
                <strong className="deck-school-pct inline-icos">
                  <SchoolBadge school={homeFaction} size={14} />{" "}
                  {deckStats.ownSchoolPct}%
                </strong>
              </span>
            </div>

            <ul className="deck-advice">
              {deckStats.advice
                .filter((a) => a.level !== "ok")
                .map((a, i) => (
                  <li key={i} className={`deck-advice-${a.level}`}>
                    {a.text}
                  </li>
                ))}
            </ul>
          </div>

          <div className="deck-edit-actions">
            <button type="button" className="primary" onClick={persist}>
              Сохранить колоду
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                const starter = starterDeckForFaction(homeFaction);
                commitDeck(starter);
                say(`Стартовая колода «${SCHOOL_LABEL[homeFaction]}»`);
              }}
            >
              Вернуть стартовую
            </button>
          </div>

          <div className="hand deck-list">
            {deck.length === 0 ? (
              <p className="hint">Колода пуста — добавь карты ниже.</p>
            ) : (
              deck.map((id, i) => (
                <CardView
                  key={`${id}-${i}`}
                  cardId={id}
                  compact
                  upgradeLevel={
                    isUpgradeableCard(id)
                      ? getCardUpgradeLevel(owned, id)
                      : null
                  }
                  onClick={() => removeFromDeck(i)}
                />
              ))
            )}
          </div>

          <h2 className="deck-pool-title">Открытые карты</h2>
          <div className="filters">
            {(
              [
                ["all", "Все"],
                ["creature", "Существа"],
                ["spell", "Заклинания"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={kindFilter === k ? "chip on" : "chip"}
                onClick={() => setKindFilter(k)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="filters">
            {SCHOOLS.map((s) => (
              <button
                key={s}
                type="button"
                className={filter === s ? "chip on" : "chip"}
                onClick={() => setFilter(s)}
              >
                {s === "all" ? (
                  "Все школы"
                ) : (
                  <SchoolBadge school={s} size={13} />
                )}
              </button>
            ))}
          </div>
          <div className="grid deck-pool-grid">
            {list
              .filter((c) => isUnlocked(owned, c.id))
              .map((c) => {
                const have = ownedCopies(owned, c.id);
                const renting = hasActiveRental(owned, c.id);
                const rentExp = rentalExpiresAt(owned, c.id);
                const inDeck = counts[c.id] ?? 0;
                const playCopies = have > 0 ? have : renting ? 1 : 0;
                const cap = Math.min(maxCopiesForCard(c.id), playCopies);
                return (
                  <div key={c.id} className="grid-item">
                    {renting && have <= 0 && rentExp != null && (
                      <span className="shop-box-left">
                        Аренда · ещё {formatRentalLeft(rentExp)}
                      </span>
                    )}
                    <CardView
                      card={c}
                      flippable
                      upgradeLevel={
                        isUpgradeableCard(c.id)
                          ? getCardUpgradeLevel(owned, c.id)
                          : null
                      }
                      onClick={() => addToDeck(c.id)}
                    />
                    <div className="grid-meta">
                      <div className="card-live-tag inline-icos">
                        <SchoolBadge school={c.school} size={15} />
                        {c.school === homeFaction ? " · своя" : ""}
                        {" · "}
                        в колоде {inDeck}/{cap}{" "}
                        {have > 0
                          ? `(есть ${have})`
                          : renting
                            ? "(аренда)"
                            : ""}
                      </div>
                      <div className="shop-meta">
                        <button
                          type="button"
                          className="primary"
                          disabled={inDeck >= cap || deck.length >= DECK_SIZE}
                          onClick={() => addToDeck(c.id)}
                        >
                          +
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          disabled={inDeck <= 0}
                          onClick={() => removeOneFromDeck(c.id)}
                        >
                          −
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {tab === "currency" && (
        <div className="currency-shop" data-tut="hub-shop-packs">

          {shopBoxes.length > 0 && (
            <section className="currency-panel shop-box-panel">
              <h2 className="currency-heading">Спецпредложения</h2>
              <p className="hint">
                Юнит <strong>навсегда</strong> заявленного уровня + золото и
                алмазы. Осколки и прокачка не сгорают. Если карта уже есть — в
                колоде двух одинаковых быть не может, придут только валюта.
              </p>
              <div className="pack-grid shop-box-grid">
                {shopBoxes.map((box) => {
                  let cardName = box.cardId;
                  let unitLevel = 1;
                  let unitArt: string | null = null;
                  try {
                    const c = getCard(box.cardId);
                    cardName = c.name;
                    unitLevel = Math.max(1, Number(c.unitLevel) || 1);
                    unitArt = cardArtUrl(c);
                  } catch {
                    /* ignore */
                  }
                  const lootTier = shopLootTierByRub(box.priceRub);
                  const lootArt = shopLootArtUrl(lootTier);
                  const alreadyOwn =
                    (owned.collection?.[box.cardId] ?? 0) > 0 ||
                    (owned.unlocked ?? []).includes(box.cardId);
                  return (
                    <button
                      key={box.id}
                      type="button"
                      className="pack-card shop-box-card"
                      disabled={!!payBusy}
                      onClick={() => {
                        if (!authToken) {
                          say("Нужен вход в аккаунт, чтобы купить бокс");
                          return;
                        }
                        const warn = shopBoxOwnWarn(
                          owned,
                          box.cardId,
                          unitLevel,
                        );
                        if (warn && !window.confirm(warn)) return;
                        const ok = window.confirm(
                          `Купить «${box.title}»?\n\nКарта: ${cardName} · ${unitLevel} ур. навсегда\n+${goldText(box.gold)} +${diamondText(box.diamonds)}\nЦена: ₽${box.priceRub}\n\nОткроется ЮKassa.`,
                        );
                        if (!ok) return;
                        setPayBusy(box.id);
                        say("Открываем ЮKassa…");
                        void apiCreatePayment(authToken, { boxId: box.id })
                          .then((res) => {
                            try {
                              sessionStorage.setItem(
                                "orakul_pending_order",
                                res.orderId,
                              );
                            } catch {
                              /* ignore */
                            }
                            window.location.href = res.confirmationUrl;
                          })
                          .catch((e) => {
                            say(
                              e instanceof Error
                                ? e.message
                                : "Не удалось открыть оплату",
                            );
                            setPayBusy(null);
                          });
                      }}
                    >
                      <span className="shop-box-visual" aria-hidden>
                        {unitArt ? (
                          <img
                            className="shop-box-unit"
                            src={unitArt}
                            alt=""
                            loading="eager"
                            decoding="async"
                            fetchPriority="high"
                          />
                        ) : (
                          <span className="shop-box-unit is-empty" />
                        )}
                        <span className="shop-box-loot-wrap">
                          <img
                            className="shop-box-loot"
                            src={lootArt}
                            alt=""
                            loading="eager"
                            decoding="async"
                          />
                        </span>
                      </span>
                      <strong className="shop-box-title">{box.title}</strong>
                      <span className="shop-box-rent">
                        {cardName} · {unitLevel} ур.
                        {alreadyOwn ? " · уже есть" : ""}
                      </span>
                      <span className="shop-box-loot-line inline-icos">
                        +{box.gold} <GameIcon name="gold" size={16} />{" "}
                        <span className="shop-box-dot">·</span> +{box.diamonds}{" "}
                        <GameIcon name="diamond" size={16} />
                      </span>
                      <em className="shop-box-price">₽{box.priceRub}</em>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section className="currency-panel exchange-panel">
            <h2 className="currency-heading">
              Обмен <GameIcon name="diamond" size={20} /> →{" "}
              <GameIcon name="gold" size={20} />
            </h2>
            <p className="hint">
              Курс:{" "}
              <strong className="inline-icos">
                1 <GameIcon name="diamond" size={14} /> = {GOLD_PER_DIAMOND}{" "}
                <GameIcon name="gold" size={14} />
              </strong>
              . Выбери сколько алмазов списать — хоть 5, хоть всё.
            </p>
            <div className="exchange-stepper" aria-label="Счётчик алмазов">
              <button
                type="button"
                className="ghost exchange-step"
                disabled={exchangeAmt <= 1}
                onClick={() => setExchangeAmt((n) => Math.max(1, n - 1))}
              >
                −
              </button>
              <label className="exchange-amount">
                <span className="sr-only">Алмазов к обмену</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, diaBalance)}
                  value={exchangeAmt}
                  onChange={(e) => {
                    const v = Math.floor(Number(e.target.value) || 0);
                    setExchangeAmt(
                      Math.min(Math.max(1, v), Math.max(1, diaBalance)),
                    );
                  }}
                />
                <span className="exchange-unit">
                  <GameIcon name="diamond" size={16} />
                </span>
              </label>
              <button
                type="button"
                className="ghost exchange-step"
                disabled={exchangeAmt >= diaBalance}
                onClick={() =>
                  setExchangeAmt((n) => Math.min(diaBalance, n + 1))
                }
              >
                +
              </button>
            </div>
            <div className="exchange-quick">
              {EXCHANGE_QUICK_AMOUNTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`chip ${exchangeAmt === n ? "on" : ""}`}
                  disabled={diaBalance < n}
                  onClick={() => setExchangeAmt(n)}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                className={`chip ${exchangeAmt === diaBalance && diaBalance > 0 ? "on" : ""}`}
                disabled={diaBalance < 1}
                onClick={() => setExchangeAmt(diaBalance)}
              >
                Всё ({diaBalance})
              </button>
            </div>
            <p className="exchange-preview">
              Отдаёшь{" "}
              <strong className="inline-icos">
                {exchangeAmt} <GameIcon name="diamond" size={14} />
              </strong>{" "}
              → получишь{" "}
              <strong className="inline-icos">
                {goldForDiamonds(exchangeAmt)} <GameIcon name="gold" size={14} />
              </strong>
            </p>
            <button
              type="button"
              className="primary large exchange-confirm"
              disabled={diaBalance < 1 || exchangeAmt > diaBalance}
              onClick={() => {
                if (diaBalance < exchangeAmt) {
                  say(`Нужно ${diamondText(exchangeAmt)}`);
                  return;
                }
                const gained = goldForDiamonds(exchangeAmt);
                if (authToken) {
                  void apiShopExchange(authToken, exchangeAmt)
                    .then(({ user, goldGain }) => {
                      if (!user.owned) {
                        say("Сервер не вернул сейв");
                        return;
                      }
                      const next = applyShopOwned(user.owned, shopOwnedRef.current);
                      commitShopOwned(next);
                      say(
                        `Обмен: −${diamondText(exchangeAmt)} → +${goldText(goldGain ?? gained)}`,
                      );
                      setExchangeAmt(1);
                    })
                    .catch((e) => {
                      say(e instanceof Error ? e.message : "Обмен не прошёл");
                    });
                  return;
                }
                const next = exchangeDiamondsAmount(owned, exchangeAmt);
                if (next === owned) {
                  say(`Нужно ${diamondText(exchangeAmt)}`);
                  return;
                }
                onChange(next);
                say(`Обмен: −${diamondText(exchangeAmt)} → +${goldText(gained)}`);
                setExchangeAmt(1);
              }}
            >
              Обменять
            </button>
          </section>

          <section className="currency-panel">
            <h2 className="currency-heading">
              Купить <GameIcon name="diamond" size={20} />
            </h2>
            <p className="hint">
              Оплата через ЮKassa (карта / СБП). После оплаты алмазы
              появятся на аккаунте — обнови магазин или зайди снова.
              Оплачивая, вы принимаете{" "}
              <a
                href={USER_AGREEMENT_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                пользовательское соглашение
              </a>{" "}
              (лицензия на ресурс, возврат после зачисления — по правилам
              соглашения).
            </p>
            <div className="pack-grid">
              {DIAMOND_PACKS.map((pack) => {
                const rub = Math.floor(
                  Number(String(pack.priceLabel).replace(/[^\d]/g, "")) || 0,
                );
                const lootArt = shopLootArtUrl(shopLootTierByRub(rub));
                return (
                  <button
                    key={pack.id}
                    type="button"
                    className="pack-card"
                    disabled={!!payBusy}
                    onClick={() => {
                      if (!authToken) {
                        say("Нужен вход в аккаунт, чтобы купить алмазы");
                        return;
                      }
                      const ok = window.confirm(
                        `Купить «${pack.title}»?\n\n${diamondText(pack.diamonds)} за ${pack.priceLabel}\n\nОткроется ЮKassa. Оплата = согласие с пользовательским соглашением; после зачисления алмазов возврат по общему правилу не производится.`,
                      );
                      if (!ok) return;
                      setPayBusy(pack.id);
                      say("Открываем ЮKassa… подожди до минуты, не жми снова");
                      void apiCreatePayment(authToken, pack.id)
                        .then((res) => {
                          try {
                            sessionStorage.setItem(
                              "orakul_pending_order",
                              res.orderId,
                            );
                          } catch {
                            /* ignore */
                          }
                          say("Переходим на оплату…");
                          window.location.assign(res.confirmationUrl);
                        })
                        .catch((e) => {
                          say(
                            e instanceof Error
                              ? e.message
                              : "Не удалось создать оплату — нажми ещё раз",
                          );
                          setPayBusy(null);
                        });
                    }}
                  >
                    <img
                      className="pack-loot-art"
                      src={lootArt}
                      alt=""
                      loading="lazy"
                    />
                    <strong>{pack.title}</strong>
                    <span className="pack-amount inline-icos">
                      <GameIcon name="diamond" size={16} /> {pack.diamonds}
                    </span>
                    <span className="pack-price">
                      {payBusy === pack.id ? "…" : pack.priceLabel}
                    </span>
                    <span className="pack-note">{pack.note}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Запас под плавающую кнопку — нижние покупки не перекрываются. */}
      <div className="shop-sticky-spacer" aria-hidden />

      {/* Всегда под пальцем: не надо листать наверх к «← Меню». */}
      <div className="shop-sticky-back" role="navigation" aria-label="Назад">
        <button type="button" className="shop-sticky-back-btn" onClick={onBack}>
          ← Меню
        </button>
      </div>
    </div>
  );
}
