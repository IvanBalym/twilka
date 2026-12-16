import type { Element, SkillDef, SkillKind, SkillTag, StatusId } from "./types";

/**
 * Стихии и статусы: цвета, иконки, имена — одни и те же на сервере, в HUD и во VFX.
 * Цвета совпадают с цветами крови штаммов из docs/LORE.md.
 */
export const ELEMENTS: Element[] = ["Fire", "Ice", "Acid", "Poison", "Seep"];

export const ELEMENT_COLOR: Record<Element, string> = {
  Fire: "#ff8a2a",
  Ice: "#7fd8ff",
  Acid: "#e6e23a",
  Poison: "#5ee05a",
  Seep: "#1c1a22",
};

/** какой статус стихия вешает на цель */
export const ELEMENT_STATUS: Record<Element, StatusId> = {
  Fire: "BURN",
  Ice: "CHILL",
  Acid: "ACID",
  Poison: "POISON",
  Seep: "OILED",
};

export interface StatusInfo {
  name: string;
  icon: string;
  color: string;
  /** негативный для носителя (рамка иконки) */
  debuff: boolean;
}

export const STATUS_INFO: Record<StatusId, StatusInfo> = {
  BURN: { name: "Burn", icon: "🔥", color: ELEMENT_COLOR.Fire, debuff: true },
  CHILL: { name: "Chill", icon: "❄️", color: ELEMENT_COLOR.Ice, debuff: true },
  FREEZE: { name: "Frozen", icon: "🧊", color: "#bdefff", debuff: true },
  ACID: { name: "Acid", icon: "🧪", color: ELEMENT_COLOR.Acid, debuff: true },
  POISON: { name: "Poison", icon: "☠️", color: ELEMENT_COLOR.Poison, debuff: true },
  OILED: { name: "Oiled", icon: "🛢️", color: "#8a7cff", debuff: true },
  BLEED: { name: "Bleed", icon: "🩸", color: "#e0303a", debuff: true },
  SLOW: { name: "Slow", icon: "🐌", color: "#9aa4b0", debuff: true },
  MARK: { name: "Mark", icon: "🎯", color: "#c07aff", debuff: true },
  STUN: { name: "Stun", icon: "💫", color: "#ffe066", debuff: true },
};

/** статусы героя (баффы/дебаффы), которых нет у мобов */
export type PlayerStatusId = StatusId | "HASTE" | "SPEED" | "CAST_SLOW" | "ARMOR" | "REGEN";
export const PLAYER_STATUS_INFO: Record<Exclude<PlayerStatusId, StatusId>, StatusInfo> = {
  HASTE: { name: "Haste", icon: "⚡", color: "#ffd23f", debuff: false },
  SPEED: { name: "Swift", icon: "💨", color: "#a6f0c6", debuff: false },
  CAST_SLOW: { name: "Casting", icon: "🌀", color: "#9aa4b0", debuff: true },
  ARMOR: { name: "Armored", icon: "🛡️", color: "#c9a04e", debuff: false },
  REGEN: { name: "Regenerating", icon: "💚", color: "#7dff8a", debuff: false },
};

export function statusInfo(id: string): StatusInfo | undefined {
  return (STATUS_INFO as Record<string, StatusInfo>)[id] ?? (PLAYER_STATUS_INFO as Record<string, StatusInfo>)[id];
}

export function skillKind(sk: SkillDef | undefined): SkillKind {
  return sk?.kind ?? "action";
}

export function skillTags(sk: SkillDef | undefined): SkillTag[] {
  return sk?.tags ?? [];
}

export function isElement(tag: string): tag is Element {
  return (ELEMENTS as string[]).includes(tag);
}

/** первая стихия среди тегов (для цвета снаряда) */
export function skillElement(sk: SkillDef | undefined): Element | undefined {
  return skillTags(sk).find(isElement);
}

/** мод цепляется к action с такими тегами? */
export function modApplies(appliesTo: SkillTag[] | undefined, tags: SkillTag[]): boolean {
  return !appliesTo || !appliesTo.length || appliesTo.some((t) => tags.includes(t));
}
