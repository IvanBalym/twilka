import type { FormDef, ModOp, SkillMod, StatBlock, TalentFlag, TalentNode } from "./types";
import { scaleStats } from "./formulas";

/**
 * Деревья талантов (docs/COMBAT.md §18).
 * Колонка = ветка, row = глубина. Скиллы есть у героя только через таланты: активный узел даёт скилл,
 * пассивные под ним — улучшения. Очков меньше, чем узлов, а капстоуны (group) взаимоисключающие —
 * всё дерево не взять никогда.
 * Чистые функции — одни и те же на сервере и в окне талантов.
 */

export type Learned = Record<string, number>;

export function isLearned(node: TalentNode, learned: Learned): boolean {
  return !!node.granted || (learned[node.id] || 0) > 0;
}

/** потрачено очков (бесплатные корни не в счёт) */
export function spentPoints(learned: Learned, form?: FormDef): number {
  return Object.entries(learned).reduce((a, [id, r]) => a + (form?.talents.find((t) => t.id === id)?.granted ? 0 : r), 0);
}

/** всего очков на уровне: каждые pointsEvery уровней, начиная со 2-го */
export function totalPoints(form: FormDef, level: number): number {
  const every = Math.max(1, form.pointsEvery ?? 1);
  return level < 2 ? 0 : Math.floor((level - 2) / every) + 1;
}

/** уровни, на которых приходит очко */
export function pointLevels(form: FormDef): number[] {
  const out: number[] = [];
  for (let lv = 2; lv <= form.maxLevel; lv++) if (totalPoints(form, lv) > totalPoints(form, lv - 1)) out.push(lv);
  return out;
}

export function freePoints(form: FormDef, level: number, learned: Learned): number {
  return Math.max(0, totalPoints(form, level) - spentPoints(learned, form));
}

/** узел группы, уже занявший её (капстоун) */
export function groupTaken(form: FormDef, node: TalentNode, learned: Learned): TalentNode | undefined {
  if (!node.group) return undefined;
  return form.talents.find((t) => t.group === node.group && t.id !== node.id && isLearned(t, learned));
}

export type TalentState = "maxed" | "available" | "locked" | "excluded";

/** Можно ли вложить очко в узел; reason — почему нельзя */
export function talentState(node: TalentNode, form: FormDef, learned: Learned, level: number): { state: TalentState; reason?: string } {
  if (node.granted) return { state: "maxed" };
  const rank = learned[node.id] || 0;
  if (rank >= node.maxRank) return { state: "maxed" };
  const rival = groupTaken(form, node, learned);
  if (rival) return { state: "excluded", reason: `Only one capstone: ${rival.name} taken` };
  const missing = (node.requires || []).filter((r) => {
    const n = form.talents.find((t) => t.id === r);
    return !n || !isLearned(n, learned);
  });
  if (missing.length) {
    const names = missing.map((id) => form.talents.find((t) => t.id === id)?.name ?? id);
    return { state: "locked", reason: `Requires: ${names.join(", ")}` };
  }
  if (level < node.level) return { state: "locked", reason: `Opens at level ${node.level}` };
  if (freePoints(form, level, learned) <= 0) return { state: "locked", reason: "No talent points" };
  return { state: "available" };
}

/** Набор изученных узлов корректен (после правки данных старые сохранения сбрасываются) */
export function talentsValid(form: FormDef, level: number, learned: Learned): boolean {
  if (spentPoints(learned, form) > totalPoints(form, level)) return false;
  const groups = new Set<string>();
  for (const [id, r] of Object.entries(learned)) {
    const n = form.talents.find((t) => t.id === id);
    if (!n || !r || r > n.maxRank || n.level > level) return false;
    if ((n.requires || []).some((q) => !form.talents.find((t) => t.id === q && isLearned(t, learned)))) return false;
    if (n.group) {
      if (groups.has(n.group)) return false;
      groups.add(n.group);
    }
  }
  return true;
}

/** Узлы, которые после сброса узла id остались бы без опоры (каскад) */
export function dependentsOf(form: FormDef, id: string): string[] {
  const out = new Set<string>();
  const walk = (x: string) => {
    for (const t of form.talents) if (t.requires?.includes(x) && !out.has(t.id)) (out.add(t.id), walk(t.id));
  };
  walk(id);
  return [...out];
}

/** Статы всех изученных узлов (×ранг) */
export function talentStatBlocks(form: FormDef, learned: Learned): StatBlock[] {
  return form.talents.filter((t) => isLearned(t, learned) && t.stats).map((t) => scaleStats(t.stats, learned[t.id] || 1));
}

export type SkillModTotal = Required<Omit<SkillMod, "ops">> & { ops: ModOp[] };

export function emptySkillMod(): SkillModTotal {
  return { dmgPct: 0, delayPct: 0, manaPct: 0, radiusPct: 0, ops: [] };
}

/** Суммарные модификаторы скиллов от изученных узлов */
export function talentSkillMods(form: FormDef, learned: Learned): Record<string, SkillModTotal> {
  const out: Record<string, SkillModTotal> = {};
  for (const t of form.talents) {
    if (!isLearned(t, learned) || !t.skillMods) continue;
    const r = learned[t.id] || 1;
    for (const [skill, m] of Object.entries(t.skillMods)) {
      const cur = (out[skill] ??= emptySkillMod());
      cur.dmgPct += (m.dmgPct || 0) * r;
      cur.delayPct += (m.delayPct || 0) * r;
      cur.manaPct += (m.manaPct || 0) * r;
      cur.radiusPct += (m.radiusPct || 0) * r;
      if (m.ops) cur.ops.push(...m.ops);
    }
  }
  return out;
}

/** скиллы (или карты), которые дают изученные активные узлы, включая бесплатные корни */
export function learnedSkills(form: FormDef, learned: Learned): string[] {
  return [...new Set(form.talents.filter((t) => t.skillId && isLearned(t, learned)).map((t) => t.skillId!))];
}

/** особые механики изученных узлов */
export function talentFlags(form: FormDef, learned: Learned): Set<TalentFlag> {
  const out = new Set<TalentFlag>();
  for (const t of form.talents) if (isLearned(t, learned)) for (const f of t.flags ?? []) out.add(f);
  return out;
}

/** сколько узлов выбрано в колонке (ветке) */
export function picksInBranch(form: FormDef, learned: Learned, col: number): number {
  return form.talents.filter((t) => t.col === col && !t.granted && learned[t.id]).length;
}

/**
 * Лимит карт Human Memory в колоде скрытой формы (docs/COMBAT.md §10):
 * 2 + сумма memory изученных узлов (Resist +1, Embrace −1), не меньше 0.
 */
export function humanMemoryLimit(form: FormDef, learned: Learned): number {
  if (form.branch !== "ENTITY") return 0;
  if (talentFlags(form, learned).has("negatives_attack")) return 0;
  const delta = form.talents.filter((t) => isLearned(t, learned)).reduce((a, t) => a + (t.memory || 0), 0);
  return Math.max(0, 2 + delta);
}
