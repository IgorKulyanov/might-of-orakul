import { apiLiveOps, type LiveOpsFlags } from "./api";

const DEFAULTS: LiveOpsFlags = {
  arenaEnabled: true,
  campaignEnabled: true,
  shopEnabled: true,
  pvpEnabled: true,
  factionWarEnabled: true,
  shardPacksEnabled: true,
  announcement: "",
};

let cached: LiveOpsFlags = { ...DEFAULTS };
let lastFetch = 0;

export function getLiveOpsFlags(): LiveOpsFlags {
  return cached;
}

/** Подтянуть флаги с сервера (кэш ~45с). */
export async function refreshLiveOpsFlags(force = false): Promise<LiveOpsFlags> {
  const now = Date.now();
  if (!force && now - lastFetch < 45_000) return cached;
  try {
    const res = await apiLiveOps();
    if (res?.flags) {
      cached = { ...DEFAULTS, ...res.flags };
      lastFetch = now;
    }
  } catch {
    /* оставляем кэш / дефолты */
  }
  return cached;
}
