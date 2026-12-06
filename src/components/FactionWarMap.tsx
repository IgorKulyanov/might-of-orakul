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
  WAR_SECTOR_LABEL,
  WAR_ZOOM_MAX,
  WAR_ZOOM_MIN,
  WAR_ZOOM_MIN_PLACE,
  warGarrisonCap,
} from "../game/factionWarConfig";
import { MAP_NODES, type WarMapNode } from "../game/mapNodes";
import {
  canAttackNode,
  frontNodeIds,
  loadWarState,
  resolvedNode,
  saveWarState,
  spendAction,
  tickActions,
  type FactionWarState,
  type WarGarrisonMember,
} from "../game/factionWarState";
import { activeHeroId, playerLevel } from "../game/owned";
import { getHero } from "../game/heroes";
import type { Faction, OwnedState } from "../game/types";
import { GameIcon, SchoolBadge } from "./GameIcon";

type Props = {
  owned: OwnedState;
  displayName?: string;
  onBack: () => void;
  onBuyAction?: () => void;
  onStartBattle?: (nodeId: string, defenderId: string) => void;
};

type Cam = { x: number; y: number; scale: number };

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

function factionColor(f: Faction | null | undefined): string {
  if (!f) return WAR_FACTION_COLOR.neutral;
  return WAR_FACTION_COLOR[f] ?? WAR_FACTION_COLOR.neutral;
}

function fmtMs(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function FactionWarMap({
  owned,
  displayName = "Оракул",
  onBack,
  onBuyAction,
  onStartBattle,
}: Props) {
  const faction = (owned.homeFaction ??
    getHero(activeHeroId(owned)).faction) as Faction;
  const [war, setWar] = useState<FactionWarState>(() => loadWarState());
  /** LOD/React — только после жеста, не на каждом кадре pinch. */
  const [lodScale, setLodScale] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Режим ручной расстановки точек на карте. */
  const [placeMode, setPlaceMode] = useState(false);
  const [placeListOpen, setPlaceListOpen] = useState(false);
  const [placePick, setPlacePick] = useState<string | null>(null);
  /** Живая позиция при drag (без сейва на каждый кадр). */
  const [dragLive, setDragLive] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const [now, setNow] = useState(Date.now());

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
  const dragRef = useRef<{ id: string; pointerId: number } | null>(null);
  const placeModeRef = useRef(placeMode);
  placeModeRef.current = placeMode;
  const nodesRef = useRef<WarMapNode[]>([]);
  const [planeBox, setPlaneBox] = useState({ w: 0, h: 0 });

  const paintCam = useCallback(() => {
    const el = worldRef.current;
    if (!el) return;
    const { x, y, scale } = camRef.current;
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
  }, []);

  const fitPlane = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const vw = Math.max(1, el.clientWidth);
    const vh = Math.max(1, el.clientHeight);
    let w = vw;
    let h = w / WAR_MAP_ASPECT;
    if (h > vh) {
      h = vh;
      w = h * WAR_MAP_ASPECT;
    }
    setPlaneBox({ w, h });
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
    const pw = Math.max(1, planeBox.w || w);
    const ph = Math.max(1, planeBox.h || h);
    if (placeModeRef.current) {
      // Можно утащить любой край плоскости в центр экрана (+ запас).
      const maxPanX = (pw * scale) / 2 + w * 0.2;
      const maxPanY = (ph * scale) / 2 + h * 0.35;
      return {
        scale,
        x: clamp(x0, -maxPanX, maxPanX),
        y: clamp(y0, -maxPanY, maxPanY),
      };
    }
    const maxPanX = ((scale - 1) * w) / 2 + w * 0.12;
    const maxPanY = ((scale - 1) * h) / 2 + h * 0.12;
    return {
      scale,
      x: clamp(x0, -maxPanX, maxPanX),
      y: clamp(y0, -maxPanY, maxPanY),
    };
  }, [planeBox.w, planeBox.h]);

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
    paintCam();
  }, [paintCam]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
      setWar((s) => {
        const next = tickActions(s);
        if (next === s) return s;
        saveWarState(next);
        return next;
      });
    }, 1000);
    return () => {
      window.clearInterval(id);
      if (rafPaint.current) cancelAnimationFrame(rafPaint.current);
    };
  }, []);

  const nodes = useMemo(() => {
    return MAP_NODES.map((n) => {
      const base = resolvedNode(n, war);
      if (dragLive && dragLive.id === base.id) {
        return { ...base, x: dragLive.x, y: dragLive.y };
      }
      return base;
    });
  }, [war, dragLive]);
  nodesRef.current = nodes;
  const nodeById = useMemo(() => {
    const m = new Map<string, WarMapNode>();
    for (const n of nodes) m.set(n.id, n);
    return m;
  }, [nodes]);

  /** Координаты относительно плоскости карты (учитывает зум через DOM rect). */
  const clientToPct = useCallback((clientX: number, clientY: number) => {
    const plane = planeRef.current;
    if (!plane) return null;
    const rect = plane.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    return {
      pctX: clamp((mx / rect.width) * 100, 0, 100),
      pctY: clamp((my / rect.height) * 100, 0, 100),
      mx,
      my,
      rect,
      cam: camRef.current,
    };
  }, []);

  const hitTestNode = useCallback(
    (clientX: number, clientY: number, hitPx: number) => {
      const info = clientToPct(clientX, clientY);
      if (!info) return null;
      const { mx, my, rect, cam } = info;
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
      const hitR = hitPx * Math.max(0.75, cam.scale);
      if (best && bestD <= hitR) return best;
      return null;
    },
    [clientToPct],
  );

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

  const focusNode = useCallback(
    (id: string) => {
      const n = nodeById.get(id);
      if (!n) return;
      const pw = Math.max(1, planeBox.w || viewportRef.current?.clientWidth || 1);
      const ph = Math.max(1, planeBox.h || viewportRef.current?.clientHeight || 1);
      const zMin = placeModeRef.current ? WAR_ZOOM_MIN_PLACE : WAR_ZOOM_MIN;
      const scale = clamp(
        Math.max(camRef.current.scale, placeModeRef.current ? 1 : 1.6),
        zMin,
        WAR_ZOOM_MAX,
      );
      const x = (0.5 - n.x / 100) * pw * scale;
      const y = (0.5 - n.y / 100) * ph * scale;
      applyCam({ x, y, scale }, true);
      if (!placeModeRef.current) setSelectedId(id);
    },
    [nodeById, applyCam, planeBox],
  );

  const goFront = () => {
    const front = frontNodeIds(war, faction);
    if (!front.length) {
      const home = nodes.find(
        (n) => n.homeFaction === faction && n.kind === "citadel",
      );
      if (home) focusNode(home.id);
      return;
    }
    focusNode(front[0]!);
  };

  const placeNodeAt = useCallback(
    (id: string, pctX: number, pctY: number) => {
      setWar((s) => {
        const next: FactionWarState = {
          ...s,
          debugOverrides: {
            ...(s.debugOverrides ?? {}),
            [id]: { x: +pctX.toFixed(2), y: +pctY.toFixed(2) },
          },
        };
        saveWarState(next);
        return next;
      });
    },
    [],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;

    if (placeModeRef.current && pointers.current.size === 1) {
      const hit = hitTestNode(e.clientX, e.clientY, 56);
      if (hit) {
        dragRef.current = { id: hit.id, pointerId: e.pointerId };
        setPlacePick(hit.id);
        setDragLive({ id: hit.id, x: hit.x, y: hit.y });
        setPlaceListOpen(false);
        pan0.current = null;
        pinch0.current = null;
        return;
      }
    }

    if (pointers.current.size === 1) {
      pan0.current = {
        x: e.clientX,
        y: e.clientY,
        camX: camRef.current.x,
        camY: camRef.current.y,
      };
      pinch0.current = null;
    } else if (pointers.current.size >= 2) {
      dragRef.current = null;
      setDragLive(null);
      const pts = [...pointers.current.values()];
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      pinch0.current = { dist, scale: camRef.current.scale };
      pan0.current = null;
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      const info = clientToPct(e.clientX, e.clientY);
      if (!info) return;
      moved.current = true;
      setDragLive({ id: drag.id, x: info.pctX, y: info.pctY });
      return;
    }

    if (pointers.current.size >= 2 && pinch0.current) {
      const pts = [...pointers.current.values()];
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const nextScale = pinch0.current.scale * (dist / pinch0.current.dist);
      if (!Number.isFinite(nextScale)) return;
      applyCam({ ...camRef.current, scale: nextScale }, false);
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

  const finishDrag = (pointerId: number, clientX: number, clientY: number) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== pointerId) return false;
    const info = clientToPct(clientX, clientY);
    dragRef.current = null;
    if (info) {
      placeNodeAt(drag.id, info.pctX, info.pctY);
    }
    setDragLive(null);
    setPlacePick(null);
    moved.current = true;
    return true;
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    finishDrag(e.pointerId, e.clientX, e.clientY);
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
    applyCam(
      { ...camRef.current, scale: camRef.current.scale * factor },
      true,
    );
  };

  const onMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (moved.current || placeMode) return;
    const hit = hitTestNode(e.clientX, e.clientY, lodFar ? 36 : 28);
    if (hit) focusNode(hit.id);
    else setSelectedId(null);
  };

  const joinGarrison = () => {
    if (!selected || !selectedState) return;
    if (selectedState.owner !== faction) return;
    const cap = warGarrisonCap(selected.kind);
    if (selectedState.garrison.length >= cap) {
      window.alert(`Гарнизон полон (${cap}).`);
      return;
    }
    const meId = `player_${owned.heroId ?? "you"}`;
    if (selectedState.garrison.some((g) => g.id === meId)) {
      window.alert("Ты уже в гарнизоне этой точки.");
      return;
    }
    const member: WarGarrisonMember = {
      id: meId,
      name: displayName,
      kind: "player",
      power: playerLevel(owned),
    };
    setWar((s) => {
      const cur = s.nodes[selected.id];
      if (!cur) return s;
      const next: FactionWarState = {
        ...s,
        nodes: {
          ...s.nodes,
          [selected.id]: {
            ...cur,
            garrison: [...cur.garrison, member],
          },
        },
      };
      saveWarState(next);
      return next;
    });
  };

  const fight = (defender: WarGarrisonMember) => {
    if (!selected || !selectedState) return;
    if (!canAttackNode(war, selected.id, faction)) {
      window.alert("Нет линии фронта — нужна соседняя своя точка.");
      return;
    }
    const spent = spendAction(war);
    if (!spent) {
      window.alert("Нет ходов. Подожди реген или купи заряд алмазами.");
      return;
    }
    const rest = selectedState.garrison.filter((g) => g.id !== defender.id);
    let nextNodes = { ...spent.nodes };
    if (rest.length === 0) {
      const meId = `player_${owned.heroId ?? "you"}`;
      nextNodes = {
        ...nextNodes,
        [selected.id]: {
          owner: faction,
          garrison: [
            {
              id: meId,
              name: displayName,
              kind: "player",
              power: playerLevel(owned),
            },
          ],
        },
      };
    } else {
      nextNodes = {
        ...nextNodes,
        [selected.id]: { ...selectedState, garrison: rest },
      };
    }
    const next = { ...spent, nodes: nextNodes };
    saveWarState(next);
    setWar(next);
    onStartBattle?.(selected.id, defender.id);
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
    setDragLive(null);
    setWar((s) => {
      const next = { ...s, debugOverrides: {} };
      saveWarState(next);
      return next;
    });
    setPlacePick(null);
  };
  const nodesBySector = useMemo(() => {
    const order = Object.keys(WAR_SECTOR_LABEL) as Array<
      keyof typeof WAR_SECTOR_LABEL
    >;
    return order.map((sector) => ({
      sector,
      label: WAR_SECTOR_LABEL[sector],
      list: nodes.filter((n) => n.sector === sector),
    }));
  }, [nodes]);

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
            style={
              planeBox.w > 0
                ? { width: planeBox.w, height: planeBox.h }
                : undefined
            }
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
              const front = canAttackNode(war, n.id, faction);
              const gCount = st?.garrison?.length ?? 0;
              return (
                <div
                  key={n.id}
                  className={[
                    "faction-war-node",
                    `is-${n.kind}`,
                    placeMode ? "is-placing" : "",
                    !placeMode && lodFar ? "is-far" : "",
                    placeMode || lodNear ? "is-near" : "",
                    isSel ? "is-selected" : "",
                    front && !placeMode ? "is-front" : "",
                    placePick === n.id || dragLive?.id === n.id
                      ? "is-place-pick"
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={{
                    left: `${n.x}%`,
                    top: `${n.y}%`,
                    ["--node" as string]: color,
                    cursor: placeMode ? "grab" : undefined,
                  }}
                  aria-hidden
                >
                  <span className="faction-war-node-dot" />
                  {!placeMode ? (
                    <span className="faction-war-node-badge">{gCount}</span>
                  ) : null}
                  <span className="faction-war-node-name">{n.name}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="faction-war-fab-col">
        {!placeMode ? (
          <button type="button" className="faction-war-fab" onClick={goFront}>
            На фронт
          </button>
        ) : null}
        <button
          type="button"
          className={`faction-war-fab ghost ${placeMode ? "on" : ""}`}
          onClick={() => {
            setPlaceMode((v) => {
              const next = !v;
              if (!next) {
                dragRef.current = null;
                setDragLive(null);
                setPlacePick(null);
                setPlaceListOpen(false);
              } else {
                setSelectedId(null);
                setPlaceListOpen(false);
                applyCam({ x: 0, y: 0, scale: 1 }, true);
              }
              return next;
            });
          }}
        >
          {placeMode ? "Готово" : "Точки"}
        </button>
        {placeMode ? (
          <>
            <button
              type="button"
              className={`faction-war-fab ghost ${placeListOpen ? "on" : ""}`}
              onClick={() => setPlaceListOpen((o) => !o)}
            >
              {placeListOpen ? "Скрыть список" : "Список"}
            </button>
            <button
              type="button"
              className="faction-war-fab ghost"
              onClick={() => {
                const scale = Math.max(camRef.current.scale, 1.35);
                const ph = Math.max(1, planeBox.h || 400);
                // Низ карты (~92%) в центр экрана.
                applyCam({ x: 0, y: (0.5 - 0.92) * ph * scale, scale }, true);
              }}
            >
              К низу
            </button>
            <button
              type="button"
              className="faction-war-fab ghost"
              onClick={() => {
                const scale = Math.max(camRef.current.scale, 1.35);
                const ph = Math.max(1, planeBox.h || 400);
                applyCam({ x: 0, y: (0.5 - 0.08) * ph * scale, scale }, true);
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
        {!placeMode && war.actions < WAR_ACTION_MAX && onBuyAction ? (
          <button
            type="button"
            className="faction-war-fab"
            onClick={() => {
              onBuyAction();
              setWar(tickActions(loadWarState()));
            }}
          >
            +1 ход · {WAR_ACTION_DIAMOND_COST}💎
          </button>
        ) : null}
      </div>

      {placeMode ? (
        <div
          className={`faction-war-place-panel${placeListOpen ? " is-open" : ""}${dragLive ? " is-dragging" : ""}`}
        >
          <p className="faction-war-place-hint">
            {dragLive
              ? "Отпусти — точка встанет здесь"
              : "Тащи кружки. Низ карты: кнопка «К низу» или сдвинь карту вверх. Список — по кнопке."}
          </p>
          {placeListOpen && !dragLive ? (
            <div className="faction-war-place-list">
              {nodesBySector.map(({ sector, label, list }) => (
                <div key={sector} className="faction-war-place-sector">
                  <div className="faction-war-place-sector-title">{label}</div>
                  <div className="faction-war-place-sector-row">
                    {list.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        className={`faction-war-place-chip ${placePick === n.id || dragLive?.id === n.id ? "on" : ""}`}
                        onClick={() => {
                          setPlacePick(n.id);
                          focusNode(n.id);
                          setPlaceListOpen(false);
                        }}
                      >
                        {n.name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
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
                {warGarrisonCap(selected.kind)}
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
            <button
              type="button"
              className="primary large faction-war-sheet-main"
              onClick={joinGarrison}
            >
              Встать на защиту
            </button>
          ) : (
            <button
              type="button"
              className="primary large faction-war-sheet-main"
              disabled={
                !canAttackNode(war, selected.id, faction) ||
                selectedState.garrison.length === 0 ||
                war.actions < 1
              }
              onClick={() => {
                const pool = selectedState.garrison;
                if (!pool.length) return;
                const pick = pool[Math.floor(Math.random() * pool.length)]!;
                fight(pick);
              }}
            >
              Быстрый бой
            </button>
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
                      {g.kind === "ai" ? "ИИ" : "Игрок"} · сила {g.power}
                    </span>
                  </div>
                  {selectedState.owner !== faction ? (
                    <button
                      type="button"
                      className="primary"
                      disabled={
                        !canAttackNode(war, selected.id, faction) ||
                        war.actions < 1
                      }
                      onClick={() => fight(g)}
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
