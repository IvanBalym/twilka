import type { IPlatformAdapter } from "./types";
import { TelegramAdapter, getTelegram } from "./TelegramAdapter";
import { WebAdapter } from "./WebAdapter";

function detect(): IPlatformAdapter {
  const tg = getTelegram();
  return tg ? new TelegramAdapter(tg) : new WebAdapter();
}

export const platform: IPlatformAdapter = detect();
