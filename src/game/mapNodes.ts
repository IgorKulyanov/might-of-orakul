/**
 * 51 узел Войны фракций.
 * Координаты в % от фона карты (0..100). Черновик — добиваем Debug-кликом.
 */
import {
  WAR_SECTOR_FACTION,
  type WarSectorId,
} from "./factionWarConfig";
import type { Faction } from "./types";

export type WarNodeKind = "citadel" | "outpost" | "center";

export type WarMapNode = {
  id: string;
  name: string;
  /** % по ширине карты */
  x: number;
  /** % по высоте карты */
  y: number;
  sector: WarSectorId;
  /** Стартовый владелец; center = null (нейтрал). */
  homeFaction: Faction | null;
  kind: WarNodeKind;
  connections: string[];
};

type Seed = {
  id: string;
  name: string;
  x: number;
  y: number;
  sector: WarSectorId;
  kind: WarNodeKind;
};

/** Позиции с ручной расстановки (JSON с клиента). sw5 был 0,0 — поправлен. */
const SEEDS: Seed[] = [
  // —— Север · Смерть (снег) ——
  { id: "n_citadel", name: "Цитадель Могильного Льда", x: 50, y: 6, sector: "north", kind: "citadel" },
  { id: "n1", name: "Северный перевал", x: 34, y: 10, sector: "north", kind: "outpost" },
  { id: "n2", name: "Ледник", x: 66, y: 10, sector: "north", kind: "outpost" },
  { id: "n3", name: "Снежный дозор", x: 20, y: 16, sector: "north", kind: "outpost" },
  { id: "n4", name: "Хребет", x: 80, y: 16, sector: "north", kind: "outpost" },
  { id: "n5", name: "Белый тракт", x: 41.71, y: 16.64, sector: "north", kind: "outpost" },
  { id: "n6", name: "Морозный клин", x: 52.02, y: 22.56, sector: "north", kind: "outpost" },
  { id: "n7", name: "Северные врата", x: 41.26, y: 29.88, sector: "north", kind: "outpost" },
  { id: "n8", name: "Южный склон", x: 58.96, y: 29.88, sector: "north", kind: "outpost" },

  // —— Запад · Природа (лес) ——
  { id: "w_citadel", name: "Цитадель Чащи", x: 8, y: 40, sector: "west", kind: "citadel" },
  { id: "w1", name: "Зелёный дозор", x: 13.92, y: 24.83, sector: "west", kind: "outpost" },
  { id: "w2", name: "Корни", x: 11.23, y: 53.21, sector: "west", kind: "outpost" },
  { id: "w3", name: "Чащоба", x: 17.28, y: 34.92, sector: "west", kind: "outpost" },
  { id: "w4", name: "Западный тракт", x: 19.97, y: 46.78, sector: "west", kind: "outpost" },
  { id: "w5", name: "Опушка", x: 27.37, y: 28.49, sector: "west", kind: "outpost" },
  { id: "w6", name: "Грибной круг", x: 32.07, y: 34.67, sector: "west", kind: "outpost" },
  { id: "w7", name: "Лесные врата", x: 33.86, y: 52.08, sector: "west", kind: "outpost" },
  { id: "w8", name: "Тропа к центру", x: 31.4, y: 42.74, sector: "west", kind: "outpost" },

  // —— Восток · Ад (вулкан) ——
  { id: "e_citadel", name: "Цитадель Пепла", x: 92, y: 40, sector: "east", kind: "citadel" },
  { id: "e1", name: "Жаркий дозор", x: 86.53, y: 31.39, sector: "east", kind: "outpost" },
  { id: "e2", name: "Лавовый клин", x: 76.67, y: 35.55, sector: "east", kind: "outpost" },
  { id: "e3", name: "Угольный тракт", x: 90.56, y: 53.71, sector: "east", kind: "outpost" },
  { id: "e4", name: "Восточный хребет", x: 78.91, y: 45.26, sector: "east", kind: "outpost" },
  { id: "e5", name: "Дымный перевал", x: 71.74, y: 24.2, sector: "east", kind: "outpost" },
  { id: "e6", name: "Кратерный край", x: 78.91, y: 57.5, sector: "east", kind: "outpost" },
  { id: "e7", name: "Адские врата", x: 65.01, y: 53.97, sector: "east", kind: "outpost" },
  { id: "e8", name: "Тропа к центру", x: 67.03, y: 38.96, sector: "east", kind: "outpost" },

  // —— ЮЗ · Вода (болото) ——
  { id: "sw_citadel", name: "Цитадель Тумана", x: 13.02, y: 80.7, sector: "southwest", kind: "citadel" },
  { id: "sw1", name: "Топь", x: 10, y: 68, sector: "southwest", kind: "outpost" },
  { id: "sw2", name: "Камыши", x: 24, y: 72, sector: "southwest", kind: "outpost" },
  { id: "sw3", name: "Иловый брод", x: 42.83, y: 78.56, sector: "southwest", kind: "outpost" },
  { id: "sw4", name: "Южный залив", x: 23.33, y: 87.89, sector: "southwest", kind: "outpost" },
  { id: "sw5", name: "Мокрый тракт", x: 30.5, y: 79.5, sector: "southwest", kind: "outpost" },
  { id: "sw6", name: "Туманный дозор", x: 36.11, y: 89.03, sector: "southwest", kind: "outpost" },
  { id: "sw7", name: "Водяные врата", x: 45.52, y: 69.23, sector: "southwest", kind: "outpost" },
  { id: "sw8", name: "Тропа к центру", x: 32.52, y: 63.68, sector: "southwest", kind: "outpost" },

  // —— ЮВ · Жизнь (пустыня / каньон) ——
  { id: "se_citadel", name: "Цитадель Солнца", x: 89.67, y: 74.78, sector: "southeast", kind: "citadel" },
  { id: "se1", name: "Каньон", x: 80.03, y: 66.33, sector: "southeast", kind: "outpost" },
  { id: "se2", name: "Солнечный дозор", x: 91.23, y: 62.67, sector: "southeast", kind: "outpost" },
  { id: "se3", name: "Сухой брод", x: 73.53, y: 76.54, sector: "southeast", kind: "outpost" },
  { id: "se4", name: "Южные скалы", x: 87.2, y: 85.37, sector: "southeast", kind: "outpost" },
  { id: "se5", name: "Золотой тракт", x: 57.62, y: 74.15, sector: "southeast", kind: "outpost" },
  { id: "se6", name: "Оазис света", x: 57.84, y: 83.35, sector: "southeast", kind: "outpost" },
  { id: "se7", name: "Врата зари", x: 62.1, y: 64.69, sector: "southeast", kind: "outpost" },
  { id: "se8", name: "Тропа к центру", x: 71.51, y: 61.41, sector: "southeast", kind: "outpost" },

  // —— Центр · спорный ——
  { id: "c1", name: "Северное кольцо", x: 50, y: 36, sector: "center", kind: "center" },
  { id: "c2", name: "Западное кольцо", x: 38, y: 46, sector: "center", kind: "center" },
  { id: "c3", name: "Восточное кольцо", x: 62, y: 46, sector: "center", kind: "center" },
  { id: "c4", name: "Сердце котловины", x: 50, y: 50, sector: "center", kind: "center" },
  { id: "c5", name: "Юго-запад кольца", x: 40, y: 60, sector: "center", kind: "center" },
  { id: "c6", name: "Юго-восток кольца", x: 60, y: 60, sector: "center", kind: "center" },
];

/** Ручные рёбра графа (черновик фронта). */
const EDGES: Array<[string, string]> = [
  // north
  ["n_citadel", "n1"], ["n_citadel", "n2"], ["n1", "n3"], ["n2", "n4"],
  ["n1", "n5"], ["n2", "n6"], ["n5", "n6"], ["n5", "n7"], ["n6", "n8"],
  ["n3", "n7"], ["n4", "n8"], ["n7", "c1"], ["n8", "c1"],
  // west
  ["w_citadel", "w1"], ["w_citadel", "w2"], ["w_citadel", "w3"],
  ["w1", "w5"], ["w2", "w4"], ["w3", "w6"], ["w4", "w8"], ["w5", "w4"],
  ["w6", "w7"], ["w7", "w8"], ["w8", "c2"], ["w5", "n3"], ["w7", "sw7"],
  // east
  ["e_citadel", "e1"], ["e_citadel", "e2"], ["e_citadel", "e3"],
  ["e1", "e5"], ["e2", "e4"], ["e3", "e6"], ["e4", "e8"], ["e5", "e4"],
  ["e6", "e7"], ["e7", "e8"], ["e8", "c3"], ["e5", "n4"], ["e7", "se7"],
  // southwest
  ["sw_citadel", "sw1"], ["sw_citadel", "sw2"], ["sw_citadel", "sw4"],
  ["sw1", "sw2"], ["sw2", "sw3"], ["sw3", "sw5"], ["sw4", "sw6"],
  ["sw5", "sw7"], ["sw6", "sw3"], ["sw7", "sw8"], ["sw8", "c5"],
  // southeast
  ["se_citadel", "se2"], ["se_citadel", "se3"], ["se_citadel", "se4"],
  ["se1", "se2"], ["se1", "se5"], ["se3", "se5"], ["se3", "se6"],
  ["se5", "se7"], ["se7", "se8"], ["se6", "se4"], ["se8", "c6"],
  // center ring
  ["c1", "c2"], ["c1", "c3"], ["c2", "c4"], ["c3", "c4"],
  ["c4", "c5"], ["c4", "c6"], ["c2", "c5"], ["c3", "c6"], ["c5", "c6"],
];

function homeFor(sector: WarSectorId): Faction | null {
  if (sector === "center") return null;
  return WAR_SECTOR_FACTION[sector];
}

function buildNodes(): WarMapNode[] {
  const byId = new Map<string, WarMapNode>();
  for (const s of SEEDS) {
    byId.set(s.id, {
      id: s.id,
      name: s.name,
      x: s.x,
      y: s.y,
      sector: s.sector,
      homeFaction: homeFor(s.sector),
      kind: s.kind,
      connections: [],
    });
  }
  for (const [a, b] of EDGES) {
    const na = byId.get(a);
    const nb = byId.get(b);
    if (!na || !nb) continue;
    if (!na.connections.includes(b)) na.connections.push(b);
    if (!nb.connections.includes(a)) nb.connections.push(a);
  }
  const list = [...byId.values()];
  if (list.length !== 51) {
    console.warn(`[factionWar] expected 51 nodes, got ${list.length}`);
  }
  return list;
}

export const MAP_NODES: WarMapNode[] = buildNodes();

export function getMapNode(id: string): WarMapNode | undefined {
  return MAP_NODES.find((n) => n.id === id);
}

export function nodesBySector(sector: WarSectorId): WarMapNode[] {
  return MAP_NODES.filter((n) => n.sector === sector);
}
