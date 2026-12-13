import type { HapticKind, IPlatformAdapter } from "./types";
import { getGuestId } from "./WebAdapter";

interface TgWebApp {
  initData: string;
  initDataUnsafe?: { user?: { first_name?: string; username?: string } };
  ready(): void;
  expand(): void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  HapticFeedback?: {
    impactOccurred(style: "light" | "medium" | "heavy"): void;
    notificationOccurred(type: "success" | "error" | "warning"): void;
  };
}

export function getTelegram(): TgWebApp | null {
  const tg = (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp;
  return tg && tg.initData ? tg : null;
}

export class TelegramAdapter implements IPlatformAdapter {
  readonly id = "telegram" as const;
  constructor(private tg: TgWebApp) {}

  init() {
    try {
      this.tg.ready();
      this.tg.expand();
      this.tg.disableVerticalSwipes?.();
      this.tg.setHeaderColor?.("#14110f");
      this.tg.setBackgroundColor?.("#14110f");
    } catch {
      /* старые клиенты Telegram */
    }
  }

  getAuth() {
    // guestId — запасной вход, если на сервере не задан BOT_TOKEN (разработка)
    return { platform: "telegram" as const, initData: this.tg.initData, guestId: getGuestId() };
  }

  getDisplayName() {
    const u = this.tg.initDataUnsafe?.user;
    return u?.first_name || u?.username || null;
  }

  haptic(kind: HapticKind) {
    const h = this.tg.HapticFeedback;
    if (!h) return;
    if (kind === "success" || kind === "error") h.notificationOccurred(kind);
    else h.impactOccurred(kind);
  }
}
