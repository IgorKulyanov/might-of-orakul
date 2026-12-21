import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { SCHOOL_LABEL } from "../game/cards";
import {
  WAR_ACTION_DIAMOND_COST,
  WAR_ACTION_MAX,
  WAR_ACTION_REGEN_MS,
  WAR_FACTION_COLOR,
  WAR_LOD_FAR,
  WAR_LOD_NEAR,
  WAR_MAP_ASPECT,
  WAR_MAP_BG,
  WAR_NODE_ICON,
  WAR_SECTOR_LABEL,
  WAR_ZOOM_MAX,
  WAR_ZOOM_MIN,
  WAR_ZOOM_MIN_PLACE,
  warGarrisonCap,
} from "../game/factionWarConfig";
import { MAP_NODES, type WarMapNode } from "../game/mapNodes";
import {
  canAttackFromYourPost,
  emptyWarState,
  resolvedNode,
  savePlaceOverrides,
  tickActions,
  warStateFromServer,
  type FactionWarState,
  type WarGarrisonMember,
} from "../game/factionWarState";
import {
  apiWarAttack,
  apiWarBuyAction,
  apiWarChallengeRespond,
  apiWarChallenges,
  apiWarJoin,
  apiWarLeave,
  apiWarMap,
  type WarAttackResponse,
} from "../game/warApi";
import { activeHeroId } from "../game/owned";
import { getHero } from "../game/heroes";
import type { Faction, OwnedState } from "../game/types";
import { useAdminDebugSession } from "../game/useAdminDebugSession";
import { GameIcon, SchoolBadge } from "./GameIcon";

type Props = {
  owned: OwnedState;
  displayName?: string;
  authToken: string | null;
  onBack: () => void;
  onBuyActionDiamonds?: (diamonds: number) => void;
  onStartBattle?: (payload: WarAttackResponse) => void;
  /** Защитник принял живой бой — код комнаты PvP. */
  onAcceptLive?: (payload: {
    battleId: string;
    pvpCode: string;
  }) => void;
};

type Cam = { x: number; y: number; scale: number };

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

/** Карта закрывает окно целиком: края не открывают пустой фон. */
function coverSize(vw: number, vh: number) {
  let w = vw;
  let h = w / WAR_MAP_ASPECT;
  if (h < vh) {
    h = vh;
    w = h * WAR_MAP_ASPECT;
  }
  return { w, h };
}

/** Вся карта видна целиком — только для админской расстановки точек. */
function containSize(vw: number, vh: number) {
  let w = vw;
  let h = w / WAR_MAP_ASPECT;
  if (h > vh) {
    h = vh;
    w = h * WAR_MAP_ASPECT;
  }
  return { w, h };
}

function factionColor(f: Faction | null | undefined): string {
  if (!f) return WAR_FACTION_COLOR.neutral;
  return WAR_FACTION_COLOR[f] ?? WAR_FACTION_COLOR.neutral;
}

function fmtMs(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}ч ${m}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function FactionWarMap({
  owned,
  displayName: _displayName = "Оракул",
  authToken,
  onBack,
  onBuyActionDiamonds,
  onStartBattle,
  onAcceptLive,
}: Props) {
  void _displayName;
  const adminDebug = useAdminDebugSession();
  const warToolsOn = adminDebug.active;
  const faction = (owned.homeFaction ??
    getHero(activeHeroId(owned)).faction) as Faction;
  const [war, setWar] = useState<FactionWarState>(() => emptyWarState());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [incoming, setIncoming] = useState<
    Array<{
      battleId: string;
      nodeId: string;
      nodeName: string;
      attackerName: string;
      challengeExpiresAt: number;
    }>
  >([]);
  /** LOD/React — только после жеста, не на каждом кадре pinch. */
  const [lodScale, setLodScale] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Режим ручной расстановки точек на карте. */
  const [placeMode, setPlaceMode] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!warToolsOn) {
      setPlaceMode(false);
      dragRef.current = null;
    }
  }, [warToolsOn]);

  const refreshMap = useCallback(async () => {
    if (!authToken) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const map = await apiWarMap(authToken);
      setWar((prev) => ({
        ...warStateFromServer(map),
        debugOverrides: prev.debugOverrides,
      }));
      setLoadError(null);
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : "Не удалось загрузить войну";
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    // Старый локальный сейв войны (до сервера) давал ложное «уже в гарнизоне».
    try {
      localStorage.removeItem("orakul-faction-war-v1");
    } catch {
      /* ignore */
    }
    void refreshMap();
  }, [refreshMap]);

  // Автоповтор — сеть/прокси иногда молчит, война на сервере жива.
  useEffect(() => {
    if (!loadError || loading || !authToken) return;
    const timer = window.setTimeout(() => {
      void refreshMap();
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [loadError, loading, authToken, refreshMap]);

  useEffect(() => {
    if (!authToken || placeMode) return;
    let dead = false;
    const pull = async () => {
      try {
        const res = await apiWarChallenges(authToken);
        if (!dead) setIncoming(res.challenges || []);
      } catch {
        /* сеть */
      }
    };
    void pull();
    const id = window.setInterval(pull, 2500);
    return () => {
      dead = true;
      window.clearInterval(id);
    };
  }, [authToken, placeMode]);

  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const camRef = useRef<Cam>({ x: 0, y: 0, scale: 1 });
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinch0 = useRef<{ dist: number; scale: number } | null>(null);
  const pan0 = useRef<{ x: number; y: number; camX: number; camY: number } | null>(
    null,
  );
  const moved = useRef(false);
  const rafPaint = useRef(0);
  /** Drag только с самой точки: замороженный rect плоскости + прямой DOM. */
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    left: number;
    top: number;
    w: number;
    h: number;
    el: HTMLElement;
    pctX: number;
    pctY: number;
  } | null>(null);
  const placeModeRef = useRef(placeMode);
  placeModeRef.current = placeMode;
  const nodesRef = useRef<WarMapNode[]>([]);
  const [viewBox, setViewBox] = useState({ w: 0, h: 0 });

  const baseSize = useCallback((vw: number, vh: number) => {
    if (placeModeRef.current) return containSize(vw, vh);
    return coverSize(vw, vh);
  }, []);

  const paintCam = useCallback(() => {
    const plane = planeRef.current;
    const vp = viewportRef.current;
    if (!plane || !vp) return;
    const vw = Math.max(1, vp.clientWidth);
    const vh = Math.max(1, vp.clientHeight);
    const { x, y, scale } = camRef.current;
    const base = baseSize(vw, vh);
    const pw = base.w * scale;
    const ph = base.h * scale;
    plane.style.width = `${pw}px`;
    plane.style.height = `${ph}px`;
    plane.style.left = `calc(50% + ${x}px)`;
    plane.style.top = `calc(50% + ${y}px)`;
    if (worldRef.current) worldRef.current.style.transform = "none";
  }, [baseSize]);

  const fitPlane = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    setViewBox({
      w: Math.max(1, el.clientWidth),
      h: Math.max(1, el.clientHeight),
    });
  }, []);

  useEffect(() => {
    fitPlane();
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", fitPlane);
      return () => window.removeEventListener("resize", fitPlane);
    }
    const ro = new ResizeObserver(() => fitPlane());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitPlane, placeMode]);

  const clampCam = useCallback((next: Cam): Cam => {
    const el = viewportRef.current;
    const zMin = placeModeRef.current ? WAR_ZOOM_MIN_PLACE : WAR_ZOOM_MIN;
    const scale = clamp(
      Number.isFinite(next.scale) ? next.scale : 1,
      zMin,
      WAR_ZOOM_MAX,
    );
    const x0 = Number.isFinite(next.x) ? next.x : 0;
    const y0 = Number.isFinite(next.y) ? next.y : 0;
    if (!el) return { x: x0, y: y0, scale };
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    const base = baseSize(w, h);
    const pw = base.w * scale;
    const ph = base.h * scale;
    if (placeModeRef.current) {
      const maxPanX = Math.max(0, (pw - w) / 2) + w * 0.08;
      const maxPanY = Math.max(0, (ph - h) / 2) + h * 0.08;
      return {
        scale,
        x: clamp(x0, -maxPanX, maxPanX),
        y: clamp(y0, -maxPanY, maxPanY),
      };
    }
    const maxPanX = Math.max(0, (pw - w) / 2);
    const maxPanY = Math.max(0, (ph - h) / 2);
    return {
      scale,
      x: clamp(x0, -maxPanX, maxPanX),
      y: clamp(y0, -maxPanY, maxPanY),
    };
  }, [baseSize]);

  const applyCam = useCallback(
    (next: Cam, syncLod = false) => {
      camRef.current = clampCam(next);
      if (rafPaint.current) cancelAnimationFrame(rafPaint.current);
      rafPaint.current = requestAnimationFrame(() => {
        rafPaint.current = 0;
        paintCam();
      });
      if (syncLod) setLodScale(camRef.current.scale);
    },
    [clampCam, paintCam],
  );

  useEffect(() => {
    applyCam(camRef.current, true);
  }, [applyCam, viewBox.w, viewBox.h, placeMode]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (dragRef.current) return;
      setNow(Date.now());
      setWar((s) => {
        const next = tickActions(s);
        return next === s ? s : next;
      });
    }, 1000);
    return () => {
      window.clearInterval(id);
      if (rafPaint.current) cancelAnimationFrame(rafPaint.current);
    };
  }, []);

  const nodes = useMemo(
    () => MAP_NODES.map((n) => resolvedNode(n, war)),
    [war],
  );
  nodesRef.current = nodes;
  const nodeById = useMemo(() => {
    const m = new Map<string, WarMapNode>();
    for (const n of nodes) m.set(n.id, n);
    return m;
  }, [nodes]);

  const pctFromDrag = (clientX: number, clientY: number) => {
    const d = dragRef.current;
    if (!d || d.w < 1 || d.h < 1) return null;
    const pctX = clamp(((clientX - d.left) / d.w) * 100, 0, 100);
    const pctY = clamp(((clientY - d.top) / d.h) * 100, 0, 100);
    if (!Number.isFinite(pctX) || !Number.isFinite(pctY)) return null;
    return { pctX, pctY };
  };

  const applyDragDom = (pctX: number, pctY: number) => {
    const d = dragRef.current;
    if (!d) return;
    d.pctX = pctX;
    d.pctY = pctY;
    d.el.style.left = `${pctX}%`;
    d.el.style.top = `${pctY}%`;
  };

  const selected = selectedId ? nodeById.get(selectedId) : null;
  const selectedState = selectedId ? war.nodes[selectedId] : null;
  const lodFar = lodScale < WAR_LOD_FAR;
  const lodNear = lodScale >= WAR_LOD_NEAR;

  const ownedN = useMemo(() => {
    let n = 0;
    for (const id of Object.keys(war.nodes)) {
      if (war.nodes[id]?.owner === faction) n += 1;
    }
    return n;
  }, [war, faction]);

  const regenLeftMs = useMemo(() => {
    if (war.actions >= WAR_ACTION_MAX) return 0;
    const passed = now - war.actionsUpdatedAt;
    return Math.max(0, WAR_ACTION_REGEN_MS - (passed % WAR_ACTION_REGEN_MS));
  }, [war, now]);

  const dailyLeftMs = Math.max(0, war.nextDailyAt - now);

  const zoomAt = useCallback(
    (clientX: number, clientY: number, nextScale: number, syncLod: boolean) => {
      const vp = viewportRef.current;
      const plane = planeRef.current;
      if (!vp || !plane) {
        applyCam({ ...camRef.current, scale: nextScale }, syncLod);
        return;
      }
      const vr = vp.getBoundingClientRect();
      const pr = plane.getBoundingClientRect();
      const px = pr.width > 1 ? (clientX - pr.left) / pr.width : 0.5;
      const py = pr.height > 1 ? (clientY - pr.top) / pr.height : 0.5;
      const zMin = placeModeRef.current ? WAR_ZOOM_MIN_PLACE : WAR_ZOOM_MIN;
      const scale = clamp(
        Number.isFinite(nextScale) ? nextScale : camRef.current.scale,
        zMin,
        WAR_ZOOM_MAX,
      );
      const base = baseSize(Math.max(1, vp.clientWidth), Math.max(1, vp.clientHeight));
      const pw = base.w * scale;
      const ph = base.h * scale;
      const x = clientX - vr.left - (vr.width - pw) / 2 - px * pw;
      const y = clientY - vr.top - (vr.height - ph) / 2 - py * ph;
      applyCam({ x, y, scale }, syncLod);
    },
    [applyCam, baseSize],
  );

  const placeNodeAt = useCallback((id: string, pctX: number, pctY: number) => {
    setWar((s) => {
      const debugOverrides = {
        ...(s.debugOverrides ?? {}),
        [id]: { x: +pctX.toFixed(2), y: +pctY.toFixed(2) },
      };
      savePlaceOverrides(debugOverrides);
      return { ...s, debugOverrides };
    });
  }, []);

  const onNodePointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    node: WarMapNode,
  ) => {
    if (!placeModeRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    const plane = planeRef.current;
    if (!plane) return;
    const rect = plane.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pan0.current = null;
    pinch0.current = null;
    moved.current = false;
    dragRef.current = {
      id: node.id,
      pointerId: e.pointerId,
      left: rect.left,
      top: rect.top,
      w: rect.width,
      h: rect.height,
      el: e.currentTarget,
      pctX: node.x,
      pctY: node.y,
    };
    e.currentTarget.classList.add("is-place-pick");
  };

  const onNodePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const pct = pctFromDrag(e.clientX, e.clientY);
    if (!pct) return;
    moved.current = true;
    applyDragDom(pct.pctX, pct.pctY);
  };

  const onNodePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const pct = pctFromDrag(e.clientX, e.clientY);
    const pctX = pct?.pctX ?? d.pctX;
    const pctY = pct?.pctY ?? d.pctY;
    d.el.classList.remove("is-place-pick");
    try {
      if (d.el.hasPointerCapture?.(e.pointerId)) {
        d.el.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
    dragRef.current = null;
    if (Number.isFinite(pctX) && Number.isFinite(pctY)) {
      // Сразу фиксируем в DOM, потом в state — без мигания/пропадания.
      d.el.style.left = `${pctX}%`;
      d.el.style.top = `${pctY}%`;
      placeNodeAt(d.id, pctX, pctY);
    }
    moved.current = true;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;

    if (pointers.current.size === 1) {
      pan0.current = {
        x: e.clientX,
        y: e.clientY,
        camX: camRef.current.x,
        camY: camRef.current.y,
      };
      pinch0.current = null;
    } else if (pointers.current.size >= 2) {
      const pts = [...pointers.current.values()];
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      pinch0.current = { dist, scale: camRef.current.scale };
      pan0.current = null;
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size >= 2 && pinch0.current) {
      const pts = [...pointers.current.values()];
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const nextScale = pinch0.current.scale * (dist / pinch0.current.dist);
      if (!Number.isFinite(nextScale)) return;
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, nextScale, false);
      moved.current = true;
      return;
    }
    if (pointers.current.size === 1 && pan0.current) {
      const dx = e.clientX - pan0.current.x;
      const dy = e.clientY - pan0.current.y;
      if (Math.hypot(dx, dy) > 6) moved.current = true;
      applyCam(
        {
          scale: camRef.current.scale,
          x: pan0.current.camX + dx,
          y: pan0.current.camY + dy,
        },
        false,
      );
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    pointers.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* ignore */
    }
    if (pointers.current.size < 2) pinch0.current = null;
    if (pointers.current.size === 1) {
      const only = [...pointers.current.values()][0];
      if (only) {
        pan0.current = {
          x: only.x,
          y: only.y,
          camX: camRef.current.x,
          camY: camRef.current.y,
        };
      }
    }
    if (pointers.current.size === 0) {
      pan0.current = null;
      setLodScale(camRef.current.scale);
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    zoomAt(e.clientX, e.clientY, camRef.current.scale * factor, true);
  };

  const onMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (moved.current || placeMode || dragRef.current) return;
    const plane = planeRef.current;
    if (!plane) return;
    const rect = plane.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best: WarMapNode | null = null;
    let bestD = 1e9;
    for (const n of nodesRef.current) {
      const nx = (n.x / 100) * rect.width;
      const ny = (n.y / 100) * rect.height;
      const d = Math.hypot(nx - mx, ny - my);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    const hitR = lodFar ? 34 : 28;
    if (best && bestD <= hitR) setSelectedId(best.id);
    else setSelectedId(null);
  };

  const joinGarrison = async () => {
    if (!selected || !selectedState || !authToken || busyAction) return;
    if (selectedState.owner !== faction) return;
    const cap = warGarrisonCap(selected.kind);
    const players = selectedState.garrison.filter((g) => g.kind === "player")
      .length;
    if (Number.isFinite(cap) && players >= cap) {
      window.alert(`Гарнизон полон (${cap}).`);
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiWarJoin(authToken, selected.id);
      setWar((prev) => ({
        ...warStateFromServer(res.map),
        debugOverrides: prev.debugOverrides,
      }));
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Не удалось войти");
    } finally {
      setBusyAction(false);
    }
  };

  const leaveGarrison = async () => {
    if (!authToken || busyAction) return;
    const nodeId = selected?.id || war.yourNodeId;
    if (!nodeId) return;
    setBusyAction(true);
    try {
      const res = await apiWarLeave(authToken, nodeId);
      setWar((prev) => ({
        ...warStateFromServer(res.map),
        debugOverrides: prev.debugOverrides,
      }));
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Не удалось выйти");
    } finally {
      setBusyAction(false);
    }
  };

  const fight = async (defender: WarGarrisonMember) => {
    if (!selected || !selectedState || !authToken || busyAction) return;
    if (!war.yourNodeId) {
      window.alert(
        "Сначала встань на свою точку рядом с целью. Один слот: либо защита, либо удар оттуда.",
      );
      return;
    }
    if (!canAttackFromYourPost(war, selected.id, faction)) {
      window.alert(
        "Бить можно только соседа своей точки, где ты стоишь. Перейди на соседнюю свою — потом атакуй.",
      );
      return;
    }
    if (defender.locked) {
      window.alert("Этот защитник уже в бою.");
      return;
    }
    if (war.actions < 1) {
      window.alert("Нет ходов. Подожди реген или купи заряд алмазами.");
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiWarAttack(authToken, selected.id, defender.id);
      setWar((prev) => ({
        ...prev,
        actions: res.actions,
        actionsUpdatedAt: res.actionsUpdatedAt,
      }));
      onStartBattle?.(res);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Атака не удалась");
      void refreshMap();
    } finally {
      setBusyAction(false);
    }
  };

  const exportPlaces = () => {
    const payload = nodes.map((n) => ({
      id: n.id,
      name: n.name,
      x: n.x,
      y: n.y,
      sector: n.sector,
      kind: n.kind,
    }));
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
    window.alert("Координаты скопированы. Скинь мне JSON — вшью в код.");
  };

  const resetPlaces = () => {
    if (!window.confirm("Сбросить все ручные точки к черновику?")) return;
    dragRef.current = null;
    savePlaceOverrides({});
    setWar((s) => ({ ...s, debugOverrides: {} }));
  };

  const respondChallenge = async (battleId: string, accept: boolean) => {
    if (!authToken || busyAction) return;
    setBusyAction(true);
    try {
      const res = await apiWarChallengeRespond(authToken, battleId, accept);
      setIncoming((list) => list.filter((c) => c.battleId !== battleId));
      if (accept && res.pvpCode) {
        onAcceptLive?.({ battleId, pvpCode: res.pvpCode });
      }
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Не удалось ответить");
    } finally {
      setBusyAction(false);
    }
  };

  const buyAction = async () => {
    if (!authToken || busyAction) return;
    setBusyAction(true);
    try {
      const res = await apiWarBuyAction(authToken);
      onBuyActionDiamonds?.(res.diamonds);
      setWar((prev) => ({
        ...warStateFromServer(res.map),
        debugOverrides: prev.debugOverrides,
      }));
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Не удалось купить ход");
    } finally {
      setBusyAction(false);
    }
  };

  const capLabel = (kind: WarMapNode["kind"]) => {
    const c = warGarrisonCap(kind);
    return Number.isFinite(c) ? String(c) : "∞";
  };

  const iAmHere = !!selected && war.yourNodeId === selected.id;
  const myPostName = war.yourNodeId
    ? nodeById.get(war.yourNodeId)?.name || war.yourNodeId
    : null;
  const canStrikeSelected =
    !!selected && canAttackFromYourPost(war, selected.id, faction);
  return (
    <div
      className={`faction-war-screen${placeMode ? " is-placing" : ""}`}
    >
      <header className="faction-war-top">
        <button type="button" className="ghost" onClick={onBack}>
          ← Меню
        </button>
        <div className="faction-war-top-mid">
          <SchoolBadge school={faction} size={18} hideLabel />
          <span className="faction-war-count">{ownedN}/51</span>
          <span
            className="faction-war-post"
            title="Один слот: стоишь здесь или бьёшь соседа отсюда"
          >
            {myPostName ? `Стою: ${myPostName}` : "Вне точки"}
          </span>
          <span className="faction-war-gold">
            <GameIcon name="gold" size={14} /> {owned.gold ?? 0}
          </span>
          <span className="faction-war-daily" title="До суточной выплаты">
            ⏳ {fmtMs(dailyLeftMs)}
          </span>
        </div>
        <div className="faction-war-actions" title="Заряды атаки">
          <span>
            ⚔ {war.actions}/{WAR_ACTION_MAX}
          </span>
          {war.actions < WAR_ACTION_MAX ? (
            <span className="faction-war-regen">{fmtMs(regenLeftMs)}</span>
          ) : null}
        </div>
      </header>

      <div
        className="faction-war-viewport"
        ref={viewportRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onClick={onMapClick}
      >
        <div className="faction-war-world" ref={worldRef}>
          <div
            className="faction-war-plane"
            ref={planeRef}
          >
            <img
              className="faction-war-bg"
              src={WAR_MAP_BG}
              alt=""
              draggable={false}
            />

            {nodes.map((n) => {
              const st = war.nodes[n.id];
              const owner = st?.owner ?? n.homeFaction;
              const color = factionColor(owner);
              const isSel = selectedId === n.id;
              const front = canAttackFromYourPost(war, n.id, faction);
              const gCount = st?.garrison?.length ?? 0;
              // Во время drag не даём React перебить left/top из state.
              const liveDrag = dragRef.current?.id === n.id;
              return (
                <div
                  key={n.id}
                  className={[
                    "faction-war-node",
                    `is-${n.kind}`,
                    placeMode ? "is-placing" : "",
                    !placeMode && lodFar ? "is-far" : "",
                    !placeMode && lodNear ? "is-near" : "",
                    isSel ? "is-selected" : "",
                    front && !placeMode ? "is-front" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={
                    liveDrag
                      ? {
                          ["--node" as string]: color,
                          cursor: "grabbing",
                        }
                      : {
                          left: `${n.x}%`,
                          top: `${n.y}%`,
                          ["--node" as string]: color,
                          cursor: placeMode ? "grab" : undefined,
                        }
                  }
                  title={placeMode ? n.name : undefined}
                  onPointerDown={
                    placeMode ? (ev) => onNodePointerDown(ev, n) : undefined
                  }
                  onPointerMove={placeMode ? onNodePointerMove : undefined}
                  onPointerUp={placeMode ? onNodePointerUp : undefined}
                  onPointerCancel={placeMode ? onNodePointerUp : undefined}
                >
                  <img
                    className="faction-war-node-icon"
                    src={WAR_NODE_ICON[n.kind] ?? WAR_NODE_ICON.outpost}
                    alt=""
                    draggable={false}
                  />
                  <span className="faction-war-node-ring" aria-hidden />
                  {!placeMode ? (
                    <span className="faction-war-node-badge">{gCount}</span>
                  ) : null}
                  {!placeMode ? (
                    <span className="faction-war-node-name">{n.name}</span>
                  ) : (
                    <span className="faction-war-node-name">{n.name}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="faction-war-fab-col">
        {warToolsOn ? (
          <button
            type="button"
            className={`faction-war-fab ghost ${placeMode ? "on" : ""}`}
            onClick={() => {
              setPlaceMode((v) => {
                const next = !v;
                if (!next) {
                  dragRef.current = null;
                } else {
                  setSelectedId(null);
                  applyCam({ x: 0, y: 0, scale: 1 }, true);
                }
                return next;
              });
            }}
          >
            {placeMode ? "Готово" : "Точки"}
          </button>
        ) : null}
        {warToolsOn && placeMode ? (
          <>
            <button
              type="button"
              className="faction-war-fab ghost"
              onClick={() => {
                const scale = Math.max(camRef.current.scale, 1.35);
                const vp = viewportRef.current;
                const base = baseSize(
                  Math.max(1, vp?.clientWidth || 400),
                  Math.max(1, vp?.clientHeight || 400),
                );
                applyCam({ x: 0, y: (0.5 - 0.92) * base.h * scale, scale }, true);
              }}
            >
              К низу
            </button>
            <button
              type="button"
              className="faction-war-fab ghost"
              onClick={() => {
                const scale = Math.max(camRef.current.scale, 1.35);
                const vp = viewportRef.current;
                const base = baseSize(
                  Math.max(1, vp?.clientWidth || 400),
                  Math.max(1, vp?.clientHeight || 400),
                );
                applyCam({ x: 0, y: (0.5 - 0.08) * base.h * scale, scale }, true);
              }}
            >
              К верху
            </button>
            <button
              type="button"
              className="faction-war-fab ghost"
              onClick={exportPlaces}
            >
              Копировать
            </button>
            <button
              type="button"
              className="faction-war-fab ghost"
              onClick={resetPlaces}
            >
              Сброс
            </button>
          </>
        ) : null}
        {!placeMode && war.actions < WAR_ACTION_MAX && authToken ? (
          <button
            type="button"
            className="faction-war-fab"
            disabled={busyAction}
            onClick={() => void buyAction()}
          >
            +1 ход · {WAR_ACTION_DIAMOND_COST}💎
          </button>
        ) : null}
      </div>

      {loading ? (
        <p className="faction-war-place-hint" style={{ bottom: "1rem" }}>
          Загрузка карты войны…
        </p>
      ) : null}

      {!loading && loadError ? (
        <p className="faction-war-place-hint" style={{ bottom: "1rem" }}>
          {loadError}{" "}
          <button type="button" className="faction-war-fab ghost" onClick={() => void refreshMap()}>
            Ещё раз
          </button>
        </p>
      ) : null}

      {!placeMode && incoming.length > 0 ? (
        <div className="faction-war-challenge-banner">
          {incoming.map((c) => {
            const left = Math.max(
              0,
              Math.ceil((c.challengeExpiresAt - now) / 1000),
            );
            return (
              <div key={c.battleId} className="faction-war-challenge-row">
                <div>
                  <strong>Вас атакуют!</strong>
                  <span>
                    {c.attackerName} → «{c.nodeName}» · {left}с
                  </span>
                </div>
                <div className="faction-war-challenge-actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={busyAction || left <= 0}
                    onClick={() => void respondChallenge(c.battleId, true)}
                  >
                    Принять сам
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    disabled={busyAction}
                    onClick={() => void respondChallenge(c.battleId, false)}
                  >
                    Отказать (бот)
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {!placeMode && selected && selectedState ? (
        <div className="faction-war-sheet" role="dialog" aria-label={selected.name}>
          <div className="faction-war-sheet-head">
            <div>
              <strong>{selected.name}</strong>
              <div className="faction-war-sheet-sub">
                {WAR_SECTOR_LABEL[selected.sector]} ·{" "}
                {selectedState.owner
                  ? SCHOOL_LABEL[selectedState.owner]
                  : "Нейтрал"}{" "}
                · Защитников: {selectedState.garrison.length}/
                {capLabel(selected.kind)}
              </div>
            </div>
            <button
              type="button"
              className="ghost"
              onClick={() => setSelectedId(null)}
            >
              ✕
            </button>
          </div>

          {selectedState.owner === faction ? (
            iAmHere ? (
              <button
                type="button"
                className="primary large faction-war-sheet-main"
                disabled={busyAction}
                onClick={() => void leaveGarrison()}
              >
                Уйти с защиты
              </button>
            ) : (
              <button
                type="button"
                className="primary large faction-war-sheet-main"
                disabled={busyAction}
                onClick={() => void joinGarrison()}
              >
                {war.yourNodeId ? "Перейти сюда" : "Встать на защиту"}
              </button>
            )
          ) : canStrikeSelected ? (
            <button
              type="button"
              className="primary large faction-war-sheet-main"
              disabled={
                busyAction ||
                selectedState.garrison.length === 0 ||
                war.actions < 1
              }
              onClick={() => {
                const pool = selectedState.garrison.filter((g) => !g.locked);
                if (!pool.length) {
                  window.alert("Все защитники сейчас в бою.");
                  return;
                }
                const pick = pool[Math.floor(Math.random() * pool.length)]!;
                void fight(pick);
              }}
            >
              Атаковать отсюда
            </button>
          ) : (
            <p className="hint faction-war-sheet-main">
              {war.yourNodeId
                ? "Не сосед твоей точки. Перейди на свою рядом — потом бей."
                : "Сначала встань на свою точку рядом с целью."}
            </p>
          )}

          <div className="faction-war-sheet-list">
            {selectedState.garrison.length === 0 ? (
              <p className="hint">Гарнизон пуст.</p>
            ) : (
              selectedState.garrison.map((g) => (
                <div key={g.id} className="faction-war-defender">
                  <div>
                    <strong>{g.name}</strong>
                    <span>
                      {g.kind === "ai" ? "Страж" : "Игрок"} · ур. {g.power}
                      {g.locked ? " · в бою" : ""}
                    </span>
                  </div>
                  {selectedState.owner !== faction && canStrikeSelected ? (
                    <button
                      type="button"
                      className="primary"
                      disabled={busyAction || g.locked || war.actions < 1}
                      onClick={() => void fight(g)}
                    >
                      В бой
                    </button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
