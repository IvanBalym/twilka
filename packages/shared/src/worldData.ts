/**
 * Формат запечённого открытого мира (собирает `npm run world -- build`) и общие
 * для клиента и сервера утилиты: разбор чанков, высота, навигация с A*.
 */

import { GROUND_GUTTER } from "./groundCover";

export interface WorldShapeCircle { circle: [number, number, number] }
export type WorldShape =
  | "all"
  | WorldShapeCircle
  | { rect: [number, number, number, number] }
  | { polygon: [number, number][] }
  | { spline: [number, number][]; width: number }
  | { all: true }
  | { noise: unknown };

export interface WorldInteractable {
  id: string;
  type: string;
  name: string;
  action: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  targetZone?: string;
  targetSpawn?: string;
  shop?: string[];
  region?: string;
  model?: string;
}

/** how a ground material is drawn: a shared painted structure coloured by three stops (shadow, middle, light) */
export interface GroundLook {
  struct: GroundStruct;
  pal: [string, string, string];
  /** m: thickness of a raised carpet (tall grass, deep snow); such materials have the highest priorities */
  carpet?: number;
  /** seconds a footprint stays */
  track?: number;
  /** palette of the soil seen in bald spots, or of the bed between paving stones */
  bare?: [string, string, string];
  /** share of bald spots, 0..1 (default 0) */
  bald?: number;
  /** colour of large faded patches (burnt grass, old leaves, thin snow) */
  dry?: string;
  /** real paving stones: size (m), rise above the bed (m), irregularity 0..1, share of lost stones */
  pave?: { size: number; rise: number; jitter: number; lost: number };
}
export type GroundStruct = "tall" | "short" | "clods" | "pebbles" | "snow" | "rock" | "litter" | "slabs";

type Ramp = [string, string, string];
/** colours are [shadow, middle, light] */
export interface BiomeFlora {
  fir?: Ramp;
  broad?: Ramp;
  /** per-tree colour multipliers */
  tints?: string[];
  bark?: Ramp;
  cap?: Ramp;
  stone?: Ramp;
  /** two colours of small flowers / leaves */
  sprig?: [Ramp, Ramp];
  /** sprigs per 100 m² of carpet, tufts per 100 m² of carpet */
  sprigs?: number;
  tufts?: number;
  /** second colour on leaves and caps: snow, neon spots; cover 0..1 = share of leaves */
  accent?: { color: string; cover: number };
  /** accents and sprigs shine */
  glow?: boolean;
  /** shallow, middle, deep, foam */
  water?: [string, string, string, string];
  ice?: boolean;
}

export interface WorldIndex {
  version: number;
  name: string;
  bounds: [number, number, number, number];
  chunkSize: number;
  res: number;
  verts: number;
  cliffStep: number;
  /** atmosphere before the first chunk is in (instances start dark, not in daylight) */
  defaultBiome?: string;
  chunks: { x: number; z: number };
  biomes: {
    id: string;
    name: string;
    color?: string;
    ambience: {
      sky?: string;
      fog?: { color: string; near: number; far: number };
      ambient?: number;
      sun?: number;
      /** key light colour (default white) */
      sunColor?: string;
      /** sky/ground bounce light (default daylight blue over green, 0.35) — interiors set it dark */
      hemi?: { sky: string; ground: string; intensity: number };
      music?: string;
    };
    particles: { type: string; density: number }[];
    /** множитель цвета листвы (tintable-материалы моделей окружения) */
    vegetationTint: string | null;
    /** recipe of grown plants and water colours (world/biomes.jsonc → flora) */
    flora?: BiomeFlora;
    /** materials that belong to the biome, with their shares (0 — roads and shores) */
    ground?: [string, number][];
  }[];
  /** material ids by priority: chunk.ground stores indexes into this list */
  groundOrder: string[];
  materials: Record<string, { name: string; procedural: { base: string; accent: string; dark: string; pattern: string; scale: number }; texture: string | null; priority: number } & GroundLook>;
  catalog: Record<string, { model: string; radius: number; solid: boolean }>;
  regions: { id: string; name: string; levelBand?: [number, number]; music?: string; safe?: boolean; shape: WorldShape }[];
  playerSpawns: { id: string; x: number; z: number }[];
  interactables: WorldInteractable[];
  buildings: { x: number; y: number; z: number; w: number; d: number; h: number; rot?: number; color: string; roof?: string }[];
  spawns: { id: string; mob: string; x: number; z: number; level: [number, number]; count: number; radius: number; respawnMs: number | null; region: string }[];
  lights: { x: number; y: number; z: number; color: string; intensity: number; radius: number; flicker?: boolean }[];
  emitters: unknown[];
  cameraRegions: { shape: WorldShape; distance: number; pitch: number }[];
  /** ground decals: r — rotation (rad), s — scale */
  decals?: { id: string; x: number; z: number; r: number; s: number }[];
  /** decal textures used by this world (file is relative to assets/models/) */
  decalDefs?: Record<string, {
    size: [number, number]; mode: "cutout" | "blend"; tint: "vegetation" | null; file: string;
    /** grey mask × color (sRGB hex) × strength */
    emissive?: { file: string; color: string; strength: number };
  }>;
  waters: { level: number; shape: WorldShape }[];
}

export interface WorldChunkJson {
  id: string;
  ci: number;
  cj: number;
  x: number;
  z: number;
  n: number;
  biomes: number[];
  /** biomes that meet in this chunk (up to 4); WorldChunk.mix holds their shares */
  meet?: number[];
  doodads: { id: string; c: string; x: number; y: number; z: number; r: number; s: number; sx?: number; ns?: 1 }[];
}

export interface WorldChunk extends WorldChunkJson {
  heights: Int16Array; // см, n×n
  /** one material per node, with GROUND_GUTTER extra nodes on every side */
  ground: Uint8Array; // (n+2G)²
  /** baked light per node: [light, glow] */
  shade: Uint8Array; // n×n×2
  nav: Uint8Array; // (n-1)×(n-1): 0 стена, 1 проходимо, 2 мелководье
  /** shares of the biomes in `meet`, 4 bytes per metre node; empty when the chunk has one biome */
  mix: Uint8Array;
}

export function parseChunk(json: WorldChunkJson, bin: ArrayBuffer | Uint8Array): WorldChunk {
  const buf = bin instanceof Uint8Array ? bin : new Uint8Array(bin);
  // копируем в выровненный буфер (Int16Array требует чётного смещения)
  const copy = new Uint8Array(buf.byteLength);
  copy.set(buf);
  const n = json.n;
  const hBytes = n * n * 2;
  const gn = n + GROUND_GUTTER * 2;
  const gBytes = gn * gn;
  const sBytes = n * n * 2;
  return {
    ...json,
    heights: new Int16Array(copy.buffer, 0, n * n),
    ground: new Uint8Array(copy.buffer, hBytes, gBytes),
    shade: new Uint8Array(copy.buffer, hBytes + gBytes, sBytes),
    nav: new Uint8Array(copy.buffer, hBytes + gBytes + sBytes, (n - 1) * (n - 1)),
    mix: new Uint8Array(copy.buffer, hBytes + gBytes + sBytes + (n - 1) * (n - 1)),
  };
}

/** Доступ к чанкам по мировым координатам */
export class ChunkField {
  readonly chunks = new Map<string, WorldChunk>();
  constructor(readonly index: WorldIndex) {}

  key(ci: number, cj: number) {
    return `${ci}_${cj}`;
  }
  chunkAt(x: number, z: number): WorldChunk | undefined {
    const ci = Math.floor((x - this.index.bounds[0]) / this.index.chunkSize);
    const cj = Math.floor((z - this.index.bounds[1]) / this.index.chunkSize);
    return this.chunks.get(this.key(ci, cj));
  }
  add(c: WorldChunk) {
    this.chunks.set(c.id, c);
  }
  /** index into groundOrder of the material under a point, -1 outside the loaded area */
  groundAt(x: number, z: number): number {
    const c = this.chunkAt(x, z);
    if (!c) return -1;
    const i = Math.round((x - c.x) / this.index.res) + GROUND_GUTTER, j = Math.round((z - c.z) / this.index.res) + GROUND_GUTTER;
    return c.ground[j * (c.n + GROUND_GUTTER * 2) + i];
  }
  /** Билинейная высота, м (0 вне загруженного) */
  heightAt(x: number, z: number): number {
    const c = this.chunkAt(x, z);
    if (!c) return 0;
    const res = this.index.res;
    const fx = (x - c.x) / res;
    const fz = (z - c.z) / res;
    const i = Math.max(0, Math.min(c.n - 2, Math.floor(fx)));
    const j = Math.max(0, Math.min(c.n - 2, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - i));
    const tz = Math.min(1, Math.max(0, fz - j));
    const h = c.heights;
    const n = c.n;
    const a = h[j * n + i], b = h[j * n + i + 1], d = h[(j + 1) * n + i], e = h[(j + 1) * n + i + 1];
    return ((a * (1 - tx) + b * tx) * (1 - tz) + (d * (1 - tx) + e * tx) * tz) / 100;
  }
  /** solid and tall: blocks sight (low things — barrels, fences, lanterns — are NAV_LOW: they only block walking) */
  opaqueAt(x: number, z: number): boolean {
    const c = this.chunkAt(x, z);
    if (!c) return false;
    const cells = c.n - 1, i = Math.floor((x - c.x) / this.index.res), j = Math.floor((z - c.z) / this.index.res);
    return i >= 0 && j >= 0 && i < cells && j < cells && c.nav[j * cells + i] === 0;
  }
  /** Ячейка навигации: 0 стена, 1 проходимо, 2 мелководье; вне загруженного — 0 */
  navAt(x: number, z: number): number {
    const c = this.chunkAt(x, z);
    if (!c) return 0;
    const cells = c.n - 1;
    const i = Math.floor((x - c.x) / this.index.res);
    const j = Math.floor((z - c.z) / this.index.res);
    if (i < 0 || j < 0 || i >= cells || j >= cells) return 0;
    const v = c.nav[j * cells + i];
    return v === NAV_LOW ? 0 : v;
  }
  /** shares of biomes at a point (1 m grid), the strongest first: [biome, share][] */
  mixAt(x: number, z: number): [number, number][] {
    const c = this.chunkAt(x, z);
    if (!c) return [];
    const meet = c.meet ?? [];
    if (!c.mix?.length) return [[meet[0] ?? this.biomeAt(x, z), 1]];
    const m = (c.n - 1) / 2 + 1, i = Math.max(0, Math.min(m - 1, Math.round(x - c.x))), j = Math.max(0, Math.min(m - 1, Math.round(z - c.z))), k = (j * m + i) * 4;
    return meet.map((b, s): [number, number] => [b, c.mix[k + s] / 255]).filter((e) => e[1] > 0.02).sort((p, q) => q[1] - p[1]);
  }
  /** Доминирующий биом в точке (сетка 4 м) */
  biomeAt(x: number, z: number): number {
    const c = this.chunkAt(x, z);
    if (!c) return -1;
    const side = Math.round(Math.sqrt(c.biomes.length));
    const i = Math.max(0, Math.min(side - 1, Math.floor(((x - c.x) / this.index.chunkSize) * side)));
    const j = Math.max(0, Math.min(side - 1, Math.floor(((z - c.z) / this.index.chunkSize) * side)));
    return c.biomes[j * side + i];
  }
}

export const SHALLOW_SPEED_MULT = 0.6;
/** stored nav value of a cell that stops feet but not eyes */
export const NAV_LOW = 3;

/**
 * Навигация по ячейкам 0.5 м. Препятствия в данных уже «раздуты» на радиус героя,
 * поэтому проверяется только центр юнита.
 */
export class NavGrid {
  constructor(private cell: (x: number, z: number) => number, readonly res: number) {}

  walkable(x: number, z: number) {
    return this.cell(x, z) !== 0;
  }
  speedMult(x: number, z: number) {
    return this.cell(x, z) === 2 ? SHALLOW_SPEED_MULT : 1;
  }

  /**
   * Nearest walkable point (cell centre) within maxR metres, searching rings outward; the point itself if it is free,
   * null if nothing is free nearby. Used for spawns, respawns and checkpoints so the hero never lands inside a model.
   */
  nearestWalkable(x: number, z: number, maxR = 12): { x: number; z: number } | null {
    if (this.walkable(x, z)) return { x, z };
    const r = this.res;
    for (let ring = 1; ring * r <= maxR; ring++) {
      let best: { x: number; z: number } | null = null;
      let bd = Infinity;
      for (let di = -ring; di <= ring; di++)
        for (let dj = -ring; dj <= ring; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
          const px = x + di * r, pz = z + dj * r;
          if (!this.walkable(px, pz)) continue;
          const d = di * di + dj * dj;
          if (d < bd) { bd = d; best = { x: px, z: pz }; }
        }
      if (best) return best;
    }
    return null;
  }

  /**
   * Шаг со скольжением вдоль стен; длинный шаг дробится, чтобы не «перепрыгнуть» стену.
   * A unit that already stands in a blocked cell (old checkpoint inside a model, knockback, a rebuilt world)
   * may move as long as it doesn't go deeper (distance to free ground, within 3 m, does not grow) — otherwise it would
   * be stuck for good; it can't tunnel through walls this way, only slide out of them.
   */
  move(x: number, z: number, dx: number, dz: number, dist: number): { x: number; z: number } {
    const steps = Math.max(1, Math.ceil(dist / (this.res * 0.8)));
    const s = dist / steps;
    for (let k = 0; k < steps; k++) {
      const nx = x + dx * s;
      const nz = z + dz * s;
      if (!this.walkable(x, z)) {
        const depth = (px: number, pz: number) => {
          const o = this.nearestWalkable(px, pz, 3);
          return o ? Math.hypot(o.x - px, o.z - pz) : Infinity;
        };
        const d0 = depth(x, z);
        if (d0 === Infinity || depth(nx, nz) > d0 + 0.05) break;
        x = nx;
        z = nz;
      } else if (this.walkable(nx, nz)) {
        x = nx;
        z = nz;
      } else if (this.walkable(nx, z)) x = nx;
      else if (this.walkable(x, nz)) z = nz;
      else break;
    }
    return { x, z };
  }

  /** Прямая видимость по навигации */
  lineClear(ax: number, az: number, bx: number, bz: number) {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.ceil(d / (this.res * 0.5));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (!this.walkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  /**
   * A* по ячейкам в квадрате вокруг старта (limit — макс. раскрытых узлов).
   * Возвращает сглаженный список точек (без старта) или null.
   */
  findPath(ax: number, az: number, bx: number, bz: number, limit = 6000): [number, number][] | null {
    const r = this.res;
    const si = Math.floor(ax / r), sj = Math.floor(az / r);
    const ti = Math.floor(bx / r), tj = Math.floor(bz / r);
    if (!this.walkable(bx, bz)) return null;
    const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);
    const g = new Map<number, number>();
    const came = new Map<number, number>();
    const open = new MinHeap();
    const h = (i: number, j: number) => {
      const dx = Math.abs(i - ti), dz = Math.abs(j - tj);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    const sk = key(si, sj);
    g.set(sk, 0);
    open.push(sk, h(si, sj));
    let expanded = 0;
    const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    let found = -1;
    while (open.size && expanded < limit) {
      const k = open.pop();
      const i = Math.floor(k / 65536) - 32768;
      const j = (k % 65536) - 32768;
      if (i === ti && j === tj) {
        found = k;
        break;
      }
      expanded++;
      const gk = g.get(k)!;
      for (const [di, dj, cost] of dirs) {
        const ni = i + di, nj = j + dj;
        const cx = (ni + 0.5) * r, cz = (nj + 0.5) * r;
        if (!this.walkable(cx, cz)) continue;
        // по диагонали не срезаем углы стен
        if (di && dj && (!this.walkable((i + di + 0.5) * r, (j + 0.5) * r) || !this.walkable((i + 0.5) * r, (j + dj + 0.5) * r))) continue;
        const nk = key(ni, nj);
        const ng = gk + cost * (this.cell(cx, cz) === 2 ? 1.6 : 1);
        if (ng < (g.get(nk) ?? Infinity)) {
          g.set(nk, ng);
          came.set(nk, k);
          open.push(nk, ng + h(ni, nj));
        }
      }
    }
    if (found < 0) return null;
    const pts: [number, number][] = [];
    for (let k = found; k !== sk; k = came.get(k)!) {
      const i = Math.floor(k / 65536) - 32768;
      const j = (k % 65536) - 32768;
      pts.push([(i + 0.5) * r, (j + 0.5) * r]);
    }
    pts.reverse();
    // сглаживание: выкидываем точки, до которых видно напрямую
    const out: [number, number][] = [];
    let cx = ax, cz = az;
    let idx = 0;
    while (idx < pts.length) {
      let far = idx;
      for (let t = pts.length - 1; t > idx; t--) {
        if (this.lineClear(cx, cz, pts[t][0], pts[t][1])) {
          far = t;
          break;
        }
      }
      out.push(pts[far]);
      [cx, cz] = pts[far];
      idx = far + 1;
    }
    if (out.length) out[out.length - 1] = [bx, bz];
    return out;
  }
}

class MinHeap {
  private k: number[] = [];
  private p: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, pr: number) {
    this.k.push(key);
    this.p.push(pr);
    let i = this.k.length - 1;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (this.p[par] <= this.p[i]) break;
      [this.k[par], this.k[i]] = [this.k[i], this.k[par]];
      [this.p[par], this.p[i]] = [this.p[i], this.p[par]];
      i = par;
    }
  }
  pop(): number {
    const top = this.k[0];
    const lk = this.k.pop()!;
    const lp = this.p.pop()!;
    if (this.k.length) {
      this.k[0] = lk;
      this.p[0] = lp;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.k.length && this.p[l] < this.p[m]) m = l;
        if (r < this.k.length && this.p[r] < this.p[m]) m = r;
        if (m === i) break;
        [this.k[m], this.k[i]] = [this.k[i], this.k[m]];
        [this.p[m], this.p[i]] = [this.p[i], this.p[m]];
        i = m;
      }
    }
    return top;
  }
}

// ---------------- фигуры (для регионов/камеры/воды на клиенте и сервере) ----------------

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** SDF фигуры (без noise/spline-сглаживания — для регионов, камеры и воды этого достаточно) */
export function shapeSdf(shape: WorldShape, x: number, z: number): number {
  if (shape === "all" || "all" in shape) return -1e6;
  if ("circle" in shape) return Math.hypot(x - shape.circle[0], z - shape.circle[1]) - shape.circle[2];
  if ("rect" in shape) {
    const [x1, z1, x2, z2] = shape.rect;
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, hx = Math.abs(x2 - x1) / 2, hz = Math.abs(z2 - z1) / 2;
    const dx = Math.abs(x - cx) - hx, dz = Math.abs(z - cz) - hz;
    return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
  }
  if ("polygon" in shape) {
    const p = shape.polygon;
    let d = Infinity;
    let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      d = Math.min(d, segDist(x, z, p[j][0], p[j][1], p[i][0], p[i][1]));
      if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    }
    return inside ? -d : d;
  }
  if ("spline" in shape) {
    let d = Infinity;
    for (let i = 0; i < shape.spline.length - 1; i++) d = Math.min(d, segDist(x, z, shape.spline[i][0], shape.spline[i][1], shape.spline[i + 1][0], shape.spline[i + 1][1]));
    return d - shape.width / 2;
  }
  return 1e6;
}

// ---------------------------------------------------------------- hero sight (client shadows + server visibility)

export const SIGHT_RANGE = 26; // m
export const SIGHT_STEP = 0.5; // m along a sight ray
export const SIGHT_DROP = 2.0; // m: a blocked cell this far below the eye (a cliff edge seen from above) doesn't block

/** Does the nav cell at (x, z) block sight for an eye at ground height eyeY? Walls, trunks, big rocks, buildings and
 *  cliffs do; low or see-through things (NAV_LOW), open water (blocked for walking) and drops below the feet don't. Unloaded cells don't block. */
export function sightBlocked(field: ChunkField, waters: WorldIndex["waters"], x: number, z: number, eyeY: number): boolean {
  if (!field.opaqueAt(x, z)) return false;
  const h = field.heightAt(x, z);
  if (h < eyeY - SIGHT_DROP) return false;
  for (const w of waters ?? []) if (h < w.level && shapeSdf(w.shape, x, z) < 0) return false;
  return true;
}

/** Clear line of sight from a (eye at the ground there) to b; the first `skip` metres never block. */
export function sightClear(field: ChunkField, waters: WorldIndex["waters"], ax: number, az: number, bx: number, bz: number, skip = 0.7): boolean {
  const d = Math.hypot(bx - ax, bz - az);
  if (d <= skip) return true;
  const dx = (bx - ax) / d;
  const dz = (bz - az) / d;
  const eye = field.heightAt(ax, az);
  for (let t = skip; t < d - 0.5; t += SIGHT_STEP) if (sightBlocked(field, waters, ax + dx * t, az + dz * t, eye)) return false;
  return true;
}
