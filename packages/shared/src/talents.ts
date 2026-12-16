import { talentPoints } from "./constants";
import { scaleStats } from "./formulas";
import type { FormDef, SkillMod, StatBlock, TalentFlag, TalentNode } from "./types";

/**
 * Таланты — развилки (docs/COMBAT.md §5): ряд (row) = развилка, в каждом ряду можно взять ровно один узел из трёх.
 * Развилка открывается уровнем (минимальный level узлов ряда); одна развилка = одно очко.
 * Чистые функции — одни и те же на сервере и в окне талантов.
 */

export type Learned = Record<string, number>;

export function spentPoints(learned: Learned): number {
  return Object.values(learned).reduce((a, b) => a + b, 0);
}

/** уровень, с которого открывается развилка (ряд) */
export function forkLevel(form: FormDef, row: number): number {
  const lv = form.talents.filter((t) => t.row === row).map((t) => t.level);
  return lv.length ? Math.min(...lv) : Infinity;
}

/** ряды-развилки формы по порядку */
export function forkRows(form: FormDef): number[] {
  return [...new Set(form.talents.map((t) => t.row))].sort((a, b) => a - b);
}

/** сколько развилок уже открыто уровнем */
export function openForks(form: FormDef, level: number): number {
  return forkRows(form).filter((r) => forkLevel(form, r) <= level).length;
}

/** выбранный узел развилки (или undefined) */
export function forkPick(form: FormDef, row: number, learned: Learned): TalentNode | undefined {
  return form.talents.find((t) => t.row === row && learned[t.id]);
}

export function freePoints(form: FormDef, level: number, learned: Learned): number {
  const picked = forkRows(form).filter((r) => forkPick(form, r, learned)).length;
  return Math.max(0, openForks(form, level) - picked);
}

/** @deprecated старая схема «очко за уровень»; оставлено для совместимости */
export const legacyTalentPoints = talentPoints;

export type TalentState = "maxed" | "available" | "locked";

/** Можно ли вложить очко в узел; reason — почему нельзя */
export function talentState(node: TalentNode, form: FormDef, learned: Learned, level: number): { state: TalentState; reason?: string } {
  const rank = learned[node.id] || 0;
  if (rank >= node.maxRank) return { state: "maxed" };
  if (level < node.level) return { state: "locked", reason: `Opens at level ${node.level}` };
  const taken = forkPick(form, node.row, learned);
  if (taken && taken.id !== node.id) return { state: "locked", reason: `Fork taken: ${taken.name}` };
  const missing = (node.requires || []).filter((r) => !learned[r]);
  if (missing.length) {
    const names = missing.map((id) => form.talents.find((t) => t.id === id)?.name ?? id);
    return { state: "locked", reason: `Requires: ${names.join(", ")}` };
  }
  if (freePoints(form, level, learned) <= 0) return { state: "locked", reason: "No free picks" };
  return { state: "available" };
}

/** Статы всех изученных узлов (×ранг) */
export function talentStatBlocks(form: FormDef, learned: Learned): StatBlock[] {
  return form.talents.filter((t) => learned[t.id] && t.stats).map((t) => scaleStats(t.stats, learned[t.id]));
}

/** Суммарные модификаторы скиллов от изученных узлов */
export function talentSkillMods(form: FormDef, learned: Learned): Record<string, Required<SkillMod>> {
  const out: Record<string, Required<SkillMod>> = {};
  for (const t of form.talents) {
    const r = learned[t.id] || 0;
    if (!r || !t.skillMods) continue;
    for (const [skill, m] of Object.entries(t.skillMods)) {
      const cur = (out[skill] ??= { dmgPct: 0, delayPct: 0, manaPct: 0, radiusPct: 0 });
      cur.dmgPct += (m.dmgPct || 0) * r;
      cur.delayPct += (m.delayPct || 0) * r;
      cur.manaPct += (m.manaPct || 0) * r;
      cur.radiusPct += (m.radiusPct || 0) * r;
    }
  }
  return out;
}

/** Узлы, которые после сброса одного узла остались бы без опоры (для каскадного сброса) */
export function orphanedAfter(form: FormDef, learned: Learned): string[] {
  return form.talents.filter((t) => learned[t.id] && (t.requires || []).some((r) => !learned[r])).map((t) => t.id);
}

/** скиллы, открытые уровнем формы */
export function unlockedSkills(form: FormDef, level: number): string[] {
  return (form.skillUnlocks ?? []).filter((u) => u.level <= level).map((u) => u.skill);
}

/** скиллы, открывающиеся ровно на этом уровне */
export function unlocksAt(form: FormDef, level: number): string[] {
  return (form.skillUnlocks ?? []).filter((u) => u.level === level).map((u) => u.skill);
}

/** особые механики изученных узлов */
export function talentFlags(form: FormDef, learned: Learned): Set<TalentFlag> {
  const out = new Set<TalentFlag>();
  for (const t of form.talents) if (learned[t.id]) for (const f of t.flags ?? []) out.add(f);
  return out;
}

/** сколько узлов выбрано в колонке (ветке) */
export function picksInBranch(form: FormDef, learned: Learned, col: number): number {
  return form.talents.filter((t) => t.col === col && learned[t.id]).length;
}

/**
 * Лимит карт Human Memory в колоде скрытой формы (docs/COMBAT.md §10):
 * 2 + выборы ветки Resist (col 2) − выборы ветки Embrace (col 0), не меньше 0.
 */
export function humanMemoryLimit(form: FormDef, learned: Learned): number {
  if (form.branch !== "ENTITY") return 0;
  if (talentFlags(form, learned).has("negatives_attack")) return 0;
  return Math.max(0, 2 + picksInBranch(form, learned, 2) - picksInBranch(form, learned, 0));
}
