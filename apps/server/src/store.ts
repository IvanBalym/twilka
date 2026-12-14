import { randomUUID } from "crypto";
import type { Gender } from "@twilka/shared";
import type { AuthResult } from "./auth";
import { createCharacter, type Character } from "./character";
import { KeyedRateLimiter } from "./guard";
import { isOnline } from "./sessions";

/** Сколько персонажей держать в памяти; лишние офлайн-персонажи вытесняются (самые давние первыми) */
const MAX_CHARACTERS = Number(process.env.MAX_CHARACTERS || 5000);
/** Новые гостевые аккаунты с одного IP: не больше 5 сразу и ещё 5 в час */
const GUEST_CREATE_BURST = 5;
const GUEST_CREATE_PER_HOUR = 5;

/**
 * In-memory хранилище для MVP. Интерфейс повторяет будущий репозиторий
 * на PostgreSQL (users + auth_providers + hero_forms + inventory_items).
 * Данные живут, пока жив процесс сервера.
 */
export class MemoryStore {
  private providers = new Map<string, string>(); // `${provider}:${id}` -> userId
  private providerOf = new Map<string, string>(); // userId -> `${provider}:${id}`
  private characters = new Map<string, Character>();
  private lastSeen = new Map<string, number>();
  private guestCreates = new KeyedRateLimiter(GUEST_CREATE_BURST, GUEST_CREATE_PER_HOUR / 3600);

  constructor(private maxCharacters = MAX_CHARACTERS) {}

  /**
   * Найти или создать персонажа. Возвращает null, если с этого IP
   * слишком часто создают новых гостей (защита от забивания памяти скриптом).
   */
  getOrCreate(auth: AuthResult, gender: Gender | undefined, ip = "unknown", now = Date.now()): Character | null {
    const key = `${auth.provider}:${auth.providerUserId}`;
    let userId = this.providers.get(key);
    let ch = userId ? this.characters.get(userId) : undefined;
    if (!ch) {
      if (auth.provider === "GUEST" && !this.guestCreates.take(ip, now)) return null;
      userId = userId || randomUUID();
      this.providers.set(key, userId);
      this.providerOf.set(userId, key);
      ch = createCharacter(userId, auth.name, gender === "FEMALE" ? "FEMALE" : "MALE");
      this.characters.set(userId, ch);
      this.evictIfNeeded();
    }
    this.lastSeen.set(ch.userId, now);
    return ch;
  }

  get(userId: string): Character | undefined {
    return this.characters.get(userId);
  }

  /** Отметить активность (вызывается при выходе из комнаты) */
  touch(userId: string, now = Date.now()) {
    if (this.characters.has(userId)) this.lastSeen.set(userId, now);
  }

  get size() {
    return this.characters.size;
  }

  private evictIfNeeded() {
    if (this.characters.size <= this.maxCharacters) return;
    // убираем пачкой ~10%, чтобы не сортировать всё на каждом входе
    const target = Math.floor(this.maxCharacters * 0.9);
    const offline = [...this.lastSeen.entries()].filter(([id]) => !isOnline(id)).sort((a, b) => a[1] - b[1]);
    for (const [id] of offline) {
      if (this.characters.size <= target) break;
      this.characters.delete(id);
      this.lastSeen.delete(id);
      const key = this.providerOf.get(id);
      if (key) this.providers.delete(key);
      this.providerOf.delete(id);
    }
  }
}

export const store = new MemoryStore();
