import { BACKPACK_H, BACKPACK_W } from "./constants";
import { ITEMS } from "./data";
import type { EquipSlot, ItemDef, ItemInstance } from "./types";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function itemSize(itemId: string): { w: number; h: number } {
  const d = ITEMS[itemId];
  return d ? { w: d.gridW, h: d.gridH } : { w: 1, h: 1 };
}

function overlaps(a: Rect, b: Rect) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Прямоугольники предметов рюкзака */
export function backpackRects(items: ItemInstance[], ignoreId?: string): (Rect & { id: string })[] {
  const out: (Rect & { id: string })[] = [];
  for (const it of items) {
    if (it.storage !== "BACKPACK" || it.id === ignoreId) continue;
    if (it.x == null || it.y == null) continue;
    const { w, h } = itemSize(it.itemId);
    out.push({ id: it.id, x: it.x, y: it.y, w, h });
  }
  return out;
}

/** Валидация тетрис-сетки: в границах и без пересечений */
export function canPlace(items: ItemInstance[], itemId: string, x: number, y: number, ignoreId?: string, gridW = BACKPACK_W, gridH = BACKPACK_H): boolean {
  const { w, h } = itemSize(itemId);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || y < 0 || x + w > gridW || y + h > gridH) return false;
  const r = { x, y, w, h };
  return !backpackRects(items, ignoreId).some((o) => overlaps(o, r));
}

export function findFreeSpot(items: ItemInstance[], itemId: string, ignoreId?: string): { x: number; y: number } | null {
  for (let y = 0; y < BACKPACK_H; y++) {
    for (let x = 0; x < BACKPACK_W; x++) {
      if (canPlace(items, itemId, x, y, ignoreId)) return { x, y };
    }
  }
  return null;
}

/** Какие слоты экипировки подходят предмету */
export function allowedSlots(def: ItemDef): EquipSlot[] {
  switch (def.category) {
    case "WEAPON":
      return def.offhandAllowed && def.hands !== "TWO_HAND" ? ["WEAPON", "OFFHAND"] : ["WEAPON"];
    case "OFFHAND":
      return ["OFFHAND"];
    case "HELMET":
      return ["HELMET"];
    case "ARMOR":
      return ["ARMOR"];
    case "SHOULDERS":
      return ["SHOULDERS"];
    case "BOOTS":
      return ["BOOTS"];
    case "ARTIFACT":
      return ["ARTIFACT_1", "ARTIFACT_2", "ARTIFACT_3"];
    default:
      return [];
  }
}

export function totalWeight(items: ItemInstance[]): number {
  let w = 0;
  for (const it of items) {
    if (it.storage === "ACCOUNT_STASH") continue;
    const d = ITEMS[it.itemId];
    if (d) w += d.weight * it.qty;
  }
  return Math.round(w * 10) / 10;
}
