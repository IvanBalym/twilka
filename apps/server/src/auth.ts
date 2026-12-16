import crypto from "crypto";
import type { JoinOptions } from "@twilka/shared";

export interface AuthResult {
  provider: "TELEGRAM" | "GUEST";
  providerUserId: string;
  name: string;
}

const BOT_TOKEN = process.env.BOT_TOKEN || "";
const ALLOW_GUEST = process.env.ALLOW_GUEST !== "false";
const INIT_DATA_MAX_AGE_SEC = 24 * 3600;

/** Проверка подписи Telegram WebApp initData (HMAC-SHA256) */
export function validateTelegramInitData(initData: string, botToken: string): { id: string; name: string } | null {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const pairs: string[] = [];
  params.forEach((v, k) => pairs.push(`${k}=${v}`));
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calc = crypto.createHmac("sha256", secret).update(dataCheckString).digest("hex");
  if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Date.now() / 1000 - authDate > INIT_DATA_MAX_AGE_SEC) return null;
  try {
    const user = JSON.parse(params.get("user") || "{}");
    if (!user.id) return null;
    return { id: String(user.id), name: String(user.first_name || user.username || "Stranger").slice(0, 24) };
  } catch {
    return null;
  }
}

export function authenticate(opts: JoinOptions): AuthResult | null {
  if (opts.platform === "telegram" && opts.initData && BOT_TOKEN) {
    const tg = validateTelegramInitData(opts.initData, BOT_TOKEN);
    if (!tg) return null;
    return { provider: "TELEGRAM", providerUserId: tg.id, name: tg.name };
  }
  if (ALLOW_GUEST && typeof opts.guestId === "string" && /^[\w-]{6,64}$/.test(opts.guestId)) {
    const name = typeof opts.name === "string" && opts.name.trim() ? opts.name.trim().slice(0, 20) : "Stranger";
    return { provider: "GUEST", providerUserId: opts.guestId, name };
  }
  return null;
}
