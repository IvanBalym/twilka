import type { IncomingMessage } from "http";

/**
 * Простое ограничение частоты (token bucket): capacity — допустимый всплеск,
 * refillPerSec — устойчивая частота.
 */
export class RateLimiter {
  private tokens: number;
  private last: number;

  constructor(private capacity: number, private refillPerSec: number, now = Date.now()) {
    this.tokens = capacity;
    this.last = now;
  }

  take(now = Date.now(), cost = 1): boolean {
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.refillPerSec);
    this.last = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/** Набор ограничителей по ключу (например, по IP) с периодической уборкой старых записей */
export class KeyedRateLimiter {
  private buckets = new Map<string, { rl: RateLimiter; seen: number }>();
  private lastSweep = 0;

  constructor(private capacity: number, private refillPerSec: number) {}

  take(key: string, now = Date.now()): boolean {
    this.sweep(now);
    let b = this.buckets.get(key);
    if (!b) {
      b = { rl: new RateLimiter(this.capacity, this.refillPerSec, now), seen: now };
      this.buckets.set(key, b);
    }
    b.seen = now;
    return b.rl.take(now);
  }

  private sweep(now: number) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    // запись, которая не использовалась дольше, чем нужно на полное восстановление, не нужна
    const idleMs = (this.capacity / this.refillPerSec) * 1000 + 60_000;
    for (const [k, b] of this.buckets) if (now - b.seen > idleMs) this.buckets.delete(k);
  }
}

/** IP клиента. На Render (и за другими прокси) настоящий адрес — первый в X-Forwarded-For */
export function clientIp(req: IncomingMessage | undefined): string {
  const fwd = req?.headers?.["x-forwarded-for"];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim();
  return first || req?.socket?.remoteAddress || "unknown";
}

// ---- Проверка полей сообщений от клиента ----
export const isStr = (v: unknown, max = 128): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
export const isBool = (v: unknown): v is boolean => typeof v === "boolean";
export const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
