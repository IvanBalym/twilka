import { ItemCard, type ItemStat, type Rarity } from "@twilka/ui";
import { ITEMS, SKILLS, scaleStats, shapeSize, tierMult, tierOf, type ItemDef, type ItemInstance, type StatBlock, type StatId } from "@twilka/shared";

/** Подписи статов; pct — показывать в процентах */
export const STAT_LABEL: Partial<Record<StatId, { label: string; pct?: boolean }>> = {
  str: { label: "Сила" },
  agi: { label: "Ловкость" },
  int: { label: "Интеллект" },
  hp: { label: "Макс. HP" },
  mp: { label: "Макс. мана" },
  ad: { label: "Атака (AD)" },
  ap: { label: "Магия (AP)" },
  armor: { label: "Броня" },
  haste: { label: "Haste", pct: true },
  moveSpeed: { label: "Скорость бега" },
  crit: { label: "Крит", pct: true },
  critDmg: { label: "Крит. урон", pct: true },
  dodge: { label: "Уклонение", pct: true },
  hpRegen: { label: "Реген HP/с" },
  mpRegen: { label: "Реген маны/с" },
  lifesteal: { label: "Вампиризм", pct: true },
  poisonChance: { label: "Шанс яда", pct: true },
  combatDrain: { label: "HP/с в бою (проклятие)" },
  hpPct: { label: "Макс. HP", pct: true },
  mpPct: { label: "Макс. мана", pct: true },
  adPct: { label: "AD", pct: true },
  apPct: { label: "AP", pct: true },
  moveSpeedPct: { label: "Скорость бега", pct: true },
  manaCostPct: { label: "Стоимость маны", pct: true },
  negDelayPct: { label: "Задержка негативных карт", pct: true },
  dmgVsSlowedPct: { label: "Урон по замедленным", pct: true },
  combatMoveSpeedPct: { label: "Скорость бега в бою", pct: true },
  rhythm: { label: "Ритм: каждый 3-й тик быстрее", pct: true },
  shuffleHealPct: { label: "Лечение при перетасовке", pct: true },
  shuffleHaste: { label: "Haste при перетасовке", pct: true },
  cycleHealPct: { label: "Лечение за цикл", pct: true },
};

export const TAG_LABEL: Record<string, string> = {
  WEAPON: "Оружие",
  ARMOR: "Броня",
  METAL: "Металл",
  FIRE: "Огонь",
  POISON: "Яд",
  BONE: "Кость",
  RUNE: "Руна",
  MAGIC: "Магия",
  ALCHEMY: "Алхимия",
  CURSED: "Проклятие",
  TROPHY: "Трофей",
  NATURE: "Природа",
};

export function fmtStat(k: StatId, v: number): string {
  const meta = STAT_LABEL[k];
  const sign = v > 0 ? "+" : "−";
  const abs = Math.abs(v);
  const num = meta?.pct ? `${Math.round(abs * 1000) / 10}%` : `${Math.round(abs * 10) / 10}`;
  return `${sign}${num}`;
}

export function statLines(b: StatBlock | undefined): { label: string; value: string; neg: boolean }[] {
  if (!b) return [];
  return (Object.keys(b) as StatId[])
    .filter((k) => b[k])
    .map((k) => ({ label: STAT_LABEL[k]?.label ?? k, value: fmtStat(k, b[k]!), neg: (b[k] || 0) < 0 }));
}

export function itemRarity(def: ItemDef): Rarity {
  if (def.rarity === "legendary") return "artifact";
  return (def.rarity as Rarity) || "common";
}

export function ItemIcon({ def, size = 26 }: { def: ItemDef; size?: number }) {
  return (
    <span className="item-ico" style={{ fontSize: size }}>
      {def.icon || (def.category === "CONSUMABLE" ? "🧪" : def.category === "MATERIAL" ? "🪨" : "❔")}
    </span>
  );
}

/** Карточка предмета: плюсы, минусы, теги, синергия, выдаваемый скилл */
export const TIER_ROMAN = ["I", "II", "III"];

export function itemCard(inst: Pick<ItemInstance, "itemId"> & { rot?: number; tier?: number }) {
  const def = ITEMS[inst.itemId];
  if (!def) return null;
  const tier = tierOf(inst);
  const stats: ItemStat[] = [
    ...(def.category === "GEAR" ? [{ label: "Ранг", value: <span className="stat-tier">{TIER_ROMAN[tier - 1]}{tier < 3 ? " · слей с таким же" : " · максимум"}</span> }] : []),
    ...statLines(scaleStats(def.stats, tierMult(inst))).map((l) => ({ label: l.label, value: <span className={l.neg ? "stat-neg" : "stat-pos"}>{l.value}</span> })),
    ...statLines(def.negativeStats).map((l) => ({ label: l.label, value: <span className="stat-neg">{l.value}</span> })),
  ];
  if (def.use?.heal) stats.push({ label: "Лечит", value: def.use.heal });
  if (def.use?.mana) stats.push({ label: "Мана", value: `+${def.use.mana}` });
  const sz = shapeSize(def.id, inst.rot || 0);
  const kind = def.category === "GEAR" ? (def.tags || []).map((t) => TAG_LABEL[t] ?? t).join(" · ") : def.category === "CONSUMABLE" ? "Расходник" : "Материал";
  const syn = (def.synergy || [])
    .map((r) => `★ ${r.text}${r.grantsSkillId && SKILLS[r.grantsSkillId] ? ` (${SKILLS[r.grantsSkillId].description})` : ""}`)
    .join("\n");
  const description = [syn, def.description, def.visualOverride ? "Меняет облик героя на активном поле." : ""].filter(Boolean).join("\n");
  return (
    <ItemCard
      name={tier > 1 ? `${def.name} ${TIER_ROMAN[tier - 1]}` : def.name}
      rarity={itemRarity(def)}
      icon={<ItemIcon def={def} size={22} />}
      kind={kind}
      stats={stats}
      weight={def.weight}
      size={[sz.w, sz.h]}
      description={description || undefined}
    />
  );
}
