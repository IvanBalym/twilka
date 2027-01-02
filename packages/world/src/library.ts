import fs from "fs";
import path from "path";
import type { BiomeFlora, GroundLook, GroundStruct } from "@twilka/shared";
import type { Shape, Vec } from "./geom";

// ---------------- типы библиотек ----------------

export interface MaterialDef {
  id: string;
  name: string;
  /** при смешивании материал с большим приоритетом «ложится поверх» */
  priority: number;
  procedural: { base: string; accent: string; dark: string; pattern: string; scale: number };
  texture?: string | null;
  walk?: { speedMult?: number; footstep?: string };
  // the look (world/ground.jsonc)
  struct?: GroundStruct;
  pal?: [string, string, string];
  carpet?: number;
  track?: number;
  bare?: [string, string, string];
  bald?: number;
  dry?: string;
  pave?: GroundLook["pave"];
  /** what a carpet becomes on paths and under buildings */
  under?: string;
}

/** Условия по месту. Числа — метры/градусы; [a, b] — диапазон */
export interface Where {
  nearPath?: number | [number, number];
  /** like nearPath, but clearings don't count: only the road itself */
  nearRoad?: number;
  awayFromPath?: number | [number, number];
  slopeAbove?: number;
  slopeBelow?: number;
  heightAbove?: number;
  heightBelow?: number;
  nearWater?: number;
  nearCliff?: number;
}

export interface GroundEntry {
  material: string;
  /** обычный вес; если не задан и есть where — это «накладка», которая перекрывает остальное */
  weight?: number;
  where?: Where;
}

export interface DoodadRule {
  /** одна модель из каталога или набор */
  model?: string;
  set?: string;
  /** вероятность посадки в узле сетки 0..1 */
  density: number;
  /** шаг сетки кандидатов, м (по умолчанию из набора/каталога) */
  spacing?: number;
  scale?: [number, number];
  where?: Where;
  maxSlope?: number;
  solid?: boolean;
  /** «чаща»: где правило действует в полную силу, местность непроходима (как лес в WC3),
   *  даже если между деревьями случайно остались просветы */
  blocks?: boolean;
}

export interface BiomeDef {
  id: string;
  name: string;
  extends?: string;
  abstract?: boolean;
  /** цвет на превью */
  color?: string;
  ground?: GroundEntry[];
  cliffMaterial?: string;
  shoreMaterial?: string;
  /** what a road with "material": "biome" is made of here */
  pathMaterial?: string;
  doodads?: DoodadRule[];
  particles?: { type: string; density: number }[];
  decals?: DecalRule[];
  ambience?: { sky?: string; fog?: { color: string; near: number; far: number }; ambient?: number; sun?: number; sunColor?: string; hemi?: { sky: string; ground: string; intensity: number }; music?: string };
  /** множитель цвета tintable-материалов (листва) моделей окружения, "#hex" sRGB */
  vegetationTint?: string;
  mobs?: { pool: string[]; levelBand?: [number, number] };
  /** grown plants and water colours; inherited field by field */
  flora?: BiomeFlora;
  /** заменить, а не дополнить списки родителя */
  replace?: ("ground" | "doodads" | "particles" | "decals")[];
}

export interface CatalogEntry {
  id: string;
  /** id модели для рендера: prop из props.glb или особая (spruce) */
  model: string;
  radius: number;
  solid: boolean;
  tags: string[];
  scale: [number, number];
  /** треугольников при масштабе 1 (для бюджетов) */
  tris: number;
  /** цвет точки на превью */
  color?: string;
  align?: "up" | "slope";
  /** m, for painted shadows */
  height?: number;
  /** radius (m) of the light a luminous plant throws on the ground */
  glow?: number;
}

export interface DoodadSet {
  id: string;
  spacing: number;
  items: { model: string; weight: number; scale?: [number, number] }[];
}

/** Ground decal (twilka-assets world_export.py -- decals → world/decals.jsonc) */
export interface DecalDef {
  id: string;
  size_m: [number, number];
  mode: "cutout" | "blend";
  tint?: "vegetation";
  file: string;
  /** grey mask × color (sRGB hex) × strength, added to the decal (scorch, ooze) */
  emissive?: { file: string; color: string; strength: number };
}

/** Biome decals: candidates on a grid like doodads, random id from the list */
export interface DecalRule {
  ids: string[];
  /** chance per grid node 0..1 */
  density: number;
  /** grid step, m (default 6) */
  spacing?: number;
  scale?: [number, number];
  where?: Where;
  maxSlope?: number;
}

export interface Library {
  decals: Record<string, DecalDef>;
  materials: Record<string, MaterialDef>;
  biomes: Record<string, BiomeDef>;
  catalog: Record<string, CatalogEntry>;
  sets: Record<string, DoodadSet>;
}

// ---------------- рецепты ----------------

export type Step =
  | { paint_biome: { biome: string; shape: Shape; edge?: number; wander?: number } }
  | {
      cliff: {
        level: number; shape: Shape; jag?: number;
        /** v2 wall models along the contour (polygon/rect only); jag is ignored */
        modular?: boolean;
        /** M — 3.5 m (one level), L — 7 m (two levels) */
        size?: "M" | "L";
        /** [x, z, width]: gaps in the wall for cave/crypt entrances (entrance width 8 m) */
        openings?: [number, number, number][];
      };
    }
  | { ramp: { from: Vec; to: Vec; width: number } }
  | { hill: { at: Vec; radius: number; height: number; profile?: "dome" | "plateau" | "cone" } }
  | { flatten: { shape: Shape; height: number; edge?: number } }
  | { water: { shape: Shape; level: number } }
  | { path: { spline: Vec[]; width: number; material?: string; id?: string } }
  | { clearing: { at: Vec; radius: number } }
  | { place: { model: string; at: Vec; rot?: number; scale?: number; y?: number; id?: string } }
  | { scatter: { set?: string; model?: string; shape: Shape; count: number; minSpacing?: number; scale?: [number, number] } }
  | { decal: { id: string; at: Vec; rot?: number; scale?: number } }
  | { decals: { ids: string[]; shape: Shape; count: number; scale?: [number, number] } }
  | { light: { at: Vec; y?: number; color: string; intensity: number; radius: number; flicker?: boolean } }
  | { emitter: { type: string; shape: Shape; density?: number } }
  | { interactable: Record<string, unknown> & { id: string; type: string; at: Vec } }
  | { building: { at: Vec; w: number; d: number; h: number; rot?: number; color: string; roof?: string } }
  | { spawn: { mob: string; at: Vec; level?: [number, number]; count?: number; radius?: number; respawnMs?: number | null } }
  | { spawns_from_biome: { count: number; minSpacing?: number; within?: Shape; level?: [number, number]; levelBy?: "north" | "south" | "flat" } }
  | { player_spawn: { id: string; at: Vec } }
  | { camera_region: { shape: Shape; distance: number; pitch: number } };

export interface RegionRecipe {
  region: { id: string; name: string; shape: Shape; biome?: string; /** width of the transition, m */ edge?: number; /** how far the border strays from the polygon, m */ wander?: number; levelBand?: [number, number]; music?: string; /** без боя (деревня) */ safe?: boolean };
  steps: Step[];
}

export interface WorldDef {
  name: string;
  seed: number;
  /** [minX, minZ, maxX, maxZ] в метрах */
  bounds: [number, number, number, number];
  chunkSize: number;
  /** шаг сетки запекания, м */
  resolution: number;
  cliffStep: number;
  defaultBiome: string;
  /** глобальный шум высоты */
  baseNoise?: { amplitude: number; scale: number };
  regions: string[];
  steps?: Step[];
}

// ---------------- загрузка ----------------

/** JSON с комментариями // и /* *\/ и хвостовыми запятыми */
export function readJsonc<T>(file: string): T {
  const src = fs.readFileSync(file, "utf8");
  let out = "";
  let i = 0;
  let inStr = false;
  while (i < src.length) {
    const c = src[i];
    if (inStr) {
      out += c;
      if (c === "\\") {
        out += src[i + 1];
        i += 2;
        continue;
      }
      if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      i++;
      continue;
    }
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      i = src.indexOf("*/", i + 2) + 2;
      continue;
    }
    out += c;
    i++;
  }
  out = out.replace(/,(\s*[}\]])/g, "$1");
  try {
    return JSON.parse(out) as T;
  } catch (e) {
    throw new Error(`${file}: ${(e as Error).message}`);
  }
}

function asMap<T extends { id: string }>(list: T[] | Record<string, T>): Record<string, T> {
  if (!Array.isArray(list)) return list;
  return Object.fromEntries(list.map((x) => [x.id, x]));
}

/** Разворачиваем наследование биомов: списки дополняются, поля переопределяются */
export function resolveBiomes(raw: Record<string, BiomeDef>): Record<string, BiomeDef> {
  const done: Record<string, BiomeDef> = {};
  const resolve = (id: string, stack: string[] = []): BiomeDef => {
    if (done[id]) return done[id];
    const b = raw[id];
    if (!b) throw new Error(`Биом не найден: ${id}`);
    if (stack.includes(id)) throw new Error(`Цикл наследования биомов: ${[...stack, id].join(" → ")}`);
    let out: BiomeDef = { ...b };
    if (b.extends) {
      const p = resolve(b.extends, [...stack, id]);
      const rep = new Set(b.replace || []);
      out = {
        ...p,
        ...b,
        abstract: b.abstract,
        ground: rep.has("ground") ? b.ground : [...(p.ground || []), ...(b.ground || [])],
        doodads: rep.has("doodads") ? b.doodads : [...(p.doodads || []), ...(b.doodads || [])],
        particles: rep.has("particles") ? b.particles : [...(p.particles || []), ...(b.particles || [])],
        decals: rep.has("decals") ? b.decals : [...(p.decals || []), ...(b.decals || [])],
        ambience: { ...p.ambience, ...b.ambience },
        mobs: b.mobs ?? p.mobs,
        flora: { ...p.flora, ...b.flora },
      };
    }
    done[id] = out;
    return out;
  };
  for (const id of Object.keys(raw)) resolve(id);
  return done;
}

export function loadLibrary(worldDir: string): Library {
  const read = <T>(f: string) => readJsonc<T>(path.join(worldDir, f));
  const extra = <T extends { id: string }>(f: string): T[] => (fs.existsSync(path.join(worldDir, f)) ? read<T[]>(f) : []);
  // ground.jsonc: the look of every material and the materials that exist only here (materials.jsonc is generated)
  const materials = asMap(read<MaterialDef[]>("materials.jsonc"));
  for (const g of extra<MaterialDef>("ground.jsonc")) {
    const [dark, base, accent] = g.pal!;
    materials[g.id] = { ...(materials[g.id] ?? { procedural: { base, accent, dark, pattern: g.struct!, scale: 0.25 } }), ...g };
  }
  for (const m of Object.values(materials)) if (!m.struct || !m.pal) throw new Error(`ground.jsonc: no look for material «${m.id}»`);
  const catalog = asMap(read<CatalogEntry[]>("catalog.jsonc"));
  const sets = asMap(read<DoodadSet[]>("sets.jsonc"));
  // grown.jsonc: plants made by the client grower (apps/client/src/world/flora), no model files
  const grownFile = path.join(worldDir, "grown.jsonc");
  if (fs.existsSync(grownFile)) {
    const grown = readJsonc<{ catalog: CatalogEntry[]; sets: DoodadSet[] }>(grownFile);
    Object.assign(catalog, asMap(grown.catalog));
    Object.assign(sets, asMap(grown.sets));
  }
  // trees, bushes and stones are grown too: budget by what the client really draws
  for (const c of Object.values(catalog)) c.tris = /^veg_(spruce|oak|tree_dead)/.test(c.id) ? 200 : /^rock_/.test(c.id) ? 70 : /^veg_(bush|grass|fern|flower)/.test(c.id) ? 40 : c.tris;
  return {
    decals: fs.existsSync(path.join(worldDir, "decals.jsonc")) ? asMap(read<DecalDef[]>("decals.jsonc")) : {},
    materials,
    biomes: resolveBiomes(asMap(read<BiomeDef[]>("biomes.jsonc"))),
    catalog,
    sets,
  };
}

export function loadWorld(worldDir: string): { def: WorldDef; recipes: RegionRecipe[] } {
  const def = readJsonc<WorldDef>(path.join(worldDir, "world.jsonc"));
  const recipes = def.regions.map((r) => readJsonc<RegionRecipe>(path.join(worldDir, "regions", `${r}.jsonc`)));
  return { def, recipes };
}

export interface EditOp {
  op: "move" | "remove" | "add" | "rotate" | "scale";
  id?: string;
  to?: Vec;
  rot?: number;
  scale?: number;
  model?: string;
  at?: Vec;
  note?: string;
}

export function loadEdits(worldDir: string): EditOp[] {
  const f = path.join(worldDir, "edits.json");
  if (!fs.existsSync(f)) return [];
  return readJsonc<{ ops: EditOp[] }>(f).ops || [];
}
