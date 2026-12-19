import { randomUUID } from "crypto";
import type { FormType, Gender } from "@twilka/shared";
import type { AuthResult } from "./auth";
import { createCharacter, sanitizeTalents, type Character } from "./character";

/**
 * In-memory хранилище для MVP. Интерфейс повторяет будущий репозиторий
 * на PostgreSQL (users + auth_providers + hero_forms + inventory_items).
 * Данные живут, пока жив процесс сервера.
 */
class MemoryStore {
  private providers = new Map<string, string>(); // `${provider}:${id}` -> userId
  private characters = new Map<string, Character>();

  getOrCreate(auth: AuthResult, gender: Gender | undefined, cls?: FormType): Character {
    const key = `${auth.provider}:${auth.providerUserId}`;
    let userId = this.providers.get(key);
    if (!userId) {
      userId = randomUUID();
      this.providers.set(key, userId);
    }
    let ch = this.characters.get(userId);
    if (!ch) {
      ch = createCharacter(userId, auth.name, gender === "FEMALE" ? "FEMALE" : "MALE", cls);
      this.characters.set(userId, ch);
    }
    sanitizeTalents(ch);
    return ch;
  }

  get(userId: string): Character | undefined {
    return this.characters.get(userId);
  }
}

export const store = new MemoryStore();
