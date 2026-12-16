import { talentPoints } from "./constants";
import { scaleStats } from "./formulas";
import type { FormDef, SkillMod, StatBlock, TalentNode } from "./types";

/**
 * Дерево талантов: проверка «можно ли вложить очко», статы и модификаторы скиллов по рангам.
 * Чистые функции — одни и те же на сервере и в окне талантов.
 */

export type Learned = Record<string, number>;

export function spentPoints(learned: Learned): number {
  return Object.values(learned).reduce((a, b) => a + b, 0);
}

export function freePoints(level: number, learned: Learned): number {
  return talentPoints(level) - spentPoints(learned);
}

export type TalentState = "maxed" | "available" | "locked";

/** Можно ли вложить очко в узел; reason — почему нельзя */
export function talentState(node: TalentNode, form: FormDef, learned: Learned, level: number): { state: TalentState; reason?: string } {
  const rank = learned[node.id] || 0;
  if (rank >= node.maxRank) return { state: "maxed" };
  if (level < node.level) return { state: "locked", reason: `Нужен ${node.level} уровень` };
  const missing = (node.requires || []).filter((r) => !learned[r]);
  if (missing.length) {
    const names = missing.map((id) => form.talents.find((t) => t.id === id)?.name ?? id);
    return { state: "locked", reason: `Сначала: ${names.join(", ")}` };
  }
  if (freePoints(level, learned) <= 0) return { state: "locked", reason: "Нет свободных очков" };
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
      const cur = (out[skill] ??= { dmgPct: 0, delayPct: 0, manaPct: 0 });
      cur.dmgPct += (m.dmgPct || 0) * r;
      cur.delayPct += (m.delayPct || 0) * r;
      cur.manaPct += (m.manaPct || 0) * r;
    }
  }
  return out;
}

/** Узлы, которые после сброса одного узла остались бы без опоры (для каскадного сброса) */
export function orphanedAfter(form: FormDef, learned: Learned): string[] {
  return form.talents.filter((t) => learned[t.id] && (t.requires || []).some((r) => !learned[r])).map((t) => t.id);
}
