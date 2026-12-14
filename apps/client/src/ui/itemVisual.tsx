import { ItemCard, type ItemStat, type Rarity } from "@twilka/ui";
import { ITEMS, type ItemDef, type ItemInstance } from "@twilka/shared";

const CATEGORY_LABEL: Record<string, string> = {
  WEAPON: "Оружие",
  OFFHAND: "Левая рука",
  ARMOR: "Броня",
  HELMET: "Шлем",
  SHOULDERS: "Наплечники",
  BOOTS: "Сапоги",
  ARTIFACT: "Артефакт",
  CONSUMABLE: "Расходник",
  MATERIAL: "Материал",
  TRANSFORMATION_ITEM: "Сущность",
};

const CATEGORY_ICON: Record<string, string> = {
  WEAPON: "🗡️",
  OFFHAND: "🛡️",
  ARMOR: "🥋",
  HELMET: "🪖",
  SHOULDERS: "🎽",
  BOOTS: "🥾",
  ARTIFACT: "💍",
  CONSUMABLE: "🧪",
  MATERIAL: "🪨",
  TRANSFORMATION_ITEM: "💀",
};

export function itemRarity(def: ItemDef): Rarity {
  if (def.category === "TRANSFORMATION_ITEM") return "artifact";
  return (def.rarity as Rarity) || "common";
}

export function ItemIcon({ def, size = 26 }: { def: ItemDef; size?: number }) {
  return (
    <span className="item-ico" style={{ fontSize: size }}>
      {def.icon || CATEGORY_ICON[def.category] || "❔"}
    </span>
  );
}

function statList(def: ItemDef, cmp?: ItemDef): ItemStat[] {
  const s = def.stats || {};
  const c = cmp?.stats || {};
  const out: ItemStat[] = [];
  const add = (label: string, key: keyof typeof s, suffix = "") => {
    const v = s[key] || 0;
    const o = c[key] || 0;
    if (!v && !o) return;
    out.push({ label, value: `${v}${suffix}`, delta: cmp ? v - o : undefined });
  };
  add("Атака", "atk");
  add("Защита", "def");
  add("Здоровье", "hp");
  add("Мана", "mp");
  add("Крит", "crit", "%");
  add("Скор. атаки", "atkSpeed", "%");
  add("Скор. бега", "moveSpeed", "%");
  if (def.weapon) out.push({ label: "Удар раз в", value: `${(def.weapon.interval / 1000).toFixed(1)} с` }, { label: "Дальность", value: def.weapon.range });
  if (def.use?.heal) out.push({ label: "Лечит", value: def.use.heal });
  if (def.use?.mana) out.push({ label: "Мана", value: `+${def.use.mana}` });
  return out;
}

/** Карточка предмета для подсказок; если передан надетый предмет того же слота — показывает разницу */
export function itemCard(inst: ItemInstance, equipped?: ItemInstance[]) {
  const def = ITEMS[inst.itemId];
  if (!def) return null;
  let cmp: ItemDef | undefined;
  if (inst.storage === "BACKPACK" && equipped) {
    const same = equipped.find((e) => ITEMS[e.itemId]?.category === def.category);
    cmp = same ? ITEMS[same.itemId] : undefined;
  }
  const kind = [CATEGORY_LABEL[def.category], def.hands === "TWO_HAND" ? "двуручное" : ""].filter(Boolean).join(", ");
  return (
    <ItemCard
      name={def.name}
      rarity={itemRarity(def)}
      icon={<ItemIcon def={def} size={22} />}
      kind={kind}
      stats={statList(def, cmp)}
      weight={def.weight}
      size={[def.gridW, def.gridH]}
      description={def.use?.transform ? "Поглотите, чтобы принять облик этой сущности." : undefined}
    />
  );
}
