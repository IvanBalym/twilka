import { ItemCard, type ItemStat, type Rarity } from "@twilka/ui";
import i18n, { cdesc, cn } from "../i18n";
import { ITEMS, SKILLS, scaleStats, shapeSize, tierMult, tierOf, type ItemDef, type ItemInstance, type StatBlock, type StatId } from "@twilka/shared";

/** Подписи статов; pct — показывать в процентах */
export const STAT_LABEL: Partial<Record<StatId, { label: string; pct?: boolean }>> = {
  str: { label: "Strength" },
  agi: { label: "Agility" },
  int: { label: "Intellect" },
  hp: { label: "Max HP" },
  mp: { label: "Max mana" },
  ad: { label: "Attack (AD)" },
  ap: { label: "Magic (AP)" },
  armor: { label: "Armor" },
  haste: { label: "Haste", pct: true },
  moveSpeed: { label: "Move speed" },
  crit: { label: "Crit", pct: true },
  critDmg: { label: "Crit damage", pct: true },
  dodge: { label: "Dodge", pct: true },
  hpRegen: { label: "HP regen/s" },
  mpRegen: { label: "Mana regen/s" },
  lifesteal: { label: "Lifesteal", pct: true },
  poisonChance: { label: "Poison chance", pct: true },
  combatDrain: { label: "HP/s in combat (curse)" },
  hpPct: { label: "Max HP", pct: true },
  mpPct: { label: "Max mana", pct: true },
  adPct: { label: "AD", pct: true },
  apPct: { label: "AP", pct: true },
  moveSpeedPct: { label: "Move speed", pct: true },
  manaCostPct: { label: "Mana cost", pct: true },
  negDelayPct: { label: "Negative card delay", pct: true },
  dmgVsSlowedPct: { label: "Damage vs slowed", pct: true },
  combatMoveSpeedPct: { label: "Move speed in combat", pct: true },
  rhythm: { label: "Rhythm: every 3rd tick faster", pct: true },
  shuffleHealPct: { label: "Heal on shuffle", pct: true },
  shuffleHaste: { label: "Haste on shuffle", pct: true },
  cycleHealPct: { label: "Heal per cycle", pct: true },
};

export const TAG_LABEL: Record<string, string> = {
  WEAPON: "Weapon",
  ARMOR: "Armor",
  METAL: "Metal",
  FIRE: "Fire",
  POISON: "Poison",
  BONE: "Bone",
  RUNE: "Rune",
  MAGIC: "Magic",
  ALCHEMY: "Alchemy",
  CURSED: "Cursed",
  TROPHY: "Trophy",
  NATURE: "Nature",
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
    .map((k) => ({ label: cn(STAT_LABEL[k]?.label ?? k), value: fmtStat(k, b[k]!), neg: (b[k] || 0) < 0 }));
}

export function itemRarity(def: ItemDef): Rarity {
  if (def.rarity === "legendary") return "artifact";
  return (def.rarity as Rarity) || "common";
}

// Row-major slots in sources/nightfall/items.webp. IDs are stable across locales.
const itemSlots: Record<string, number> = {
  item_rusty_cleaver: 0,
  item_ember_whetstone: 1,
  item_cracked_buckler: 2,
  item_forest_bile: 3,
  item_satyr_bone_bracer: 4,
  item_haste_rune: 5,
  item_chieftain_blade: 6,
  item_ancient_satyr_head: 7,
  item_oak_staff: 8,
  item_bone_dagger: 9,
  item_iron_plate: 10,
  item_wormwood: 11,
  item_moss_charm: 12,
  health_potion: 13,
  mana_potion: 14,
  bone_fragment: 15,
  grave_dust: 16,
};

export function ItemIcon({ def, size = 26 }: { def: ItemDef; size?: number }) {
  const slot = itemSlots[def.id];
  if (slot !== undefined) {
    return <span role="img" aria-label={cn(def.name)} style={{
      display: "inline-block", verticalAlign: "middle", width: size, height: size, borderRadius: 3,
      backgroundImage: 'url("/assets/models/ui/items.webp")', backgroundSize: "500% 400%",
      backgroundPosition: `${(slot % 5) * 25}% ${Math.floor(slot / 5) * 100 / 3}%`,
    }} />;
  }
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
    ...(def.category === "GEAR" ? [{ label: i18n.t("item.tier"), value: <span className="stat-tier">{TIER_ROMAN[tier - 1]}{tier < 3 ? ` · ${i18n.t("item.merge")}` : ` · ${i18n.t("item.max")}`}</span> }] : []),
    ...statLines(scaleStats(def.stats, tierMult(inst))).map((l) => ({ label: l.label, value: <span className={l.neg ? "stat-neg" : "stat-pos"}>{l.value}</span> })),
    ...statLines(def.negativeStats).map((l) => ({ label: l.label, value: <span className="stat-neg">{l.value}</span> })),
  ];
  if (def.use?.heal) stats.push({ label: i18n.t("item.heals"), value: def.use.heal });
  if (def.use?.mana) stats.push({ label: i18n.t("item.mana"), value: `+${def.use.mana}` });
  const sz = shapeSize(def.id, inst.rot || 0);
  const kind = def.category === "GEAR" ? (def.tags || []).map((t) => cn(TAG_LABEL[t] ?? t)).join(" · ") : def.category === "CONSUMABLE" ? i18n.t("item.consumable") : i18n.t("item.material");
  const syn = (def.synergy || [])
    .map((r) => `★ ${cn(r.text)}${r.grantsSkillId && SKILLS[r.grantsSkillId] ? ` (${cdesc(`skill.${r.grantsSkillId}`, SKILLS[r.grantsSkillId].description)})` : ""}`)
    .join("\n");
  const description = [syn, cn(def.description), def.visualOverride ? i18n.t("item.looks") : ""].filter(Boolean).join("\n");
  return (
    <ItemCard
      name={tier > 1 ? `${cn(def.name)} ${TIER_ROMAN[tier - 1]}` : cn(def.name)}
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

/** Draw once in the unrotated footprint, then rotate around the bounding box centre. */
export function GridArt({ def, rot }: { def: ItemDef; rot: number }) {
  const { w, h } = shapeSize(def.id);
  const { w: cols, h: rows } = shapeSize(def.id, rot);
  const custom = w !== h || def.id === "item_satyr_bone_bracer";
  const slot = itemSlots[def.id];
  const angle = rot * 90;
  const name = cn(def.name);
  return (
    <span role="img" aria-label={name} style={{
      position: "absolute", left: "50%", top: "50%", pointerEvents: "none",
      width: `${100 * w / cols}%`, height: `${100 * h / rows}%`,
      transform: `translate(-50%, -50%) rotate(${angle}deg)`,
      clipPath: def.id === "item_satyr_bone_bracer" ? "polygon(0 0,50% 0,50% 50%,100% 50%,100% 100%,0 100%)" : undefined,
    }}>
      {custom ? <img src={`/assets/models/ui/gear/${def.id}.webp`} alt="" draggable={false}
        style={{ position: "absolute", inset: 3, width: "calc(100% - 6px)", height: "calc(100% - 6px)", objectFit: "fill" }} />
        : slot !== undefined ? <span style={{
          position: "absolute", inset: 3, backgroundImage: 'url("/assets/models/ui/items.webp")',
          backgroundSize: "500% 400%", backgroundPosition: `${slot % 5 * 25}% ${Math.floor(slot / 5) * 100 / 3}%`,
          borderRadius: 3,
        }} /> : <ItemIcon def={def} />}
    </span>
  );
}
