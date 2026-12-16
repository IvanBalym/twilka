import type { FinalStats, FormDef, StatBlock, StatId } from "./types";
import { HASTE_MIN_DELAY_MS } from "./constants";

/** Сложить куски статов */
export function addStats(...blocks: (StatBlock | undefined)[]): StatBlock {
  const out: StatBlock = {};
  for (const b of blocks) {
    if (!b) continue;
    for (const k in b) {
      const key = k as StatId;
      out[key] = (out[key] || 0) + (b[key] || 0);
    }
  }
  return out;
}

export function scaleStats(b: StatBlock | undefined, k: number): StatBlock {
  const out: StatBlock = {};
  if (!b) return out;
  for (const key in b) out[key as StatId] = (b[key as StatId] || 0) * k;
  return out;
}

/** Статы формы на уровне (база + рост за уровни) */
export function formStatsAt(form: FormDef, level: number): StatBlock {
  return addStats(form.baseStats, scaleStats(form.statsPerLevel, Math.max(0, level - 1)));
}

/**
 * Итоговые статы: Сумма(форма, таланты, предметы, синергии, сеты, баффы) →
 * атрибуты добавляют свои бонусы → проценты применяются к итогам.
 * Сила: +3 HP и +1 AD; Ловкость: +0.5% Haste и +0.3% крита; Интеллект: +3 маны и +1 AP.
 */
export function computeStats(...blocks: (StatBlock | undefined)[]): FinalStats {
  const s = addStats(...blocks);
  const g = (k: StatId) => s[k] || 0;
  const str = g("str"), agi = g("agi"), int = g("int");
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    str,
    agi,
    int,
    maxHp: Math.max(1, Math.round((g("hp") + str * 3) * (1 + g("hpPct")))),
    maxMp: Math.max(0, Math.round((g("mp") + int * 3) * (1 + g("mpPct")))),
    ad: r1(Math.max(0, (g("ad") + str) * (1 + g("adPct")))),
    ap: r1(Math.max(0, (g("ap") + int) * (1 + g("apPct")))),
    armor: r1(g("armor")),
    haste: Math.max(-0.5, g("haste") + agi * 0.005),
    moveSpeed: r1(Math.max(1, g("moveSpeed") * (1 + g("moveSpeedPct")))),
    crit: Math.min(0.75, 0.05 + g("crit") + agi * 0.003),
    critDmg: 1.5 + g("critDmg"),
    dodge: Math.min(0.5, g("dodge")),
    hpRegen: r1(g("hpRegen")),
    mpRegen: r1(g("mpRegen")),
    lifesteal: g("lifesteal"),
    poisonChance: Math.min(1, g("poisonChance")),
    combatDrain: g("combatDrain"),
    manaCostPct: g("manaCostPct"),
    negDelayPct: g("negDelayPct"),
    dmgVsSlowedPct: g("dmgVsSlowedPct"),
    combatMoveSpeedPct: g("combatMoveSpeedPct"),
    rhythm: g("rhythm"),
    shuffleHealPct: g("shuffleHealPct"),
    shuffleHaste: g("shuffleHaste"),
    cycleHealPct: g("cycleHealPct"),
    maxWeight: Math.round(30 + str * 2),
  };
}

/** Задержка скилла с учётом Haste; жёсткий нижний предел защищает сервер от бесконечных циклов */
export function effectiveDelay(delayMs: number, haste: number): number {
  return Math.max(HASTE_MIN_DELAY_MS, Math.round(delayMs / Math.max(0.2, 1 + haste)));
}

/** Опыт, нужный для перехода с level на level+1 */
/** Для тестирования опыта нужно в 3 раза меньше */
export const EXP_TEST_DIVISOR = 3;

export function expToNext(level: number): number {
  return Math.max(1, Math.round((40 * Math.pow(level, 1.7)) / EXP_TEST_DIVISOR));
}

/** Снижение урона защитой */
export function mitigate(raw: number, def: number): number {
  return raw * (50 / (50 + Math.max(0, def)));
}

export function mobStatsAt(base: { hp: number; hpPerLevel: number; atk: number; atkPerLevel: number; def: number; defPerLevel: number; exp: number; expPerLevel: number; baseLevel: number }, level: number) {
  const l = Math.max(0, level - base.baseLevel);
  return {
    maxHp: Math.round(base.hp + base.hpPerLevel * l),
    atk: base.atk + base.atkPerLevel * l,
    def: base.def + base.defPerLevel * l,
    exp: Math.round(base.exp + base.expPerLevel * l),
  };
}

/** Множитель опыта от разницы уровней игрока и моба */
export function levelDiffExpMult(playerLevel: number, mobLevel: number): number {
  const diff = playerLevel - mobLevel;
  if (diff <= 2) return 1;
  if (diff <= 4) return 0.6;
  if (diff <= 6) return 0.3;
  return 0.1;
}
