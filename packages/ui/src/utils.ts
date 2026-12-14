export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "artifact";

export const RARITY_LABEL: Record<Rarity, string> = {
  common: "Обычный",
  uncommon: "Необычный",
  rare: "Редкий",
  epic: "Эпический",
  artifact: "Артефакт",
};

export function rarityClass(r?: Rarity) {
  return `wc-rarity--${r || "common"}`;
}
