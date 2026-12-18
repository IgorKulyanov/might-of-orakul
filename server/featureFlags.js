/**
 * Live-ops флаги без деплоя (server/data/feature-flags.json).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORACUL_DATA_DIR
  ? path.resolve(process.env.ORACUL_DATA_DIR)
  : path.join(__dirname, "data");
const FLAGS_FILE = path.join(DATA_DIR, "feature-flags.json");

export const FEATURE_FLAG_DEFAULTS = {
  arenaEnabled: true,
  campaignEnabled: true,
  shopEnabled: true,
  pvpEnabled: true,
  factionWarEnabled: true,
  shardPacksEnabled: true,
  /** Текст объявления на хабе (пусто = скрыто). */
  announcement: "",
};

function normalizeFlags(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    arenaEnabled: src.arenaEnabled !== false,
    campaignEnabled: src.campaignEnabled !== false,
    shopEnabled: src.shopEnabled !== false,
    pvpEnabled: src.pvpEnabled !== false,
    factionWarEnabled: src.factionWarEnabled !== false,
    shardPacksEnabled: src.shardPacksEnabled !== false,
    announcement: String(src.announcement || "").slice(0, 280),
  };
}

export function loadFeatureFlags() {
  try {
    if (!fs.existsSync(FLAGS_FILE)) return { ...FEATURE_FLAG_DEFAULTS };
    const raw = JSON.parse(fs.readFileSync(FLAGS_FILE, "utf8"));
    return normalizeFlags(raw);
  } catch (e) {
    console.warn("[flags] load fail:", e.message);
    return { ...FEATURE_FLAG_DEFAULTS };
  }
}

export function saveFeatureFlags(patch) {
  const next = normalizeFlags({ ...loadFeatureFlags(), ...(patch || {}) });
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FLAGS_FILE, JSON.stringify(next, null, 2), "utf8");
  } catch (e) {
    console.error("[flags] save fail:", e.message);
    throw e;
  }
  return next;
}
