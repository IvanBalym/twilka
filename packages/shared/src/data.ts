import type { FormDef, FormType, ItemDef, ItemTag, LootTable, MobDef, SkillDef, StatBlock, ZoneDef } from "./types";
import formsJson from "./data/forms.json";
import skillsJson from "./data/skills.json";
import itemsJson from "./data/items.json";
import mobsJson from "./data/mobs.json";
import lootJson from "./data/loot.json";
import zonesJson from "./data/zones.json";
import setsJson from "./data/sets.json";

/**
 * Весь игровой контент лежит в JSON (src/data/*.json) — его можно править руками
 * или позже отдавать из админки/БД. Здесь только типизированный доступ.
 */
export const FORMS = formsJson as unknown as Record<FormType, FormDef>;
export const SKILLS = skillsJson as unknown as Record<string, SkillDef>;
export const ITEMS = itemsJson as unknown as Record<string, ItemDef>;
export const MOBS = mobsJson as unknown as Record<string, MobDef>;
export const LOOT = lootJson as unknown as Record<string, LootTable>;
export const ZONES = zonesJson as unknown as Record<string, ZoneDef>;
/** Сеты по тегам на активном поле */
export const TAG_SETS = setsJson as unknown as { tag: ItemTag; count: number; stats: StatBlock; text: string }[];

/** Лут-карта Колоды: "card:<skillId>" */
export const CARD_PREFIX = "card:";
export const cardOf = (lootId: string) => (lootId.startsWith(CARD_PREFIX) ? lootId.slice(CARD_PREFIX.length) : null);

export function getItem(id: string): ItemDef {
  const d = ITEMS[id];
  if (!d) throw new Error(`Unknown item: ${id}`);
  return d;
}
export function getSkill(id: string): SkillDef | undefined {
  return SKILLS[id];
}
export function getForm(id: FormType): FormDef {
  return FORMS[id];
}
export function getMob(id: string): MobDef {
  const d = MOBS[id];
  if (!d) throw new Error(`Unknown mob: ${id}`);
  return d;
}
export function getZone(id: string): ZoneDef | undefined {
  return ZONES[id];
}
