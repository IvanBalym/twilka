import type { HapticKind, IPlatformAdapter } from "./types";

const KEY = "twilka.guestId";

function makeId() {
  try {
    if (crypto?.randomUUID) return crypto.randomUUID();
  } catch {
    /* небезопасный контекст */
  }
  return "g-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function getGuestId(): string {
  try {
    const v = localStorage.getItem(KEY);
    if (v) return v;
    const id = makeId();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    // localStorage может быть недоступен — живём одной сессией
    return (window as unknown as { __guestId?: string }).__guestId ??= makeId();
  }
}

export class WebAdapter implements IPlatformAdapter {
  readonly id = "web" as const;
  init() {}
  getAuth() {
    return { platform: "web" as const, guestId: getGuestId() };
  }
  getDisplayName() {
    return null;
  }
  haptic(_kind: HapticKind) {
    try {
      navigator.vibrate?.(10);
    } catch {
      /* ignore */
    }
  }
}
