import { clamp, compileShape, fbm, inBox, lerp, maskOf, sampleSpline, smooth, polylineDist, type CompiledShape, type Vec } from "./geom";
import type { Library, RegionRecipe, Step, WorldDef } from "./library";

/**
 * Модель мира как набор функций от координат (x, z) в метрах.
 * Порядок шагов важен: последующие перекрывают предыдущие.
 */

interface Paint { b: number; shape: CompiledShape; edge: number }
interface Cliff { level: number; shape: CompiledShape; jag: number; seed: number }
interface Ramp { a: Vec; b: Vec; half: number; hA: number; hB: number; dx: number; dz: number; len: number }
interface Hill { x: number; z: number; r: number; h: number; profile: string }
interface Flatten { shape: CompiledShape; h: number; edge: number }
interface Water { shape: CompiledShape; level: number; raw: unknown }
export interface PathDef { id: string; pts: Vec[]; half: number; material: string; bbox: [number, number, number, number] }
export interface Keepout { x: number; z: number; r: number }

export interface RegionInfo { id: string; name: string; shape: CompiledShape; levelBand?: [number, number]; music?: string; raw: RegionRecipe["region"] }

export class WorldModel {
  readonly def: WorldDef;
  readonly lib: Library;
  /** биомы, используемые в мире (палитра индексов) */
  readonly biomeIds: string[];
  readonly materialIds: string[];
  readonly paints: Paint[] = [];
  readonly cliffs: Cliff[] = [];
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
      if (r.region.biome) this.addStep({ paint_biome: { biome: r.region.biome, shape: r.region.shape, edge: r.region.edge ?? 16 } }, r.region.id);
      for (const s of r.steps) this.addStep(s, r.region.id);
    }
    // высоты концов пандусов считаем после того, как известны все утёсы
    for (const rp of this.ramps) {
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
        this.paints.push({ b: this.biomeIndex(v.biome), shape: compileShape(v.shape), edge: v.edge ?? 8 });
        break;
      case "cliff":
        this.cliffs.push({ level: v.level, shape: compileShape(v.shape), jag: v.jag ?? 0.5, seed: this.cliffs.length * 17 + 3 });
        break;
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

  /** Высота от утёсов и пандусов (ступенчатая) */
  cliffHeight(x: number, z: number) {
    for (const r of this.ramps) {
      const px = x - r.a[0];
      const pz = z - r.a[1];
      const t = (px * r.dx + pz * r.dz) / r.len;
      if (t < -0.02 || t > 1.02) continue;
      const u = Math.abs(-px * r.dz + pz * r.dx);
      if (u <= r.half) return lerp(r.hA, r.hB, smooth(clamp(t)));
    }
    return this.cliffLevel(x, z) * this.def.cliffStep;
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
      if (m > 0) h = lerp(h, f.h + this.cliffHeight(x, z), m);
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
    for (const p of this.paints) {
      if (!inBox(p.shape.bbox, x, z, p.edge)) continue;
      const m = maskOf(p.shape.sdf(x, z), p.edge);
      if (m <= 0) continue;
      for (let i = 0; i < out.length; i++) out[i] *= 1 - m;
      out[p.b] += m;
    }
    return out;
  }

  /** Расстояние до ближайшей тропы (<0 — на тропе) и её материал */
  pathInfo(x: number, z: number): { d: number; material: string | null } {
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
    for (const c of this.clearings) {
      const cd = Math.hypot(x - c.x, z - c.z) - c.r;
      if (cd < d) {
        d = cd;
        material = null;
      }
    }
    return { d, material };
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
