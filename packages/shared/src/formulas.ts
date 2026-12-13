import type { DerivedStats, FormDef, ItemDef, Stats3 } from "./types";
import { BASE_MOVE_SPEED } from "./constants";

/**
 * Дефолтные формулы. Значения намеренно умеренные — правьте здесь,
 * клиент и сервер используют одну и ту же реализацию.
 */
export function baseStatsAt(form: FormDef, level: number, allocated: Stats3): Stats3 {
  const l = Math.max(0, level - 1);
  return {
    str: form.baseStats.str + form.statsPerLevel.str * l + (allocated.str || 0),
    agi: form.baseStats.agi + form.statsPerLevel.agi * l + (allocated.agi || 0),
    int: form.baseStats.int + form.statsPerLevel.int * l + (allocated.int || 0),
  };
}

export function computeDerived(form: FormDef, level: number, allocated: Stats3, equipped: ItemDef[]): DerivedStats {
  const s = baseStatsAt(form, level, allocated);
  let eqAtk = 0, eqDef = 0, eqHp = 0, eqMp = 0, eqCrit = 0, eqAs = 0, eqMs = 0, eqDodge = 0;
  let weapon: ItemDef | undefined;
  for (const it of equipped) {
    const st = it.stats || {};
    eqAtk += st.atk || 0;
    eqDef += st.def || 0;
    eqHp += st.hp || 0;
    eqMp += st.mp || 0;
    eqCrit += st.crit || 0;
    eqAs += st.atkSpeed || 0;
    eqMs += st.moveSpeed || 0;
    eqDodge += st.dodge || 0;
    if (it.category === "WEAPON" && !weapon) weapon = it;
  }
  const baseInterval = weapon?.weapon?.interval ?? 1400;
  return {
    ...s,
    maxHp: Math.round(60 + level * 10 + s.str * 5 + eqHp),
    maxMp: Math.round(20 + level * 4 + s.int * 4 + eqMp),
    atk: Math.round((2 + eqAtk + s.str * 1.2) * 10) / 10,
    spell: Math.round((s.int * 1.5 + eqAtk * 0.5) * 10) / 10,
    def: Math.round((eqDef + s.agi * 0.2) * 10) / 10,
    crit: Math.min(0.5, 0.05 + s.agi * 0.002 + eqCrit / 100),
    dodge: Math.min(0.3, eqDodge / 100),
    attackIntervalMs: Math.round(baseInterval / (1 + s.agi * 0.008 + eqAs / 100)),
    range: weapon?.weapon?.range ?? 1.6,
    school: weapon?.weapon?.school ?? "phys",
    moveSpeed: BASE_MOVE_SPEED * (1 + eqMs / 100),
    maxWeight: Math.round(25 + s.str * 2),
    hpRegen: 0.5 + level * 0.15,
    mpRegen: 0.8 + s.int * 0.08,
  };
}

/** Опыт, нужный для перехода с level на level+1 */
export function expToNext(level: number): number {
  return Math.round(40 * Math.pow(level, 1.7));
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
