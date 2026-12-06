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

/** Черновые позиции по биомам арта. */
const SEEDS: Seed[] = [
  // —— Север · Смерть (снег) ——
  { id: "n_citadel", name: "Цитадель Могильного Льда", x: 50, y: 10, sector: "north", kind: "citadel" },
  { id: "n1", name: "Северный перевал", x: 42, y: 16, sector: "north", kind: "outpost" },
  { id: "n2", name: "Ледник", x: 58, y: 15, sector: "north", kind: "outpost" },
  { id: "n3", name: "Снежный дозор", x: 35, y: 20, sector: "north", kind: "outpost" },
  { id: "n4", name: "Хребет", x: 65, y: 20, sector: "north", kind: "outpost" },
  { id: "n5", name: "Белый тракт", x: 45, y: 24, sector: "north", kind: "outpost" },
  { id: "n6", name: "Морозный клин", x: 55, y: 24, sector: "north", kind: "outpost" },
  { id: "n7", name: "Северные врата", x: 40, y: 28, sector: "north", kind: "outpost" },
  { id: "n8", name: "Южный склон", x: 60, y: 28, sector: "north", kind: "outpost" },

  // —— Запад · Природа (лес) ——
  { id: "w_citadel", name: "Цитадель Чащи", x: 14, y: 38, sector: "west", kind: "citadel" },
  { id: "w1", name: "Зелёный дозор", x: 20, y: 30, sector: "west", kind: "outpost" },
  { id: "w2", name: "Корни", x: 22, y: 36, sector: "west", kind: "outpost" },
  { id: "w3", name: "Чащоба", x: 18, y: 44, sector: "west", kind: "outpost" },
  { id: "w4", name: "Западный тракт", x: 26, y: 40, sector: "west", kind: "outpost" },
  { id: "w5", name: "Опушка", x: 28, y: 32, sector: "west", kind: "outpost" },
  { id: "w6", name: "Грибной круг", x: 24, y: 48, sector: "west", kind: "outpost" },
  { id: "w7", name: "Лесные врата", x: 30, y: 46, sector: "west", kind: "outpost" },
  { id: "w8", name: "Тропа к центру", x: 32, y: 42, sector: "west", kind: "outpost" },

  // —— Восток · Ад (вулкан) ——
  { id: "e_citadel", name: "Цитадель Пепла", x: 86, y: 38, sector: "east", kind: "citadel" },
  { id: "e1", name: "Жаркий дозор", x: 80, y: 30, sector: "east", kind: "outpost" },
  { id: "e2", name: "Лавовый клин", x: 78, y: 36, sector: "east", kind: "outpost" },
  { id: "e3", name: "Угольный тракт", x: 82, y: 44, sector: "east", kind: "outpost" },
  { id: "e4", name: "Восточный хребет", x: 74, y: 40, sector: "east", kind: "outpost" },
  { id: "e5", name: "Дымный перевал", x: 72, y: 32, sector: "east", kind: "outpost" },
  { id: "e6", name: "Кратерный край", x: 76, y: 48, sector: "east", kind: "outpost" },
  { id: "e7", name: "Адские врата", x: 70, y: 46, sector: "east", kind: "outpost" },
  { id: "e8", name: "Тропа к центру", x: 68, y: 42, sector: "east", kind: "outpost" },

  // —— ЮЗ · Вода (болото) ——
  { id: "sw_citadel", name: "Цитадель Тумана", x: 22, y: 78, sector: "southwest", kind: "citadel" },
  { id: "sw1", name: "Топь", x: 18, y: 68, sector: "southwest", kind: "outpost" },
  { id: "sw2", name: "Камыши", x: 26, y: 70, sector: "southwest", kind: "outpost" },
  { id: "sw3", name: "Иловый брод", x: 28, y: 76, sector: "southwest", kind: "outpost" },
  { id: "sw4", name: "Южный залив", x: 20, y: 84, sector: "southwest", kind: "outpost" },
  { id: "sw5", name: "Мокрый тракт", x: 32, y: 72, sector: "southwest", kind: "outpost" },
  { id: "sw6", name: "Туманный дозор", x: 30, y: 82, sector: "southwest", kind: "outpost" },
  { id: "sw7", name: "Водяные врата", x: 34, y: 66, sector: "southwest", kind: "outpost" },
  { id: "sw8", name: "Тропа к центру", x: 36, y: 62, sector: "southwest", kind: "outpost" },

  // —— ЮВ · Жизнь (пустыня / каньон) ——
  { id: "se_citadel", name: "Цитадель Солнца", x: 78, y: 78, sector: "southeast", kind: "citadel" },
  { id: "se1", name: "Каньон", x: 72, y: 68, sector: "southeast", kind: "outpost" },
  { id: "se2", name: "Солнечный дозор", x: 82, y: 70, sector: "southeast", kind: "outpost" },
  { id: "se3", name: "Сухой брод", x: 74, y: 76, sector: "southeast", kind: "outpost" },
  { id: "se4", name: "Южные скалы", x: 84, y: 84, sector: "southeast", kind: "outpost" },
  { id: "se5", name: "Золотой тракт", x: 68, y: 72, sector: "southeast", kind: "outpost" },
  { id: "se6", name: "Оазис света", x: 76, y: 84, sector: "southeast", kind: "outpost" },
  { id: "se7", name: "Врата зари", x: 66, y: 66, sector: "southeast", kind: "outpost" },
  { id: "se8", name: "Тропа к центру", x: 64, y: 62, sector: "southeast", kind: "outpost" },

  // —— Центр · спорный ——
  { id: "c1", name: "Северное кольцо", x: 50, y: 40, sector: "center", kind: "center" },
  { id: "c2", name: "Западное кольцо", x: 42, y: 46, sector: "center", kind: "center" },
  { id: "c3", name: "Восточное кольцо", x: 58, y: 46, sector: "center", kind: "center" },
  { id: "c4", name: "Сердце котловины", x: 50, y: 50, sector: "center", kind: "center" },
  { id: "c5", name: "Юго-запад кольца", x: 44, y: 56, sector: "center", kind: "center" },
  { id: "c6", name: "Юго-восток кольца", x: 56, y: 56, sector: "center", kind: "center" },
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
