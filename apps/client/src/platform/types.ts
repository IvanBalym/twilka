import type { JoinOptions } from "@twilka/shared";

export type HapticKind = "light" | "medium" | "heavy" | "success" | "error";

/**
 * Слой изоляции платформы. Ядро игры знает только этот интерфейс.
 * Сейчас: TelegramAdapter и WebAdapter. Позже: CapacitorAdapter, TauriAdapter и т.д.
 */
export interface IPlatformAdapter {
  readonly id: JoinOptions["platform"];
  init(): void;
  getAuth(): Pick<JoinOptions, "platform" | "initData" | "guestId">;
  getDisplayName(): string | null;
  haptic(kind: HapticKind): void;
}
