import { clamp, compileShape, fbm, inBox, lerp, maskOf, sampleSpline, smooth, polylineDist, type CompiledShape, type Vec } from "./geom";
import type { Library, RegionRecipe, Step, WorldDef } from "./library";
import { buildContour, layout, wallSegments, type CliffPlacement, type CliffSize } from "./cliffs";

/**
 * Модель мира как набор функций от координат (x, z) в метрах.
 * Порядок шагов важен: последующие перекрывают предыдущие.
 */

interface Paint { b: number; shape: CompiledShape; edge: number; wander: number }
interface Cliff {
  level: number; shape: CompiledShape; jag: number; seed: number;
  /** modular (v2) cliff: wall models along the contour, terrain step +0.6…+1.8 m behind it */
  modular?: { poly: Vec[]; size: CliffSize; openings: [number, number, number][]; region: string };
}
/** terrain step of a modular cliff: from BAND0 to BAND1 m behind the contour (twilka-assets docs/CLIFFS.md) */
const BAND0 = 0.6, BAND1 = 1.8;
interface Ramp {
  a: Vec; b: Vec; half: number; hA: number; hB: number; dx: number; dz: number; len: number;
  /** cut by a modular cliff: flat for `flat` m at a, then linear to b; heights fixed */
  flat?: number; fixed?: boolean;
}
interface Hill { x: number; z: number; r: number; h: number; profile: string }
interface Flatten { shape: CompiledShape; h: number; edge: number }
interface Water { shape: CompiledShape; level: number; raw: unknown }
export interface PathDef { id: string; pts: Vec[]; half: number; material: string; bbox: [number, number, number, number] }
export interface Keepout { x: number; z: number; r: number }

export interface RegionInfo { id: string; name: string; shape: CompiledShape; levelBand?: [number, number]; music?: string; raw: RegionRecipe["region"] }

const rectPoly = ([x0, z0, x1, z1]: number[]): Vec[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

export class WorldModel {
  readonly def: WorldDef;
  readonly lib: Library;
  /** биомы, используемые в мире (палитра индексов) */
  readonly biomeIds: string[];
  readonly materialIds: string[];
  readonly paints: Paint[] = [];
  readonly cliffs: Cliff[] = [];
  /** modular cliff models and the wall segments they cover */
  readonly cliffModels: (CliffPlacement & { id: string; region: string })[] = [];
  readonly cliffWalls: { a: Vec; b: Vec; bbox: [number, number, number, number] }[] = [];
  readonly warnings: string[] = [];
  readonly ramps: Ramp[] = [];
  readonly hills: Hill[] = [];
  readonly flattens: Flatten[] = [];
  readonly waters: Water[] = [];
  readonly paths: PathDef[] = [];
  readonly clearings: Keepout[] = [];
  /** где не сажать декор: интерактивы, спавны, постройки */
  readonly keepouts: Keepout[] = [];
  readonly regions: RegionInfo[] = [];
  /** шаги, которые обрабатывает сборка (объекты) — с привязкой к региону */
  readonly objectSteps: { step: Step; region: string }[] = [];
  private baseNoise: { amplitude: number; scale: number };

  constructor(def: WorldDef, lib: Library, recipes: RegionRecipe[]) {
    this.def = def;
    this.lib = lib;
    this.baseNoise = def.baseNoise ?? { amplitude: 0.35, scale: 0.04 };
    this.biomeIds = Object.values(lib.biomes).filter((b) => !b.abstract).map((b) => b.id);
    this.materialIds = Object.keys(lib.materials);
    if (!this.biomeIds.includes(def.defaultBiome)) throw new Error(`defaultBiome «${def.defaultBiome}» не найден или абстрактный`);

    for (const s of def.steps || []) this.addStep(s, "world");
    for (const r of recipes) {
      const shape = compileShape(r.region.shape);
      this.regions.push({ id: r.region.id, name: r.region.name, shape, levelBand: r.region.levelBand, music: r.region.music, raw: r.region });
      if (r.region.biome) this.addStep({ paint_biome: { biome: r.region.biome, shape: r.region.shape, edge: r.region.edge ?? 16, wander: r.region.wander } }, r.region.id);
      for (const s of r.steps) this.addStep(s, r.region.id);
    }
    this.buildModularCliffs();
    // высоты концов пандусов считаем после того, как известны все утёсы
    for (const rp of this.ramps) {
      if (rp.fixed) continue;
      rp.hA = this.cliffLevel(rp.a[0], rp.a[1]) * def.cliffStep;
      rp.hB = this.cliffLevel(rp.b[0], rp.b[1]) * def.cliffStep;
    }
  }

  private biomeIndex(id: string) {
    const i = this.biomeIds.indexOf(id);
    if (i < 0) throw new Error(`Биом не найден: ${id}`);
    return i;
  }

  private addStep(step: Step, region: string) {
    const key = Object.keys(step)[0] as keyof Step;
    const v = (step as Record<string, any>)[key];
    switch (key) {
      case "paint_biome":
        this.paints.push({ b: this.biomeIndex(v.biome), shape: compileShape(v.shape), edge: v.edge ?? 8, wander: v.wander ?? 0 });
        break;
      case "cliff": {
        const poly: Vec[] | null = v.shape?.polygon ?? (v.shape?.rect ? rectPoly(v.shape.rect) : null);
        if (v.modular && !poly) throw new Error(`cliff (${region}): modular needs a polygon or rect shape`);
        const modular = v.modular ? { poly: poly!, size: (v.size ?? "M") as CliffSize, openings: v.openings ?? [], region } : undefined;
        this.cliffs.push({ level: v.level, shape: compileShape(v.shape), jag: modular ? 0 : v.jag ?? 0.5, seed: this.cliffs.length * 17 + 3, modular });
        break;
      }
      case "ramp": {
        const dx = v.to[0] - v.from[0];
        const dz = v.to[1] - v.from[1];
        const len = Math.hypot(dx, dz);
        this.ramps.push({ a: v.from, b: v.to, half: v.width / 2, hA: 0, hB: 0, dx: dx / len, dz: dz / len, len });
        break;
      }
      case "hill":
        this.hills.push({ x: v.at[0], z: v.at[1], r: v.radius, h: v.height, profile: v.profile ?? "dome" });
        break;
      case "flatten":
        this.flattens.push({ shape: compileShape(v.shape), h: v.height, edge: v.edge ?? 6 });
        break;
      case "water":
        this.waters.push({ shape: compileShape(v.shape), level: v.level, raw: v.shape });
        break;
      case "path": {
        const pts = sampleSpline(v.spline, 1);
        const half = v.width / 2;
        let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
        for (const [x, z] of pts) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); }
        this.paths.push({ id: v.id ?? `path${this.paths.length}`, pts, half, material: v.material ?? "dirt", bbox: [a - half - 4, b - half - 4, c + half + 4, d + half + 4] });
        break;
      }
      case "clearing":
        this.clearings.push({ x: v.at[0], z: v.at[1], r: v.radius });
        break;
      case "interactable":
        this.keepouts.push({ x: v.at[0], z: v.at[1], r: 4 });
        this.objectSteps.push({ step, region });
        break;
      case "spawn":
        this.keepouts.push({ x: v.at[0], z: v.at[1], r: (v.radius ?? 0) + 2.5 });
        this.objectSteps.push({ step, region });
        break;
      case "player_spawn":
        this.keepouts.push({ x: v.at[0], z: v.at[1], r: 3 });
        this.objectSteps.push({ step, region });
        break;
      case "building":
        this.keepouts.push({ x: v.at[0], z: v.at[1], r: Math.max(v.w, v.d) * 0.75 + 1 });
        this.objectSteps.push({ step, region });
        break;
      default:
        this.objectSteps.push({ step, region });
    }
  }

  /** Contours of modular cliffs: ramp notches, trimmed ramps, wall models */
  private buildModularCliffs() {
    const step = this.def.cliffStep;
    this.cliffs.forEach((c, ci) => {
      if (!c.modular) return;
      const m = c.modular;
      const drop = m.size === "L" ? 2 : 1;
      const warn = (s: string) => this.warnings.push(`${m.region}: ${s}`);
      const res = buildContour(m.poly, this.ramps.filter((r) => !r.fixed), m.openings, this.def.bounds, warn);
      const free = this.ramps.filter((r) => !r.fixed);
      for (const t of res.ramps) {
        const r = free[t.index];
        const [a, b] = [t.a, t.b];
        const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
        Object.assign(r, { a, b, dx: dx / l, dz: dz / l, len: l, flat: 2, fixed: true, hA: c.level * step, hB: (c.level - drop) * step });
      }
      c.shape = compileShape({ polygon: res.polygon });
      layout(res.bl, res.kinds, m.size, c.seed, warn).forEach((p, k) => this.cliffModels.push({ ...p, id: `cliff${ci}_${k}`, region: m.region }));
      for (const [a, b] of wallSegments(res))
        this.cliffWalls.push({ a, b, bbox: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] });
    });
  }

  /** Distance to the nearest modular cliff wall segment */
  cliffWallDist(x: number, z: number) {
    let d = Infinity;
    for (const w of this.cliffWalls) if (inBox(w.bbox, x, z, Math.min(d, 6))) d = Math.min(d, polylineDist([w.a, w.b], x, z));
    return d;
  }

  // ---------------- рельеф ----------------

  cliffLevel(x: number, z: number) {
    let lvl = 0;
    for (const c of this.cliffs) {
      if (!inBox(c.shape.bbox, x, z, 3)) continue;
      const jag = c.jag ? (fbm(x * 0.18, z * 0.18, c.seed) - 0.5) * 2 * c.jag * 2 : 0;
      if (c.shape.sdf(x, z) + jag < 0) lvl = c.level;
    }
    return lvl;
  }

  /** Height from cliffs and ramps; `stepped` — whole levels (flatten heights are relative to them) */
  cliffHeight(x: number, z: number, stepped = false) {
    for (const r of this.ramps) {
      const px = x - r.a[0];
      const pz = z - r.a[1];
      const t = (px * r.dx + pz * r.dz) / r.len;
      if (t < -0.02 || t > 1.02) continue;
      const u = Math.abs(-px * r.dz + pz * r.dx);
      if (u > r.half) continue;
      if (r.flat == null) return lerp(r.hA, r.hB, smooth(clamp(t)));
      return lerp(r.hA, r.hB, clamp((t * r.len - r.flat) / (r.len - r.flat)));
    }
    if (stepped) return this.cliffLevel(x, z) * this.def.cliffStep;
    // continuous: modular cliffs rise over the band behind the contour
    let h = 0;
    for (const c of this.cliffs) {
      if (!inBox(c.shape.bbox, x, z, 3)) continue;
      if (c.modular) {
        const d = -c.shape.sdf(x, z);
        if (d <= BAND0) continue;
        h = lerp(h, c.level * this.def.cliffStep, d >= BAND1 ? 1 : smooth((d - BAND0) / (BAND1 - BAND0)));
      } else {
        const jag = c.jag ? (fbm(x * 0.18, z * 0.18, c.seed) - 0.5) * 2 * c.jag * 2 : 0;
        if (c.shape.sdf(x, z) + jag < 0) h = c.level * this.def.cliffStep;
      }
    }
    return h;
  }

  height(x: number, z: number) {
    let h = this.cliffHeight(x, z);
    const bn = this.baseNoise;
    h += (fbm(x * bn.scale, z * bn.scale, this.def.seed) - 0.5) * 2 * bn.amplitude;
    for (const hl of this.hills) {
      const d = Math.hypot(x - hl.x, z - hl.z) / hl.r;
      if (d >= 1) continue;
      const p = hl.profile === "plateau" ? smooth(clamp((1 - d) / 0.35)) : hl.profile === "cone" ? 1 - d : smooth(1 - d);
      h += hl.h * p;
    }
    for (const f of this.flattens) {
      if (!inBox(f.shape.bbox, x, z, f.edge)) continue;
      const m = maskOf(f.shape.sdf(x, z), f.edge);
      if (m > 0) h = lerp(h, f.h + this.cliffHeight(x, z, true), m);
    }
    return h;
  }

  /** Уровень воды в точке (или null) */
  waterLevel(x: number, z: number): number | null {
    let lv: number | null = null;
    for (const w of this.waters) if (inBox(w.shape.bbox, x, z) && w.shape.sdf(x, z) < 0) lv = w.level;
    return lv;
  }

  // ---------------- биомы ----------------

  biomeWeights(x: number, z: number, out = new Float32Array(this.biomeIds.length)) {
    out.fill(0);
    out[this.biomeIndex(this.def.defaultBiome)] = 1;
    // borders wander: big bays plus small tongues, the same bend for every biome so that three of them meet cleanly
    let bend = NaN;
    for (const p of this.paints) {
      if (!inBox(p.shape.bbox, x, z, p.edge + p.wander)) continue;
      if (p.wander && bend !== bend) bend = (fbm(x * 0.045, z * 0.045, 4101) - 0.5) * 2.6 + (fbm(x * 0.19, z * 0.19, 4177) - 0.5) * 1.1;
      const m = maskOf(p.shape.sdf(x, z) + (p.wander ? bend * p.wander : 0), p.edge);
      if (m <= 0) continue;
      for (let i = 0; i < out.length; i++) out[i] *= 1 - m;
      out[p.b] += m;
    }
    return out;
  }

  /** Расстояние до ближайшей тропы (<0 — на тропе) и её материал */
  pathInfo(x: number, z: number): { d: number; roadDist: number; material: string | null } {
    let d = Infinity;
    let material: string | null = null;
    for (const p of this.paths) {
      if (!inBox(p.bbox, x, z)) continue;
      const pd = polylineDist(p.pts, x, z) - p.half;
      if (pd < d) {
        d = pd;
        material = p.material;
      }
    }
    // Clearings suppress scatter, but must not erase paved roads through a plaza.
    const roadDist = d;
    for (const c of this.clearings) {
      const cd = Math.hypot(x - c.x, z - c.z) - c.r;
      d = Math.min(d, cd);
    }
    return { d, material, roadDist };
  }

  keepoutDist(x: number, z: number) {
    let d = Infinity;
    for (const k of this.keepouts) d = Math.min(d, Math.hypot(x - k.x, z - k.z) - k.r);
    return d;
  }

  regionAt(x: number, z: number): RegionInfo | null {
    let r: RegionInfo | null = null;
    for (const reg of this.regions) if (inBox(reg.shape.bbox, x, z) && reg.shape.sdf(x, z) < 0) r = reg;
    return r;
  }
}
