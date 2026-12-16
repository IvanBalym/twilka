export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "artifact";

export const RARITY_LABEL: Record<Rarity, string> = {
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  epic: "Epic",
  artifact: "Artifact",
};

export function rarityClass(r?: Rarity) {
  return `wc-rarity--${r || "common"}`;
}
