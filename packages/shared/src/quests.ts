import questsJson from "./data/quests.json";
import type { FormType } from "./types";

/**
 * Мини-библиотека квестов: данные + чистые функции.
 * Сервер хранит журнал (QuestLog) у персонажа и вызывает эти функции,
 * клиент — те же функции для подсветки NPC и окна квестов.
 */

export type QuestObjective =
  /** убить мобов: mobs — id мобов из mobs.json ("*" — любой) */
  { type: "kill"; mobs: string[]; count: number; text: string };

export interface QuestReward {
  exp?: number;
  gold?: number;
  items?: { id: string; qty: number }[];
  cards?: string[];
  /** сменить профессию основного героя (Человек → Страж / Адепт) */
  profession?: FormType;
}

export interface QuestDef {
  id: string;
  name: string;
  /** id NPC-интерактива, который выдаёт и принимает квест */
  giver: string;
  description: string;
  /** что говорит NPC при сдаче */
  completeText?: string;
  objectives: QuestObjective[];
  rewards: QuestReward;
  requires?: {
    minLevel?: number;
    /** активная форма должна быть одной из */
    forms?: FormType[];
    questsDone?: string[];
  };
  /** квесты одной группы взаимоисключающие (ветка профессий): взял один — остальные закрыты */
  exclusiveGroup?: string;
  repeatable?: boolean;
}

/** Журнал персонажа: прогресс активных и список сданных */
export interface QuestLog {
  active: Record<string, number[]>;
  done: string[];
}

export type QuestState = "locked" | "available" | "active" | "ready" | "done";

export interface QuestContext {
  level: number;
  form: FormType;
}

export const QUESTS = questsJson as unknown as Record<string, QuestDef>;
export const MAX_ACTIVE_QUESTS = 6;

export function newQuestLog(): QuestLog {
  return { active: {}, done: [] };
}

export function questsOf(giver: string): QuestDef[] {
  return Object.values(QUESTS).filter((q) => q.giver === giver);
}

export function isReady(q: QuestDef, progress: number[] | undefined): boolean {
  return !!progress && q.objectives.every((o, i) => (progress[i] || 0) >= o.count);
}

/** Состояние квеста для персонажа и причина, если он закрыт */
export function questState(q: QuestDef, log: QuestLog, ctx: QuestContext): { state: QuestState; reason?: string } {
  const prog = log.active[q.id];
  if (prog) return { state: isReady(q, prog) ? "ready" : "active" };
  if (log.done.includes(q.id) && !q.repeatable) return { state: "done" };
  if (q.exclusiveGroup) {
    const taken = Object.values(QUESTS).find(
      (o) => o.id !== q.id && o.exclusiveGroup === q.exclusiveGroup && (log.done.includes(o.id) || log.active[o.id]),
    );
    if (taken) return { state: "locked", reason: `Another path was chosen: “${taken.name}”` };
  }
  const r = q.requires;
  if (r?.forms && !r.forms.includes(ctx.form)) return { state: "locked", reason: "Not for your path" };
  if (r?.minLevel && ctx.level < r.minLevel) return { state: "locked", reason: `Requires level ${r.minLevel}` };
  if (r?.questsDone?.some((id) => !log.done.includes(id))) return { state: "locked", reason: "Complete the previous quest first" };
  return { state: "available" };
}

/** Значок над NPC: «!» — есть новый квест, «?» — можно сдать */
export function giverMark(giver: string, log: QuestLog, ctx: QuestContext): "!" | "?" | null {
  let mark: "!" | "?" | null = null;
  for (const q of questsOf(giver)) {
    const s = questState(q, log, ctx).state;
    if (s === "ready") return "?";
    if (s === "available") mark = "!";
  }
  return mark;
}

export function acceptQuest(log: QuestLog, id: string, ctx: QuestContext): { ok: true } | { ok: false; reason: string } {
  const q = QUESTS[id];
  if (!q) return { ok: false, reason: "No such quest" };
  const st = questState(q, log, ctx);
  if (st.state !== "available") return { ok: false, reason: st.reason ?? "Quest unavailable" };
  if (Object.keys(log.active).length >= MAX_ACTIVE_QUESTS) return { ok: false, reason: `No more than ${MAX_ACTIVE_QUESTS} quests at once` };
  log.active[id] = q.objectives.map(() => 0);
  return { ok: true };
}

export function abandonQuest(log: QuestLog, id: string) {
  delete log.active[id];
}

/** Учесть убийство моба; возвращает квесты, где что-то изменилось */
export function onKill(log: QuestLog, mobId: string): { id: string; objective: number; value: number; count: number }[] {
  const out: { id: string; objective: number; value: number; count: number }[] = [];
  for (const [id, prog] of Object.entries(log.active)) {
    const q = QUESTS[id];
    if (!q) continue;
    q.objectives.forEach((o, i) => {
      if (o.type !== "kill" || prog[i] >= o.count) return;
      if (!o.mobs.includes("*") && !o.mobs.includes(mobId)) return;
      prog[i]++;
      out.push({ id, objective: i, value: prog[i], count: o.count });
    });
  }
  return out;
}

/** Сдать квест: проверка готовности, перенос в done; награду выдаёт вызывающий */
export function turnInQuest(log: QuestLog, id: string): { ok: true; quest: QuestDef } | { ok: false; reason: string } {
  const q = QUESTS[id];
  if (!q || !log.active[id]) return { ok: false, reason: "Quest not taken" };
  if (!isReady(q, log.active[id])) return { ok: false, reason: "Quest not complete yet" };
  delete log.active[id];
  if (!log.done.includes(id)) log.done.push(id);
  return { ok: true, quest: q };
}
