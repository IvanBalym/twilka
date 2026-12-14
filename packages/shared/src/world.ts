import type { Circle, ZoneDef } from "./types";
import { UNIT_RADIUS } from "./constants";

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type PropKind = "spruce" | "tree" | "pine" | "rock" | "mushroom" | "model";

export interface ZoneProp {
  kind: PropKind;
  x: number;
  z: number;
  s: number;
  rot: number;
  /** блокирует движение */
  solid: boolean;
  /** для kind="model": id пропа из props.glb */
  model?: string;
  /** высота установки (факелы на стенах) */
  y?: number;
  /** радиус коллизии (для model) */
  r?: number;
}

/** Радиус коллизии ели при масштабе 1 — деревья смыкаются в непроходимую стену */
export const SPRUCE_RADIUS = 0.85;

const propCache = new Map<string, ZoneProp[]>();
const obstacleCache = new Map<string, ObstacleGrid>();

/** Зоны, где нельзя ставить декор: поляны + вокруг интерактивов/спавнов/построек */
function keepouts(zone: ZoneDef): Circle[] {
  const out: Circle[] = [...(zone.props.clearings || [])];
  for (const i of zone.interactables) out.push({ x: i.x, z: i.z, r: 4 });
  for (const p of Object.values(zone.spawnPoints)) out.push({ x: p.x, z: p.z, r: 3 });
  for (const s of zone.mobSpawns) out.push({ x: s.x, z: s.z, r: s.radius + 2.5 });
  for (const b of zone.buildings || []) out.push({ x: b.x, z: b.z, r: Math.max(b.w, b.d) * 0.75 + 1 });
  return out;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-6;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/**
 * Расстояние до проходимой области (тропы, поляны, интерактивы, спавны).
 * <= 0 — точка внутри проходимой области.
 */
export function walkableDistance(zone: ZoneDef, x: number, z: number): number {
  let best = Infinity;
  for (const c of keepouts(zone)) best = Math.min(best, Math.hypot(x - c.x, z - c.z) - c.r);
  for (const path of zone.props.forest?.paths || []) {
    const half = path.width / 2;
    for (let i = 0; i < path.points.length - 1; i++) {
      const [ax, az] = path.points[i];
      const [bx, bz] = path.points[i + 1];
      best = Math.min(best, distToSegment(x, z, ax, az, bx, bz) - half);
    }
  }
  return best;
}

/** Детерминированная генерация декора — одинаково на клиенте и сервере */
export function generateProps(zone: ZoneDef): ZoneProp[] {
  const cached = propCache.get(zone.id);
  if (cached) return cached;
  const rnd = mulberry32(zone.props.seed);
  const hw = zone.width / 2;
  const hd = zone.depth / 2;
  const props: ZoneProp[] = [];
  const ko = keepouts(zone);
  const inKeepout = (x: number, z: number) => ko.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < c.r * c.r);

  // 1) Лес: сетка с джиттером по всей зоне, кроме троп/полян. Глубже edgeDepth — не сажаем (там «массив»).
  const f = zone.props.forest;
  if (f) {
    for (let gz = -hd; gz <= hd + 0.01; gz += f.spacing) {
      for (let gx = -hw; gx <= hw + 0.01; gx += f.spacing) {
        const x = gx + (rnd() - 0.5) * f.spacing * f.jitter;
        const z = gz + (rnd() - 0.5) * f.spacing * f.jitter;
        const s = f.minScale + rnd() * (f.maxScale - f.minScale);
        const rot = rnd() * Math.PI * 2;
        const wd = walkableDistance(zone, x, z);
        // ствол не должен залезать на тропу; слишком глубоко в чаще — пропускаем
        if (wd < SPRUCE_RADIUS * s * 0.6 || wd > f.edgeDepth) continue;
        const roll = rnd();
        const theme = zone.props.theme;
        if (theme === "forest" && roll < 0.1) {
          // проклятый лес: мёртвые деревья среди елей
          props.push({ kind: "model", model: roll < 0.05 ? "Tree_Bare_1_A" : "Tree_Bare_2_A", x, z, s: s * 1.3, rot, solid: true, r: 0.5 * s });
        } else if (theme === "village" && roll < 0.35) {
          const m = roll < 0.12 ? "Tree_1_A" : roll < 0.24 ? "Tree_2_A" : "Tree_4_A";
          props.push({ kind: "model", model: m, x, z, s: s * 0.95, rot, solid: true, r: 0.6 * s });
        } else {
          props.push({ kind: "spruce", x, z, s, rot, solid: true });
        }
      }
    }
  }

  // 2) Рассыпной декор
  const place = (kind: PropKind, count: number, solid: boolean, sMin: number, sMax: number, ok?: (x: number, z: number) => boolean) => {
    let tries = 0;
    let placed = 0;
    while (placed < count && tries < count * 30) {
      tries++;
      const x = (rnd() * 2 - 1) * (hw - 1.5);
      const z = (rnd() * 2 - 1) * (hd - 1.5);
      if (inKeepout(x, z)) continue;
      if (ok && !ok(x, z)) continue;
      props.push({ kind, x, z, s: sMin + rnd() * (sMax - sMin), rot: rnd() * Math.PI * 2, solid });
      placed++;
    }
  };

  // Кайма по периметру (для зон без леса: деревня/пещера)
  const border = zone.props.borderTrees || 0;
  const bKind: PropKind = zone.props.borderKind === "rock" ? "rock" : "spruce";
  const perim = 2 * (zone.width + zone.depth);
  for (let i = 0; i < border; i++) {
    let t = (i / border) * perim;
    let x: number, z: number;
    if (t < zone.width) { x = -hw + t; z = -hd; }
    else if ((t -= zone.width) < zone.depth) { x = hw; z = -hd + t; }
    else if ((t -= zone.depth) < zone.width) { x = hw - t; z = hd; }
    else { t -= zone.width; x = -hw; z = hd - t; }
    const px = x + (rnd() - 0.5) * 1.5;
    const pz = z + (rnd() - 0.5) * 1.5;
    const s = 1.0 + rnd() * 0.6;
    if (zone.interactables.some((it) => (it.x - px) ** 2 + (it.z - pz) ** 2 < 16)) continue;
    props.push({ kind: bKind, x: px, z: pz, s, rot: rnd() * 6.28, solid: true });
  }

  // декор-модели по краям проходимой области
  const scatter = (models: string[], count: number, dMin: number, dMax: number, sMin: number, sMax: number, solid: boolean, r = 0) => {
    let tries = 0;
    let placed = 0;
    while (placed < count && tries < count * 40) {
      tries++;
      const x = (rnd() * 2 - 1) * (hw - 1);
      const z = (rnd() * 2 - 1) * (hd - 1);
      const d = walkableDistance(zone, x, z);
      if (d < dMin || d > dMax) continue;
      if (zone.interactables.some((i) => (i.x - x) ** 2 + (i.z - z) ** 2 < 9)) continue;
      if (solid && Object.values(zone.spawnPoints).some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 9)) continue;
      const s = sMin + rnd() * (sMax - sMin);
      props.push({ kind: "model", model: models[Math.floor(rnd() * models.length)], x, z, s, rot: rnd() * Math.PI * 2, solid, r: r * s });
      placed++;
    }
  };

  const theme = zone.props.theme;
  if (theme === "forest" || theme === "village") {
    scatter(["Rock_1_A", "Rock_2_B", "Rock_3_C"], zone.props.rocks, 0.4, 2.2, 1.4, 2.4, true, 0.45);
    scatter(["Bush_2_A", "Bush_2_C", "Bush_4_A"], theme === "forest" ? 60 : 30, 0.2, 2.5, 2.0, 3.2, false);
    scatter(["Grass_1_A", "Grass_2_A"], theme === "forest" ? 220 : 120, -2.5, 1.5, 1.3, 2.0, false);
  } else if (theme === "crypt") {
    // пол из плиток 4×4
    for (let gz = -hd + 2; gz < hd; gz += 4)
      for (let gx = -hw + 2; gx < hw; gx += 4) {
        const dirt = rnd() < 0.25;
        props.push({ kind: "model", model: dirt ? "floor_dirt_large" : "floor_tile_large", x: gx, z: gz, s: 1, rot: Math.floor(rnd() * 4) * (Math.PI / 2), solid: false });
      }
    // стены по бокам и сзади (переднюю не ставим — закрывала бы обзор)
    for (let gz = -hd + 2; gz < hd; gz += 4) {
      props.push({ kind: "model", model: "wall", x: -hw - 0.5, z: gz, s: 1, rot: Math.PI / 2, solid: false });
      props.push({ kind: "model", model: "wall", x: hw + 0.5, z: gz, s: 1, rot: -Math.PI / 2, solid: false });
    }
    for (let gx = -hw + 2; gx < hw; gx += 4) props.push({ kind: "model", model: "wall", x: gx, z: -hd - 0.5, s: 1, rot: 0, solid: false });
    // колонны и факелы вдоль стен
    for (let gz = -hd + 6; gz < hd - 4; gz += 8) {
      for (const sx of [-1, 1]) {
        const px = sx * (hw - 1.4);
        if (walkableDistance(zone, px, gz) < -3) continue;
        props.push({ kind: "model", model: "pillar", x: px, z: gz, s: 0.8, rot: 0, solid: true, r: 0.65 });
        props.push({ kind: "model", model: "torch_mounted", x: sx * (hw - 0.05), z: gz + 2, y: 2.2, s: 1, rot: sx > 0 ? -Math.PI / 2 : Math.PI / 2, solid: false });
      }
    }
    scatter(["barrel_large", "barrel_small", "crates_stacked", "rubble_large"], 16, 0.5, 6, 0.55, 0.8, true, 0.9);
    place("mushroom", zone.props.mushrooms, false, 0.5, 1.2, (x, z) => walkableDistance(zone, x, z) > 0.3);
  } else {
    place("tree", Math.floor(zone.props.trees * 0.45), true, 0.8, 1.4);
    place("spruce", Math.ceil(zone.props.trees * 0.55), true, 0.8, 1.3);
    place("rock", zone.props.rocks, true, 0.5, 1.2);
    place("mushroom", zone.props.mushrooms, false, 0.5, 1.3);
  }

  propCache.set(zone.id, props);
  return props;
}

// ---------------- Коллизии с пространственной сеткой ----------------

const CELL = 4;

interface ObstacleGrid {
  list: Circle[];
  cells: Map<number, Circle[]>;
}

const key = (cx: number, cz: number) => (cx + 512) * 1024 + (cz + 512);

export function getObstacles(zone: ZoneDef): Circle[] {
  return getGrid(zone).list;
}

function getGrid(zone: ZoneDef): ObstacleGrid {
  const cached = obstacleCache.get(zone.id);
  if (cached) return cached;
  const list: Circle[] = [...(zone.obstacles || [])];
  for (const b of zone.buildings || []) list.push({ x: b.x, z: b.z, r: Math.max(b.w, b.d) * 0.55 });
  for (const p of generateProps(zone)) {
    if (!p.solid) continue;
    const r = p.kind === "model" ? p.r ?? 0.5 : p.kind === "rock" ? 0.7 * p.s : p.kind === "spruce" ? SPRUCE_RADIUS * p.s : 0.45 * p.s;
    list.push({ x: p.x, z: p.z, r });
  }
  for (const i of zone.interactables) {
    if (i.type === "campfire" || i.type === "stash" || i.type === "altar") list.push({ x: i.x, z: i.z, r: 0.8 });
    if (i.type === "merchant") list.push({ x: i.x, z: i.z - 0.6, r: 1.1 });
  }
  const cells = new Map<number, Circle[]>();
  for (const o of list) {
    // кладём круг во все клетки, которые он задевает
    const x0 = Math.floor((o.x - o.r) / CELL), x1 = Math.floor((o.x + o.r) / CELL);
    const z0 = Math.floor((o.z - o.r) / CELL), z1 = Math.floor((o.z + o.r) / CELL);
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const k = key(cx, cz);
        let arr = cells.get(k);
        if (!arr) cells.set(k, (arr = []));
        arr.push(o);
      }
  }
  const grid = { list, cells };
  obstacleCache.set(zone.id, grid);
  return grid;
}

function nearbyObstacles(grid: ObstacleGrid, x: number, z: number): Circle[] {
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  const out: Circle[] = [];
  for (let dx = -1; dx <= 1; dx++)
    for (let dz = -1; dz <= 1; dz++) {
      const arr = grid.cells.get(key(cx + dx, cz + dz));
      if (arr) for (const o of arr) if (!out.includes(o)) out.push(o);
    }
  return out;
}

/** Точка свободна (не внутри препятствия и в границах зоны) */
export function isFree(zone: ZoneDef, x: number, z: number, radius = UNIT_RADIUS): boolean {
  const hw = zone.width / 2 - 0.6;
  const hd = zone.depth / 2 - 0.6;
  if (x < -hw || x > hw || z < -hd || z > hd) return false;
  for (const o of nearbyObstacles(getGrid(zone), x, z)) {
    if ((x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + radius - 0.05) ** 2) return false;
  }
  return true;
}

/** Движение с коллизиями (скольжение вдоль препятствий). Одна реализация для сервера и клиента. */
export function moveWithCollision(zone: ZoneDef, x: number, z: number, dx: number, dz: number, dist: number, radius = UNIT_RADIUS): { x: number; z: number } {
  let nx = x + dx * dist;
  let nz = z + dz * dist;
  const obs = nearbyObstacles(getGrid(zone), nx, nz);
  for (let iter = 0; iter < 3; iter++) {
    for (const o of obs) {
      const ox = nx - o.x;
      const oz = nz - o.z;
      const min = o.r + radius;
      const d2 = ox * ox + oz * oz;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.0001;
        nx = o.x + (ox / d) * min;
        nz = o.z + (oz / d) * min;
      }
    }
  }
  const hw = zone.width / 2 - 0.6;
  const hd = zone.depth / 2 - 0.6;
  nx = Math.max(-hw, Math.min(hw, nx));
  nz = Math.max(-hd, Math.min(hd, nz));
  return { x: nx, z: nz };
}

export function dist2(ax: number, az: number, bx: number, bz: number) {
  return (ax - bx) ** 2 + (az - bz) ** 2;
}
