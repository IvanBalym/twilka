import { BACKPACK_H, BACKPACK_W, MAX_TIER, RARITY_VALUE, SELL_RATIO, TIER_MULT } from "./constants";
import { ITEMS, TAG_SETS } from "./data";
import { addStats, scaleStats } from "./formulas";
import type { ItemDef, ItemInstance, ItemTag, StatBlock, StorageType } from "./types";

/**
 * Тетрис-сетки: формы предметов, поворот, размещение и звёзды синергии.
 * Один и тот же код работает на сервере (валидация, статы) и на клиенте (подсветка).
 */

export type Pt = [number, number];

/** Поворот точки на 90° по часовой внутри формы из rows строк: (x, y) → (rows-1-y, x) */
function rot90(p: Pt, rows: number): Pt {
  return [rows - 1 - p[1], p[0]];
}

function shapeOf(itemId: string): number[][] {
  return ITEMS[itemId]?.shape ?? [[1]];
}

/** Повернуть набор точек (клетки и звёзды поворачиваются одинаково) */
function rotatePts(pts: Pt[], shape: number[][], rot: number): Pt[] {
  let rows = shape.length;
  let cols = Math.max(...shape.map((r) => r.length));
  let out = pts;
  for (let i = 0; i < ((rot % 4) + 4) % 4; i++) {
    out = out.map((p) => rot90(p, rows));
    [rows, cols] = [cols, rows];
  }
  return out;
}

/** Клетки предмета (относительно левого верхнего угла) с учётом поворота */
export function shapeCells(itemId: string, rot = 0): Pt[] {
  const shape = shapeOf(itemId);
  const pts: Pt[] = [];
  shape.forEach((row, y) => row.forEach((v, x) => v && pts.push([x, y])));
  return rotatePts(pts, shape, rot);
}

export function shapeSize(itemId: string, rot = 0): { w: number; h: number } {
  const cells = shapeCells(itemId, rot);
  return { w: Math.max(...cells.map((c) => c[0])) + 1, h: Math.max(...cells.map((c) => c[1])) + 1 };
}

/** Звёзды правила синергии с учётом поворота (относительно угла предмета) */
export function starCells(itemId: string, ruleIdx: number, rot = 0): Pt[] {
  const rule = ITEMS[itemId]?.synergy?.[ruleIdx];
  if (!rule) return [];
  return rotatePts(
    rule.offsets.map((o) => [o.dx, o.dy] as Pt),
    shapeOf(itemId),
    rot,
  );
}

const key = (x: number, y: number) => `${x},${y}`;

export interface GridSpec {
  storage: StorageType;
  w: number;
  h: number;
}

export const BACKPACK_GRID: GridSpec = { storage: "BACKPACK", w: BACKPACK_W, h: BACKPACK_H };

/** Занятость клеток сетки: "x,y" → id экземпляра */
export function occupancy(items: ItemInstance[], storage: StorageType, ignoreId?: string): Map<string, string> {
  const occ = new Map<string, string>();
  for (const it of items) {
    if (it.storage !== storage || it.id === ignoreId || it.x == null || it.y == null) continue;
    for (const [cx, cy] of shapeCells(it.itemId, it.rot || 0)) occ.set(key(it.x + cx, it.y + cy), it.id);
  }
  return occ;
}

/** Можно ли положить предмет в клетку (x, y) левым верхним углом */
export function canPlace(items: ItemInstance[], itemId: string, x: number, y: number, rot: number, grid: GridSpec, ignoreId?: string): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  const occ = occupancy(items, grid.storage, ignoreId);
  for (const [cx, cy] of shapeCells(itemId, rot)) {
    const gx = x + cx, gy = y + cy;
    if (gx < 0 || gy < 0 || gx >= grid.w || gy >= grid.h) return false;
    if (occ.has(key(gx, gy))) return false;
  }
  return true;
}

/** Первое свободное место (перебирая повороты) */
export function findFreeSpot(items: ItemInstance[], itemId: string, grid: GridSpec, ignoreId?: string): { x: number; y: number; rot: number } | null {
  for (const rot of [0, 1, 2, 3]) {
    for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) if (canPlace(items, itemId, x, y, rot, grid, ignoreId)) return { x, y, rot };
  }
  return null;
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

export const isGear = (d: ItemDef | undefined) => d?.category === "GEAR";

export const tierOf = (it: { tier?: number }) => Math.min(MAX_TIER, Math.max(1, it.tier || 1));
export const tierMult = (it: { tier?: number }) => TIER_MULT[tierOf(it) - 1];

/** Можно ли слить два экземпляра: один предмет, один ранг, снаряжение, ранг ниже максимума */
export function canMerge(a: ItemInstance, b: ItemInstance): boolean {
  return a.id !== b.id && a.itemId === b.itemId && tierOf(a) === tierOf(b) && tierOf(a) < MAX_TIER && isGear(ITEMS[a.itemId]);
}

// ---------------------------------------------------------------- продажа и выбрасывание

/** Ключевые предметы (трофей для ритуала формы) нельзя продать или выбросить */
export const isKeyItem = (d: ItemDef | undefined) => !!d?.unlocksForm;

/** Цена скупки одной штуки: доля цены (или стоимости по редкости); ранг удваивает — это два слитых предмета */
export function sellPriceEach(it: { itemId: string; tier?: number }): number {
  const def = ITEMS[it.itemId];
  if (!def || isKeyItem(def)) return 0;
  const base = def.price ?? (def.category === "GEAR" ? RARITY_VALUE[def.rarity ?? "common"] : 2);
  return Math.max(1, Math.floor(base * SELL_RATIO * 2 ** (tierOf(it) - 1)));
}

// ---------------------------------------------------------------- синергии

export interface StarState {
  x: number;
  y: number;
  /** id предмета в клетке, если его тег подходит */
  filledBy: string | null;
}

export interface SynergyState {
  instId: string;
  ruleIdx: number;
  active: boolean;
  /** сколько разных соседей подошло (для mode=each) */
  count: number;
  stars: StarState[];
  text: string;
}

export interface TagSetState {
  tag: ItemTag;
  have: number;
  need: number;
  active: boolean;
  text: string;
}

export interface GridResult {
  /** суммарные статы от поля: предметы, синергии, сеты */
  stats: StatBlock;
  synergies: SynergyState[];
  /** скиллы, открытые синергиями (для Сиквенса) */
  grantedSkills: { skillId: string; instId: string }[];
  sets: TagSetState[];
  /** визуал: оружие и ауры редких предметов */
  weaponModel: string | null;
  overrideWeapon: string | null;
  auras: string[];
}

/** Полный расчёт активного поля */
export function computeGrid(active: ItemInstance[]): GridResult {
  const items = active.filter((i) => i.storage === "ACTIVE" && i.x != null && i.y != null && ITEMS[i.itemId]);
  const occ = occupancy(items, "ACTIVE");
  const byId = new Map(items.map((i) => [i.id, i]));
  const synergies: SynergyState[] = [];
  const blocks: StatBlock[] = [];
  const grantedSkills: GridResult["grantedSkills"] = [];
  const negRemoved = new Set<string>();
  const boosts: { target: string; pct: number }[] = [];

  for (const it of items) {
    const def = ITEMS[it.itemId];
    (def.synergy || []).forEach((rule, ruleIdx) => {
      const stars: StarState[] = starCells(it.itemId, ruleIdx, it.rot || 0).map(([sx, sy]) => {
        const x = it.x! + sx, y = it.y! + sy;
        const other = occ.get(key(x, y));
        const ok = other && other !== it.id && (ITEMS[byId.get(other)!.itemId].tags || []).some((t) => rule.requiredTags.includes(t));
        return { x, y, filledBy: ok ? other! : null };
      });
      const filled = stars.filter((s) => s.filledBy);
      const neighbors = [...new Set(filled.map((s) => s.filledBy!))];
      const mode = rule.mode ?? "any";
      const active = mode === "all" ? filled.length === stars.length && stars.length > 0 : filled.length > 0;
      const count = mode === "each" ? neighbors.length : active ? 1 : 0;
      synergies.push({ instId: it.id, ruleIdx, active, count, stars, text: rule.text });
      if (!active) return;
      if (rule.bonusStats) blocks.push(scaleStats(rule.bonusStats, count * tierMult(it)));
      if (rule.removeNegativeStats) negRemoved.add(it.id);
      if (rule.grantsSkillId) grantedSkills.push({ skillId: rule.grantsSkillId, instId: it.id });
      if (rule.boostNeighborsPct) for (const n of neighbors) boosts.push({ target: n, pct: rule.boostNeighborsPct });
    });
  }

  for (const it of items) {
    const def = ITEMS[it.itemId];
    // ранг усиливает только плюсы
    blocks.push(scaleStats(def.stats, tierMult(it)));
    if (!negRemoved.has(it.id)) blocks.push(def.negativeStats || {});
  }
  for (const b of boosts) {
    const target = byId.get(b.target)!;
    const st = scaleStats(ITEMS[target.itemId].stats, tierMult(target));
    blocks.push({ ad: (st.ad || 0) * b.pct, ap: (st.ap || 0) * b.pct });
  }

  // сеты по тегам: «3 предмета BONE — …»
  const tagCount = new Map<ItemTag, number>();
  for (const it of items) for (const t of ITEMS[it.itemId].tags || []) tagCount.set(t, (tagCount.get(t) || 0) + 1);
  const sets: TagSetState[] = TAG_SETS.map((s) => {
    const have = tagCount.get(s.tag) || 0;
    const active = have >= s.count;
    if (active) blocks.push(s.stats);
    return { tag: s.tag, have, need: s.count, active, text: s.text };
  });

  // визуал: легендарное оружие перекрывает; иначе — первое оружие на поле (сверху вниз, слева направо)
  const sorted = [...items].sort((a, b) => a.y! - b.y! || a.x! - b.x!);
  let overrideWeapon: string | null = null;
  let weaponModel: string | null = null;
  const auras: string[] = [];
  for (const it of sorted) {
    const def = ITEMS[it.itemId];
    const v = def.visualOverride;
    if (v?.weaponModel && !overrideWeapon) overrideWeapon = v.weaponModel;
    if (v?.vfxAuraId) auras.push(v.vfxAuraId);
    if (v?.attachment) auras.push(v.attachment);
    if (!weaponModel && def.model && (def.tags || []).includes("WEAPON")) weaponModel = def.model;
  }

  return { stats: addStats(...blocks), synergies, grantedSkills, sets, weaponModel, overrideWeapon, auras };
}
