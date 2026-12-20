import crypto from "node:crypto";

const MAX_AGE_SEC = 24 * 60 * 60;

function botToken() {
  return String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

export function telegramAuthConfigured() {
  return botToken().length >= 20;
}

export function telegramDevBypass() {
  return process.env.ORACUL_TG_DEV === "1";
}

/**
 * Проверка Telegram WebApp initData.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyTelegramInitData(initData, expectedTelegramId) {
  const token = botToken();
  if (!token) return { ok: false, error: "Telegram login не настроен" };
  const raw = String(initData || "").trim();
  if (!raw) return { ok: false, error: "Нет initData" };

  const params = new URLSearchParams(raw);
  const hash = String(params.get("hash") || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    return { ok: false, error: "Битая подпись Telegram" };
  }
  params.delete("hash");
  const pairs = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const dataCheck = pairs.map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const digest = crypto
    .createHmac("sha256", secret)
    .update(dataCheck)
    .digest("hex");
  const left = Buffer.from(digest, "hex");
  const right = Buffer.from(hash, "hex");
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
    return { ok: false, error: "Подпись Telegram не сошлась" };
  }

  const authDate = Number(params.get("auth_date") || 0);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, error: "Нет auth_date" };
  }
  if (Math.abs(Date.now() / 1000 - authDate) > MAX_AGE_SEC) {
    return { ok: false, error: "Сессия Telegram устарела" };
  }

  let userId = "";
  try {
    const user = JSON.parse(String(params.get("user") || "null"));
    userId = user?.id != null ? String(user.id) : "";
  } catch {
    userId = "";
  }
  if (!userId) return { ok: false, error: "В initData нет пользователя" };
  if (expectedTelegramId && String(expectedTelegramId) !== userId) {
    return { ok: false, error: "telegramId не совпал с initData" };
  }
  return { ok: true, telegramId: userId };
}
