/** Память PvP-комнаты в браузере — после F5/закрытия вкладки возвращаем в бой. */

import type { PvpSeat } from "./pvpProtocol";

const ROOM_KEY = "orakul-pvp-room";
/** Дольше окна серверного reconnect (~90с) — не тащить мёртвый код. */
const ROOM_TTL_MS = 3 * 60 * 1000;

export type StoredPvpRoom = {
  code: string;
  seat: PvpSeat;
  savedAt: number;
  userLogin?: string;
};

export function savePvpRoom(
  code: string,
  seat: PvpSeat,
  userLogin?: string | null,
): void {
  try {
    const payload: StoredPvpRoom = {
      code: String(code).trim().toUpperCase(),
      seat,
      savedAt: Date.now(),
      userLogin: userLogin ? String(userLogin) : undefined,
    };
    if (payload.code.length < 3) return;
    localStorage.setItem(ROOM_KEY, JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

export function loadPvpRoom(userLogin?: string | null): StoredPvpRoom | null {
  try {
    const raw = localStorage.getItem(ROOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPvpRoom;
    const code = String(parsed?.code || "")
      .trim()
      .toUpperCase();
    if (code.length < 3) {
      clearPvpRoom();
      return null;
    }
    const seat = parsed.seat === "guest" ? "guest" : "host";
    const savedAt = Math.floor(Number(parsed.savedAt) || 0);
    if (!savedAt || Date.now() - savedAt > ROOM_TTL_MS) {
      clearPvpRoom();
      return null;
    }
    if (
      userLogin &&
      parsed.userLogin &&
      parsed.userLogin.toLowerCase() !== String(userLogin).toLowerCase()
    ) {
      return null;
    }
    return { code, seat, savedAt, userLogin: parsed.userLogin };
  } catch {
    return null;
  }
}

export function clearPvpRoom(): void {
  try {
    localStorage.removeItem(ROOM_KEY);
  } catch {
    /* ignore */
  }
}
