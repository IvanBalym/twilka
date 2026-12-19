import { create } from "zustand";
import type { CharacterView, Interactable, PartyInvitedMsg, PartyMemberView, TimelineMsg } from "@twilka/shared";

export type Panel = null | "inventory" | "ritual" | "shop" | "stash" | "altar" | "party" | "quests";

export interface Toast {
  id: number;
  text: string;
  kind: "info" | "warn" | "good";
}

export interface UiState {
  phase: "start" | "connecting" | "game";
  error: string | null;
  zoneId: string;
  character: CharacterView | null;
  playerIds: string[];
  mobIds: string[];
  lootIds: string[];
  teleIds: string[];
  /** поверхности стихий на земле */
  surfIds: string[];
  /** статусы своего героя (иконки под HP) */
  selfSt: string[];
  hud: { hp: number; mhp: number; mp: number; mmp: number };
  target: { id: string; name: string; hp: number; mhp: number; lv: number; st: string[] } | null;
  panel: Panel;
  shop: string[];
  /** NPC, чьё окно заданий открыто */
  questNpc: string | null;
  questNpcName: string;
  toasts: Toast[];
  nearby: Interactable | null;
  /** название местности под героем */
  regionName: string | null;
  /** канал открытого мира (null — инстанс) */
  channel: number | null;
  /** группа: участники (пусто — не в группе) */
  party: PartyMemberView[];
  /** входящее приглашение */
  partyInvite: (PartyInvitedMsg & { at: number }) | null;
  /** очередь «Боевого Ритуала»; at — когда пришла (performance.now) */
  timeline: (TimelineMsg & { at: number }) | null;
  /** время последней перетасовки колоды — для анимации */
  shuffleAt: number;
  /** время последнего сгоревшего модификатора — пар над лентой Ритуала */
  fizzleAt: number;
}

/** UI-стейт для React. Позиции юнитов сюда НЕ кладём — они в state/world.ts */
export const useUi = create<UiState>(() => ({
  phase: "start",
  error: null,
  zoneId: "world",
  character: null,
  playerIds: [],
  mobIds: [],
  lootIds: [],
  teleIds: [],
  surfIds: [],
  selfSt: [],
  hud: { hp: 0, mhp: 1, mp: 0, mmp: 1 },
  target: null,
  panel: null,
  shop: [],
  questNpc: null,
  questNpcName: "",
  toasts: [],
  nearby: null,
  regionName: null,
  channel: null,
  party: [],
  partyInvite: null,
  timeline: null,
  shuffleAt: 0,
  fizzleAt: 0,
}));

let toastSeq = 0;
export function pushToast(text: string, kind: Toast["kind"] = "info") {
  const id = ++toastSeq;
  useUi.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
  setTimeout(() => useUi.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 2600);
}

export function sameIds(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
