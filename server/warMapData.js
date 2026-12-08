/**
 * Статический граф Войны фракций (зеркало src/game/mapNodes.ts).
 * Только id/kind/sector/homeFaction/connections — координаты на клиенте.
 */

const SECTOR_FACTION = {
  north: "death",
  west: "nature",
  east: "hell",
  southwest: "water",
  southeast: "life",
};

/** @type {Array<{id:string,name:string,sector:string,kind:string}>} */
const SEEDS = [
  { id: "n_citadel", name: "Цитадель Могильного Льда", sector: "north", kind: "citadel" },
  { id: "n1", name: "Северный перевал", sector: "north", kind: "outpost" },
  { id: "n2", name: "Ледник", sector: "north", kind: "outpost" },
  { id: "n3", name: "Снежный дозор", sector: "north", kind: "outpost" },
  { id: "n4", name: "Хребет", sector: "north", kind: "outpost" },
  { id: "n5", name: "Белый тракт", sector: "north", kind: "outpost" },
  { id: "n6", name: "Морозный клин", sector: "north", kind: "outpost" },
  { id: "n7", name: "Северные врата", sector: "north", kind: "outpost" },
  { id: "n8", name: "Южный склон", sector: "north", kind: "outpost" },
  { id: "w_citadel", name: "Цитадель Чащи", sector: "west", kind: "citadel" },
  { id: "w1", name: "Зелёный дозор", sector: "west", kind: "outpost" },
  { id: "w2", name: "Корни", sector: "west", kind: "outpost" },
  { id: "w3", name: "Чащоба", sector: "west", kind: "outpost" },
  { id: "w4", name: "Западный тракт", sector: "west", kind: "outpost" },
  { id: "w5", name: "Опушка", sector: "west", kind: "outpost" },
  { id: "w6", name: "Грибной круг", sector: "west", kind: "outpost" },
  { id: "w7", name: "Лесные врата", sector: "west", kind: "outpost" },
  { id: "w8", name: "Тропа к центру", sector: "west", kind: "outpost" },
  { id: "e_citadel", name: "Цитадель Пепла", sector: "east", kind: "citadel" },
  { id: "e1", name: "Жаркий дозор", sector: "east", kind: "outpost" },
  { id: "e2", name: "Лавовый клин", sector: "east", kind: "outpost" },
  { id: "e3", name: "Угольный тракт", sector: "east", kind: "outpost" },
  { id: "e4", name: "Восточный хребет", sector: "east", kind: "outpost" },
  { id: "e5", name: "Дымный перевал", sector: "east", kind: "outpost" },
  { id: "e6", name: "Кратерный край", sector: "east", kind: "outpost" },
  { id: "e7", name: "Адские врата", sector: "east", kind: "outpost" },
  { id: "e8", name: "Тропа к центру", sector: "east", kind: "outpost" },
  { id: "sw_citadel", name: "Цитадель Тумана", sector: "southwest", kind: "citadel" },
  { id: "sw1", name: "Топь", sector: "southwest", kind: "outpost" },
  { id: "sw2", name: "Камыши", sector: "southwest", kind: "outpost" },
  { id: "sw3", name: "Иловый брод", sector: "southwest", kind: "outpost" },
  { id: "sw4", name: "Южный залив", sector: "southwest", kind: "outpost" },
  { id: "sw5", name: "Мокрый тракт", sector: "southwest", kind: "outpost" },
  { id: "sw6", name: "Туманный дозор", sector: "southwest", kind: "outpost" },
  { id: "sw7", name: "Водяные врата", sector: "southwest", kind: "outpost" },
  { id: "sw8", name: "Тропа к центру", sector: "southwest", kind: "outpost" },
  { id: "se_citadel", name: "Цитадель Солнца", sector: "southeast", kind: "citadel" },
  { id: "se1", name: "Каньон", sector: "southeast", kind: "outpost" },
  { id: "se2", name: "Солнечный дозор", sector: "southeast", kind: "outpost" },
  { id: "se3", name: "Сухой брод", sector: "southeast", kind: "outpost" },
  { id: "se4", name: "Южные скалы", sector: "southeast", kind: "outpost" },
  { id: "se5", name: "Золотой тракт", sector: "southeast", kind: "outpost" },
  { id: "se6", name: "Оазис света", sector: "southeast", kind: "outpost" },
  { id: "se7", name: "Врата зари", sector: "southeast", kind: "outpost" },
  { id: "se8", name: "Тропа к центру", sector: "southeast", kind: "outpost" },
  { id: "c1", name: "Северное кольцо", sector: "center", kind: "center" },
  { id: "c2", name: "Западное кольцо", sector: "center", kind: "center" },
  { id: "c3", name: "Восточное кольцо", sector: "center", kind: "center" },
  { id: "c4", name: "Сердце котловины", sector: "center", kind: "center" },
  { id: "c5", name: "Юго-запад кольца", sector: "center", kind: "center" },
  { id: "c6", name: "Юго-восток кольца", sector: "center", kind: "center" },
];

/** @type {Array<[string,string]>} */
const EDGES = [
  ["n_citadel", "n1"], ["n_citadel", "n2"], ["n1", "n3"], ["n2", "n4"],
  ["n1", "n5"], ["n2", "n6"], ["n5", "n6"], ["n5", "n7"], ["n6", "n8"],
  ["n3", "n7"], ["n4", "n8"], ["n7", "c1"], ["n8", "c1"],
  ["w_citadel", "w1"], ["w_citadel", "w2"], ["w_citadel", "w3"],
  ["w1", "w5"], ["w2", "w4"], ["w3", "w6"], ["w4", "w8"], ["w5", "w4"],
  ["w6", "w7"], ["w7", "w8"], ["w8", "c2"], ["w5", "n3"], ["w7", "sw7"],
  ["e_citadel", "e1"], ["e_citadel", "e2"], ["e_citadel", "e3"],
  ["e1", "e5"], ["e2", "e4"], ["e3", "e6"], ["e4", "e8"], ["e5", "e4"],
  ["e6", "e7"], ["e7", "e8"], ["e8", "c3"], ["e5", "n4"], ["e7", "se7"],
  ["sw_citadel", "sw1"], ["sw_citadel", "sw2"], ["sw_citadel", "sw4"],
  ["sw1", "sw2"], ["sw2", "sw3"], ["sw3", "sw5"], ["sw4", "sw6"],
  ["sw5", "sw7"], ["sw6", "sw3"], ["sw7", "sw8"], ["sw8", "c5"],
  ["se_citadel", "se2"], ["se_citadel", "se3"], ["se_citadel", "se4"],
  ["se1", "se2"], ["se1", "se5"], ["se3", "se5"], ["se3", "se6"],
  ["se5", "se7"], ["se7", "se8"], ["se6", "se4"], ["se8", "c6"],
  ["c1", "c2"], ["c1", "c3"], ["c2", "c4"], ["c3", "c4"],
  ["c4", "c5"], ["c4", "c6"], ["c2", "c5"], ["c3", "c6"], ["c5", "c6"],
];

function homeFor(sector) {
  if (sector === "center") return null;
  return SECTOR_FACTION[sector] ?? null;
}

function build() {
  /** @type {Map<string, {id:string,name:string,sector:string,kind:string,homeFaction:string|null,connections:string[]}>} */
  const byId = new Map();
  for (const s of SEEDS) {
    byId.set(s.id, {
      id: s.id,
      name: s.name,
      sector: s.sector,
      kind: s.kind,
      homeFaction: homeFor(s.sector),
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
  return byId;
}

export const WAR_NODES = build();

export function getWarNode(id) {
  return WAR_NODES.get(String(id || "")) ?? null;
}

export function warGarrisonCap(kind) {
  if (kind === "outpost") return 12;
  return Number.POSITIVE_INFINITY; // citadel + center
}

export const WAR_ACTION_MAX = 3;
export const WAR_ACTION_REGEN_MS = 25 * 60 * 1000;
export const WAR_DAILY_CYCLE_MS = 24 * 60 * 60 * 1000;
/** Обычная точка / цитадель / аванпост — каждому стоящему в гарнизоне. */
export const WAR_DAILY_GOLD_PER_NODE = 50;
/** Центральная точка. */
export const WAR_DAILY_GOLD_CENTER_NODE = 100;
export const WAR_BATTLE_LOCK_MS = 20 * 60 * 1000;
/** Сколько ждём ответа онлайн-защитника на вызов. */
export const WAR_CHALLENGE_MS = 30 * 1000;

export const SECTOR_NODE_IDS = {
  north: SEEDS.filter((s) => s.sector === "north").map((s) => s.id),
  west: SEEDS.filter((s) => s.sector === "west").map((s) => s.id),
  east: SEEDS.filter((s) => s.sector === "east").map((s) => s.id),
  southwest: SEEDS.filter((s) => s.sector === "southwest").map((s) => s.id),
  southeast: SEEDS.filter((s) => s.sector === "southeast").map((s) => s.id),
  center: SEEDS.filter((s) => s.sector === "center").map((s) => s.id),
};
