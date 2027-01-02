import { clamp, compileShape, fbm, rngFrom, smooth, strHash } from "./geom";
import { WorldModel } from "./fields";
import { dress, type Dressing } from "./dress";
import type { BiomeDef, DoodadRule, EditOp, Library, Step, Where } from "./library";

/**
 * Запекание: векторная модель → сетки высоты/материалов/навигации с шагом res
 * (внутренний кэш движка) → объекты и чанки для игры.
 */

export interface Doodad {
  id: string;
  /** id из каталога */
  c: string;
  x: number;
  z: number;
  y: number;
  rot: number;
  s: number;
  /** extra stretch along local X (modular cliff walls) */
  sx?: number;
  solid: boolean;
  r: number;
  src: "recipe" | "gen" | "edit";
}

export interface SpawnOut {
  id: string;
  mob: string;
  x: number;
  z: number;
  level: [number, number];
  count: number;
  radius: number;
  respawnMs: number | null;
  region: string;
}

export interface Baked {
  model: WorldModel;
  res: number;
  /** узлов по X и Z */
  nx: number;
  nz: number;
  ox: number;
  oz: number;
  height: Float32Array;
  water: Float32Array; // глубина (0 — суша)
  slope: Float32Array; // градусы
  pathDist: Float32Array;
  /** distance to a road; clearings are not roads */
  roadDist: Float32Array;
  cliffDist: Float32Array;
  biome: Float32Array; // nb на узел
  material: Uint8Array; // nm на узел, 0..255
  /** навигация: на клетку (nx-1)×(nz-1): 0 — стена, 1 — проходимо, 2 — мелководье */
  nav: Uint8Array;
  /** 1 — the cell blocks sight too */
  tall: Uint8Array;
  doodads: Doodad[];
  spawns: SpawnOut[];
  objects: {
    interactables: any[];
    buildings: any[];
    lights: any[];
    emitters: any[];
    playerSpawns: { id: string; x: number; z: number }[];
    cameraRegions: any[];
    /** ground decals: id (world/decals.jsonc), position, rotation (rad), scale */
    decals: { id: string; x: number; z: number; rot: number; s: number }[];
  };
  warnings: string[];
  /** look of the ground: material per node, baked light */
  dressing: Dressing;
}

const SHALLOW_DEPTH = 0.7;
const MAX_STEP = 0.55; // перепад между углами клетки 0.5 м, выше — стена

export function bake(model: WorldModel, edits: EditOp[] = [], log = (s: string) => console.log(s)): Baked {
  const { def, lib } = model;
  const res = def.resolution;
  const [minX, minZ, maxX, maxZ] = def.bounds;
  const nx = Math.round((maxX - minX) / res) + 1;
  const nz = Math.round((maxZ - minZ) / res) + 1;
  const N = nx * nz;
  const nb = model.biomeIds.length;
  const nm = model.materialIds.length;
  const warnings: string[] = [...model.warnings];
  const X = (i: number) => minX + i * res;
  const Z = (j: number) => minZ + j * res;

  // 1) высота, вода, тропы, биомы
  log(`  поля: ${nx}×${nz} узлов (${res} м)`);
  const height = new Float32Array(N);
  const water = new Float32Array(N);
  const pathDist = new Float32Array(N);
  const roadDist = new Float32Array(N);
  const biome = new Float32Array(N * nb);
  const pathMat: (string | null)[] = new Array(N);
  const tmpB = new Float32Array(nb);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = X(i), z = Z(j);
      const h = model.height(x, z);
      height[k] = h;
      const wl = model.waterLevel(x, z);
      water[k] = wl != null ? Math.max(0, wl - h) : 0;
      const p = model.pathInfo(x, z);
      pathDist[k] = p.d;
      roadDist[k] = p.roadDist;
      pathMat[k] = p.material;
      model.biomeWeights(x, z, tmpB);
      biome.set(tmpB, k * nb);
    }

  // 2) уклон и расстояние до кромки утёса
  const slope = new Float32Array(N);
  const cliffEdge = new Uint8Array(N);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const hx = height[j * nx + Math.min(nx - 1, i + 1)] - height[j * nx + Math.max(0, i - 1)];
      const hz = height[Math.min(nz - 1, j + 1) * nx + i] - height[Math.max(0, j - 1) * nx + i];
      const g = Math.hypot(hx, hz) / (2 * res);
      slope[k] = (Math.atan(g) * 180) / Math.PI;
      if (g * res > def.cliffStep * 0.25) cliffEdge[k] = 1;
    }
  const cliffDist = distanceTransform(cliffEdge, nx, nz, res);

  // 3) материалы
  log(`  материалы: ${nm} в библиотеке`);
  const material = new Uint8Array(N * nm);
  const acc = new Float32Array(nm);
  const waterMask = new Uint8Array(N);
  for (let k = 0; k < N; k++) waterMask[k] = water[k] > 0.02 ? 1 : 0;
  const waterDist = distanceTransform(waterMask, nx, nz, res);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = X(i), z = Z(j);
      const ctx: Ctx = { pathDist: pathDist[k], roadDist: roadDist[k], slope: slope[k], height: height[k], waterDist: waterDist[k], cliffDist: cliffDist[k] };
      materialAt(model, x, z, ctx, biome.subarray(k * nb, k * nb + nb), pathMat[k], roadDist[k], water[k], acc);
      for (let m = 0; m < nm; m++) material[k * nm + m] = Math.round(acc[m] * 255);
    }

  // 4) объекты из рецептов
  const objects: Baked["objects"] = { interactables: [], buildings: [], lights: [], emitters: [], playerSpawns: [], cameraRegions: [], decals: [] };
  const doodads: Doodad[] = [];
  const spawns: SpawnOut[] = [];
  const solidHash = new SpatialHash(4);
  const sample = (arr: Float32Array, x: number, z: number) => {
    const i = Math.max(0, Math.min(nx - 1, Math.round((x - minX) / res)));
    const j = Math.max(0, Math.min(nz - 1, Math.round((z - minZ) / res)));
    return arr[j * nx + i];
  };
  const hAt = (x: number, z: number) => model.height(x, z);

  const addDoodad = (d: Omit<Doodad, "y" | "r" | "solid"> & { solid?: boolean; radius?: number; float?: boolean }) => {
    const cat = lib.catalog[d.c];
    if (!cat) {
      warnings.push(`нет в каталоге: ${d.c}`);
      return null;
    }
    const solid = d.solid ?? cat.solid;
    const { radius, float, ...rest } = d;
    // float: pivot on the water surface (sunk/floating models), terrain height where there is no water
    const y = (float ? model.waterLevel(d.x, d.z) : null) ?? hAt(d.x, d.z);
    const out: Doodad = { ...rest, solid, r: radius ?? cat.radius * d.s, y };
    doodads.push(out);
    if (solid) solidHash.add(out);
    return out;
  };

  // modular cliffs: wall models along the contours; collision comes from the wall segments (nav, step 7)
  for (const m of model.cliffModels)
    addDoodad({ id: m.id, c: m.c, x: m.x, z: m.z, rot: m.rot, s: 1, ...(Math.abs(m.sx - 1) > 1e-3 ? { sx: m.sx } : {}), solid: false, src: "recipe" });

  let stepIdx = 0;
  for (const { step, region } of model.objectSteps) {
    stepIdx++;
    const key = Object.keys(step)[0];
    const v = (step as Record<string, any>)[key];
    switch (key) {
      case "place":
        addDoodad({ id: v.id ?? `p${stepIdx}`, c: v.model, x: v.at[0], z: v.at[1], rot: ((v.rot ?? 0) * Math.PI) / 180, s: v.scale ?? 1, solid: v.solid, radius: v.radius, float: v.float, src: "recipe" });
        break;
      case "interactable":
        objects.interactables.push({ ...v, x: v.at[0], z: v.at[1], y: hAt(v.at[0], v.at[1]), region });
        break;
      case "building":
        objects.buildings.push({ ...v, x: v.at[0], z: v.at[1], y: hAt(v.at[0], v.at[1]) });
        break;
      case "light":
        objects.lights.push({ ...v, x: v.at[0], z: v.at[1], y: hAt(v.at[0], v.at[1]) + (v.y ?? 1.5) });
        break;
      case "emitter":
        objects.emitters.push({ ...v, region });
        break;
      case "player_spawn":
        objects.playerSpawns.push({ id: v.id, x: v.at[0], z: v.at[1] });
        break;
      case "camera_region":
        objects.cameraRegions.push(v);
        break;
      case "decal":
        if (!model.lib.decals[v.id]) warnings.push(`нет декали: ${v.id}`);
        else objects.decals.push({ id: v.id, x: v.at[0], z: v.at[1], rot: ((v.rot ?? 0) * Math.PI) / 180, s: v.scale ?? 1 });
        break;
      case "decals": {
        // scattered decals: random id from the list, rotation and scale; deterministic per step
        const ids = (v.ids as string[]).filter((id) => model.lib.decals[id] || (warnings.push(`нет декали: ${id}`), false));
        if (!ids.length) break;
        const shape = compileShape(v.shape);
        const [a, b, c, d] = shape.bbox;
        const rnd = rngFrom(model.def.seed, 9191, stepIdx);
        const [s0, s1] = v.scale ?? [0.8, 1.2];
        let placed = 0;
        for (let t = 0; t < v.count * 40 && placed < v.count; t++) {
          const x = a + rnd() * (c - a), z = b + rnd() * (d - b);
          if (shape.sdf(x, z) > 0) continue;
          objects.decals.push({ id: ids[Math.floor(rnd() * ids.length)], x, z, rot: rnd() * Math.PI * 2, s: s0 + rnd() * (s1 - s0) });
          placed++;
        }
        break;
      }
      case "spawn":
        spawns.push({ id: `s${stepIdx}`, mob: v.mob, x: v.at[0], z: v.at[1], level: v.level ?? [1, 1], count: v.count ?? 1, radius: v.radius ?? 0, respawnMs: v.respawnMs === undefined ? 25000 : v.respawnMs, region });
        break;
    }
  }

  // 5) рассыпанные наборы (scatter) и генерация по биомам
  const pickFromSet = (setId: string | undefined, model1: string | undefined, rnd: () => number) => {
    if (model1) return { c: model1, scale: undefined as [number, number] | undefined };
    const set = setId ? lib.sets[setId] : undefined;
    if (!set) return null;
    const total = set.items.reduce((a, it) => a + it.weight, 0);
    let r = rnd() * total;
    for (const it of set.items) {
      r -= it.weight;
      if (r <= 0) return { c: it.model, scale: it.scale };
    }
    return { c: set.items[0].model, scale: set.items[0].scale };
  };
  const scaleFor = (c: string, s1?: [number, number], s2?: [number, number]) => s1 ?? s2 ?? lib.catalog[c]?.scale ?? [1, 1];
  const fits = (x: number, z: number, r: number, solid: boolean) => {
    if (x < minX + 1 || x > maxX - 1 || z < minZ + 1 || z > maxZ - 1) return false;
    if (sample(water, x, z) > 0.03) return false;
    if (model.keepoutDist(x, z) < r) return false;
    if (model.cliffWallDist(x, z) < r + 0.8) return false;
    const pd = sample(pathDist, x, z);
    if (solid ? pd < r + 0.4 : pd < -1.2) return false;
    if (solid && solidHash.overlaps(x, z, r * 0.9)) return false;
    return true;
  };

  stepIdx = 0;
  for (const { step } of model.objectSteps) {
    stepIdx++;
    if (!("scatter" in step)) continue;
    const v = step.scatter;
    const shape = compileShape(v.shape);
    const rnd = rngFrom(def.seed, 7777, stepIdx);
    let placed = 0;
    for (let t = 0; t < v.count * 40 && placed < v.count; t++) {
      const [a, b, c, d] = shape.bbox;
      const x = a + rnd() * (c - a);
      const z = b + rnd() * (d - b);
      if (shape.sdf(x, z) > 0) continue;
      const pick = pickFromSet(v.set, v.model, rnd);
      if (!pick) break;
      const cat = lib.catalog[pick.c];
      if (!cat) continue;
      const sc = scaleFor(pick.c, v.scale, pick.scale);
      const s = sc[0] + rnd() * (sc[1] - sc[0]);
      if (!fits(x, z, cat.radius * s, cat.solid)) continue;
      if (v.minSpacing && doodads.some((o) => o.src === "recipe" && Math.hypot(o.x - x, o.z - z) < v.minSpacing!)) continue;
      addDoodad({ id: `sc${stepIdx}_${placed}`, c: pick.c, x, z, rot: rnd() * Math.PI * 2, s, src: "recipe" });
      placed++;
    }
  }

  log(`  декорации по биомам…`);
  const genCount = generateBiomeDoodads(model, { nx, nz, minX, minZ, maxX, maxZ, res, biome, slope, pathDist, height, cliffDist, waterDist }, fits, pickFromSet, scaleFor, addDoodad);
  const decalCount = generateBiomeDecals(model, { nx, nz, minX, minZ, maxX, maxZ, res, biome, slope, pathDist, height, cliffDist, waterDist }, water, objects.decals, warnings);
  log(`  сгенерировано: ${genCount}, декалей биомов: ${decalCount}`);

  // 6) ручные правки поверх всего
  applyEdits(edits, doodads, lib, hAt, warnings);

  // 7) навигация
  const cw = nx - 1;
  const ch = nz - 1;
  const nav = new Uint8Array(cw * ch);
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++) {
      const k = j * nx + i;
      const hs = [height[k], height[k + 1], height[k + nx], height[k + nx + 1]];
      const step = Math.max(...hs) - Math.min(...hs);
      const wd = (water[k] + water[k + 1] + water[k + nx] + water[k + nx + 1]) / 4;
      let f = step > MAX_STEP ? 0 : wd > SHALLOW_DEPTH ? 0 : wd > 0.05 ? 2 : 1;
      nav[j * cw + i] = f;
    }
  // what stops the eye: barrels, fences, wells and lanterns stop only feet; a trunk hides less than its walking circle
  const tall = new Uint8Array(cw * ch);
  for (let k = 0; k < tall.length; k++) tall[k] = nav[k] ? 0 : 1;
  const SEE_THROUGH = /^(prop_(lantern|signpost|well|torch|cart|crane|derrick|banner|trophy|grave_lantern|pipe|rail|campfire|minecart)|bld_(fence|market_stall|dock|bridge|watchtower)|veg_(bush|tree_dead|spruce_dead))_/;
  const blockCircle = (x: number, z: number, r: number, eye = r) => {
    const i0 = Math.floor((x - r - minX) / res), i1 = Math.ceil((x + r - minX) / res);
    const j0 = Math.floor((z - r - minZ) / res), j1 = Math.ceil((z + r - minZ) / res);
    for (let j = Math.max(0, j0); j <= Math.min(ch - 1, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(cw - 1, i1); i++) {
        const cx = minX + (i + 0.5) * res, cz = minZ + (j + 0.5) * res;
        const q = (cx - x) ** 2 + (cz - z) ** 2;
        if (q <= r * r) nav[j * cw + i] = 0;
        if (q <= eye * eye) tall[j * cw + i] = 1;
      }
  };
  // препятствия «раздуваем» на радиус героя: навигация — для центра юнита
  const UNIT_R = 0.45;
  for (const d of doodads) if (d.solid) {
    const c = model.lib.catalog[d.c], short = SEE_THROUGH.test(d.c) || (c?.height ?? 2) * d.s < 1.7, tree = c?.tags?.includes("tree");
    blockCircle(d.x, d.z, d.r + UNIT_R, short ? 0 : tree ? Math.max(0.45, d.r * 0.8) : d.r + 0.2);
  }
  // modular cliff walls: the face sticks out up to 0.7 m in front of the contour
  if (model.cliffWalls.length)
    for (let j = 0; j < ch; j++)
      for (let i = 0; i < cw; i++)
        if (model.cliffWallDist(minX + (i + 0.5) * res, minZ + (j + 0.5) * res) < 0.6 + UNIT_R) nav[j * cw + i] = 0, tall[j * cw + i] = 1;
  for (const b of objects.buildings) blockCircle(b.x, b.z, Math.max(b.w, b.d) * 0.55 + UNIT_R);
  for (const it of objects.interactables) if (["campfire", "stash", "altar", "merchant", "npc"].includes(it.type)) blockCircle(it.x, it.z, (it.type === "npc" ? 0.4 : 0.8) + UNIT_R, 0);
  // чаща: правила с blocks делают местность сплошной стеной
  const thicketRules: { b: number; rule: DoodadRule }[] = [];
  model.biomeIds.forEach((bid, bi) => (lib.biomes[bid].doodads || []).forEach((rule) => rule.blocks && thicketRules.push({ b: bi, rule })));
  if (thicketRules.length) {
    for (let j = 0; j < ch; j++)
      for (let i = 0; i < cw; i++) {
        if (!nav[j * cw + i]) continue;
        const k = j * nx + i;
        const ctx = { pathDist: pathDist[k], slope: slope[k], height: height[k], waterDist: waterDist[k], cliffDist: cliffDist[k] };
        // по каждому биому — сильнейшее правило чащи, затем сумма по весам биомов (без «шва» на границе)
        const perBiome = new Float32Array(nb);
        for (const { b, rule } of thicketRules) {
          if (biome[k * nb + b] > 0.02) perBiome[b] = Math.max(perBiome[b], whereFactor(rule.where, ctx));
        }
        let t = 0;
        for (let q = 0; q < nb; q++) t += perBiome[q] * biome[k * nb + q];
        if (t > 0.55) nav[j * cw + i] = 0, tall[j * cw + i] = 1;
      }
  }

  // 8) спавны по биомам (на проходимых точках)
  stepIdx = 0;
  for (const { step, region } of model.objectSteps) {
    stepIdx++;
    if (!("spawns_from_biome" in step)) continue;
    generateSpawns(model, step.spawns_from_biome, region, stepIdx, { nx, nz, minX, minZ, res, nav, biome, pathDist }, spawns, warnings);
  }

  // 9) the look of the ground. Lifts carpets, so it runs after the navigation (the lift never blocks anyone)
  const baked = { model, res, nx, nz, ox: minX, oz: minZ, height, water, slope, pathDist, roadDist, cliffDist, biome, material, nav, tall, doodads, spawns, objects, warnings };
  return { ...baked, dressing: dress(baked) };
}

// ---------------- материалы ----------------

interface Ctx { pathDist: number; roadDist?: number; slope: number; height: number; waterDist: number; cliffDist: number }

/** Коэффициент 0..1 выполнения условий where (мягкие края) */
export function whereFactor(w: Where | undefined, c: Ctx): number {
  if (!w) return 1;
  let f = 1;
  const band = (d: number, a: number, b: number) => smooth(clamp((d - a + 0.6) / 1.2)) * (1 - smooth(clamp((d - b + 0.6) / 1.2)));
  if (w.nearPath != null) f *= Array.isArray(w.nearPath) ? band(c.pathDist, w.nearPath[0], w.nearPath[1]) : 1 - smooth(clamp(c.pathDist / w.nearPath));
  if (w.nearRoad != null) f *= 1 - smooth(clamp((c.roadDist ?? c.pathDist) / w.nearRoad));
  if (w.awayFromPath != null) f *= Array.isArray(w.awayFromPath) ? band(c.pathDist, w.awayFromPath[0], w.awayFromPath[1]) : smooth(clamp((c.pathDist - w.awayFromPath + 0.6) / 1.2));
  if (w.slopeAbove != null) f *= smooth(clamp((c.slope - w.slopeAbove + 4) / 8));
  if (w.slopeBelow != null) f *= 1 - smooth(clamp((c.slope - w.slopeBelow + 4) / 8));
  if (w.heightAbove != null) f *= smooth(clamp((c.height - w.heightAbove + 0.5) / 1));
  if (w.heightBelow != null) f *= 1 - smooth(clamp((c.height - w.heightBelow + 0.5) / 1));
  if (w.nearWater != null) f *= 1 - smooth(clamp(c.waterDist / w.nearWater));
  if (w.nearCliff != null) f *= 1 - smooth(clamp(c.cliffDist / w.nearCliff));
  return f;
}

function materialAt(model: WorldModel, x: number, z: number, ctx: Ctx, bw: Float32Array, pathMat: string | null, roadDist: number, depth: number, out: Float32Array) {
  const { lib } = model;
  const mids = model.materialIds;
  out.fill(0);
  const overlay = new Float32Array(mids.length);
  let dominant: BiomeDef | null = null;
  let domW = 0;
  for (let b = 0; b < bw.length; b++) {
    const wb = bw[b];
    if (wb < 0.01) continue;
    const biome = lib.biomes[model.biomeIds[b]];
    if (wb > domW) {
      domW = wb;
      dominant = biome;
    }
    let sum = 0;
    const local = new Float32Array(mids.length);
    for (const e of biome.ground || []) {
      const m = mids.indexOf(e.material);
      if (m < 0) continue;
      const f = whereFactor(e.where, ctx);
      if (f <= 0) continue;
      if (e.weight != null) {
        // пятна: каждый материал «гуляет» по своему шуму
        const br = 0.25 + 1.5 * fbm(x * 0.07 + m * 31.7, z * 0.07 - m * 13.1, 900 + m);
        local[m] += e.weight * f * br;
        sum += e.weight * f * br;
      } else overlay[m] = Math.max(overlay[m], wb * f);
    }
    if (sum > 0) for (let m = 0; m < mids.length; m++) out[m] += (local[m] / sum) * wb;
  }
  // накладки (камень на склонах, земля у троп) — по приоритету
  const order = [...overlay.keys()].filter((m) => overlay[m] > 0).sort((a, b) => lib.materials[mids[a]].priority - lib.materials[mids[b]].priority);
  for (const m of order) {
    const s = overlay[m];
    for (let i = 0; i < out.length; i++) out[i] *= 1 - s;
    out[m] += s;
  }
  // утёсы — материал стены доминирующего биома
  if (dominant?.cliffMaterial && ctx.slope > 45) {
    const m = mids.indexOf(dominant.cliffMaterial);
    const s = smooth(clamp((ctx.slope - 45) / 15));
    if (m >= 0) {
      for (let i = 0; i < out.length; i++) out[i] *= 1 - s;
      out[m] += s;
    }
  }
  // тропа с рваным краем
  if (pathMat) {
    const jitter = (fbm(x * 0.35, z * 0.35, 77) - 0.5) * 1.6;
    const s = smooth(clamp(0.5 - (roadDist + jitter) / 1.6));
    if (s > 0) {
      for (let i = 0; i < out.length; i++) out[i] *= 1 - s;
      // a road through several biomes is paved by each of them
      if (pathMat === "biome") for (let b = 0; b < bw.length; b++) { if (bw[b] > 0.01) { const m = mids.indexOf(lib.biomes[model.biomeIds[b]].pathMaterial ?? "dirt"); if (m >= 0) out[m] += s * bw[b]; } }
      else { const m = mids.indexOf(pathMat); if (m >= 0) out[m] += s; }
    }
  }
  // дно водоёмов
  if (depth > 0 && dominant?.shoreMaterial) {
    const m = mids.indexOf(dominant.shoreMaterial);
    const s = smooth(clamp(depth * 4));
    if (m >= 0) {
      for (let i = 0; i < out.length; i++) out[i] *= 1 - s;
      out[m] += s;
    }
  }
  let sum = 0;
  for (const v of out) sum += v;
  if (sum > 0) for (let i = 0; i < out.length; i++) out[i] /= sum;
}

// ---------------- генерация декора ----------------

interface Grids {
  nx: number; nz: number; minX: number; minZ: number; maxX: number; maxZ: number; res: number;
  biome: Float32Array; slope: Float32Array; pathDist: Float32Array; height: Float32Array; cliffDist: Float32Array; waterDist: Float32Array;
}

function generateBiomeDoodads(
  model: WorldModel,
  g: Grids,
  fits: (x: number, z: number, r: number, solid: boolean) => boolean,
  pick: (set: string | undefined, m: string | undefined, rnd: () => number) => { c: string; scale?: [number, number] } | null,
  scaleFor: (c: string, a?: [number, number], b?: [number, number]) => [number, number],
  add: (d: Omit<Doodad, "y" | "r" | "solid"> & { solid?: boolean }) => Doodad | null,
) {
  const { lib, def } = model;
  const nb = model.biomeIds.length;
  let count = 0;
  const idx = (x: number, z: number) => {
    const i = Math.max(0, Math.min(g.nx - 1, Math.round((x - g.minX) / g.res)));
    const j = Math.max(0, Math.min(g.nz - 1, Math.round((z - g.minZ) / g.res)));
    return j * g.nx + i;
  };
  // сначала твёрдые (деревья, камни), потом нетвёрдые (трава) — чтобы трава не мешала посадке
  const rules: { b: number; rule: DoodadRule; hash: number }[] = [];
  model.biomeIds.forEach((bid, b) => (lib.biomes[bid].doodads || []).forEach((rule, ri) => rules.push({ b, rule, hash: strHash(`${bid}#${ri}#${rule.set ?? rule.model}`) })));
  const isSolid = (r: DoodadRule) => r.solid ?? (r.model ? lib.catalog[r.model]?.solid : lib.sets[r.set!]?.items.some((it) => lib.catalog[it.model]?.solid)) ?? true;
  rules.sort((a, b) => Number(isSolid(b.rule)) - Number(isSolid(a.rule)));

  for (const { b, rule, hash } of rules) {
    const spacing = rule.spacing ?? (rule.set ? lib.sets[rule.set]?.spacing : undefined) ?? 3;
    const gx0 = Math.floor(g.minX / spacing), gx1 = Math.ceil(g.maxX / spacing);
    const gz0 = Math.floor(g.minZ / spacing), gz1 = Math.ceil(g.maxZ / spacing);
    for (let gz = gz0; gz <= gz1; gz++)
      for (let gx = gx0; gx <= gx1; gx++) {
        const rnd = rngFrom(def.seed, hash, gx, gz);
        const x = (gx + 0.5 + (rnd() - 0.5) * 0.85) * spacing;
        const z = (gz + 0.5 + (rnd() - 0.5) * 0.85) * spacing;
        if (x < g.minX || x > g.maxX || z < g.minZ || z > g.maxZ) continue;
        const k = idx(x, z);
        const wb = g.biome[k * nb + b];
        if (wb < 0.02) continue;
        const ctx = { pathDist: g.pathDist[k], slope: g.slope[k], height: g.height[k], waterDist: g.waterDist[k], cliffDist: g.cliffDist[k] };
        const p = rule.density * wb * whereFactor(rule.where, ctx);
        if (rnd() >= p) continue;
        if (ctx.slope > (rule.maxSlope ?? 32)) continue;
        const pk = pick(rule.set, rule.model, rnd);
        if (!pk) continue;
        const cat = lib.catalog[pk.c];
        if (!cat) continue;
        const sc = scaleFor(pk.c, pk.scale, rule.scale);
        const s = sc[0] + rnd() * (sc[1] - sc[0]);
        const solid = rule.solid ?? cat.solid;
        if (!fits(x, z, cat.radius * s, solid)) continue;
        if (add({ id: `${hash.toString(36)}:${gx}:${gz}`, c: pk.c, x, z, rot: rnd() * Math.PI * 2, s, solid, src: "gen" })) count++;
      }
  }
  return count;
}

/** Biome decals (biomes.jsonc → decals): a jittered grid per rule, chance = density × biome weight × where */
function generateBiomeDecals(model: WorldModel, g: Grids, water: Float32Array, out: Baked["objects"]["decals"], warnings: string[]) {
  const { lib, def } = model;
  const nb = model.biomeIds.length;
  let count = 0;
  model.biomeIds.forEach((bid, b) =>
    (lib.biomes[bid].decals || []).forEach((rule, ri) => {
      const ids = rule.ids.filter((id) => lib.decals[id] || (warnings.push(`нет декали: ${id} (биом ${bid})`), false));
      if (!ids.length) return;
      const hash = strHash(`${bid}#decal${ri}`);
      const spacing = rule.spacing ?? 6;
      const [s0, s1] = rule.scale ?? [0.8, 1.2];
      for (let gz = Math.floor(g.minZ / spacing); gz <= Math.ceil(g.maxZ / spacing); gz++)
        for (let gx = Math.floor(g.minX / spacing); gx <= Math.ceil(g.maxX / spacing); gx++) {
          const rnd = rngFrom(def.seed, hash, gx, gz);
          const x = (gx + 0.5 + (rnd() - 0.5) * 0.9) * spacing;
          const z = (gz + 0.5 + (rnd() - 0.5) * 0.9) * spacing;
          if (x < g.minX + 1 || x > g.maxX - 1 || z < g.minZ + 1 || z > g.maxZ - 1) continue;
          const i = Math.round((x - g.minX) / g.res), j = Math.round((z - g.minZ) / g.res);
          const k = j * g.nx + i;
          const wb = g.biome[k * nb + b];
          if (wb < 0.05 || water[k] > 0.02) continue;
          const ctx = { pathDist: g.pathDist[k], slope: g.slope[k], height: g.height[k], waterDist: g.waterDist[k], cliffDist: g.cliffDist[k] };
          if (rnd() >= rule.density * wb * whereFactor(rule.where, ctx)) continue;
          if (ctx.slope > (rule.maxSlope ?? 20) || model.cliffWallDist(x, z) < 1.5) continue;
          out.push({ id: ids[Math.floor(rnd() * ids.length)], x, z, rot: rnd() * Math.PI * 2, s: s0 + rnd() * (s1 - s0) });
          count++;
        }
    }),
  );
  return count;
}

function applyEdits(edits: EditOp[], doodads: Doodad[], lib: Library, hAt: (x: number, z: number) => number, warnings: string[]) {
  for (const e of edits) {
    if (e.op === "add") {
      if (!e.model || !e.at || !lib.catalog[e.model]) {
        warnings.push(`правка add: нет модели ${e.model}`);
        continue;
      }
      const s = e.scale ?? 1;
      doodads.push({ id: e.id ?? `edit${doodads.length}`, c: e.model, x: e.at[0], z: e.at[1], y: hAt(e.at[0], e.at[1]), rot: ((e.rot ?? 0) * Math.PI) / 180, s, solid: lib.catalog[e.model].solid, r: lib.catalog[e.model].radius * s, src: "edit" });
      continue;
    }
    const i = doodads.findIndex((d) => d.id === e.id);
    if (i < 0) {
      warnings.push(`правка ${e.op}: объект ${e.id} больше не существует`);
      continue;
    }
    const d = doodads[i];
    if (e.op === "remove") doodads.splice(i, 1);
    if (e.op === "move" && e.to) Object.assign(d, { x: e.to[0], z: e.to[1], y: hAt(e.to[0], e.to[1]), src: "edit" });
    if (e.op === "rotate" && e.rot != null) Object.assign(d, { rot: (e.rot * Math.PI) / 180, src: "edit" });
    if (e.op === "scale" && e.scale != null) Object.assign(d, { s: e.scale, r: lib.catalog[d.c].radius * e.scale, src: "edit" });
  }
}

// ---------------- спавны ----------------

function generateSpawns(
  model: WorldModel,
  v: Extract<Step, { spawns_from_biome: unknown }>["spawns_from_biome"],
  region: string,
  stepIdx: number,
  g: { nx: number; nz: number; minX: number; minZ: number; res: number; nav: Uint8Array; biome: Float32Array; pathDist: Float32Array },
  spawns: SpawnOut[],
  warnings: string[],
) {
  const reg = model.regions.find((r) => r.id === region);
  const within = v.within ? compileShape(v.within) : reg?.shape;
  if (!within) return;
  const [a, b, c, d] = within.bbox;
  const rnd = rngFrom(model.def.seed, 4242, stepIdx);
  const minSp = v.minSpacing ?? 8;
  const band = v.level ?? reg?.levelBand ?? [1, 1];
  const cw = g.nx - 1;
  const nb = model.biomeIds.length;
  let placed = 0;
  for (let t = 0; t < v.count * 80 && placed < v.count; t++) {
    const x = a + rnd() * (c - a);
    const z = b + rnd() * (d - b);
    if (within.sdf(x, z) > -2) continue;
    const i = Math.floor((x - g.minX) / g.res);
    const j = Math.floor((z - g.minZ) / g.res);
    if (i < 1 || j < 1 || i >= cw - 1 || j >= g.nz - 2) continue;
    // мобы — на тропах и полянах, рядом с игроками, не в чаще
    const k = j * g.nx + i;
    if (g.pathDist[k] > 2.5) continue;
    let ok = true;
    for (let dj = -2; dj <= 2 && ok; dj++) for (let di = -2; di <= 2 && ok; di++) if (g.nav[(j + dj) * cw + i + di] !== 1) ok = false;
    if (!ok) continue;
    if (model.keepoutDist(x, z) < 4) continue;
    if (spawns.some((s) => Math.hypot(s.x - x, s.z - z) < minSp)) continue;
    let bi = 0;
    for (let q = 1; q < nb; q++) if (g.biome[k * nb + q] > g.biome[k * nb + bi]) bi = q;
    const pool = model.lib.biomes[model.biomeIds[bi]].mobs?.pool;
    if (!pool?.length) continue;
    const mob = pool[Math.floor(rnd() * pool.length)];
    const tt = v.levelBy === "south" ? (z - b) / (d - b) : v.levelBy === "flat" ? 0.5 : (d - z) / (d - b);
    const lvl = Math.max(band[0], Math.min(band[1], Math.round(band[0] + (band[1] - band[0]) * tt)));
    spawns.push({ id: `bs${stepIdx}_${placed}`, mob, x, z, level: [lvl, lvl], count: 1, radius: 0, respawnMs: 25000, region });
    placed++;
  }
  if (placed < v.count) warnings.push(`spawns_from_biome (${region}): поставлено ${placed} из ${v.count}`);
}

// ---------------- утилиты ----------------

/** Евклидово-приближённое расстояние (м) до ближайшей единицы маски, чамфер 3-4 */
export function distanceTransform(mask: Uint8Array, nx: number, nz: number, res: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(nx * nz);
  for (let k = 0; k < d.length; k++) d[k] = mask[k] ? 0 : INF;
  const a = 1, b = Math.SQRT2;
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) {
        v = Math.min(v, d[k - nx] + a);
        if (i > 0) v = Math.min(v, d[k - nx - 1] + b);
        if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + b);
      }
      d[k] = v;
    }
  for (let j = nz - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      let v = d[k];
      if (i < nx - 1) v = Math.min(v, d[k + 1] + a);
      if (j < nz - 1) {
        v = Math.min(v, d[k + nx] + a);
        if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + b);
        if (i > 0) v = Math.min(v, d[k + nx - 1] + b);
      }
      d[k] = v;
    }
  for (let k = 0; k < d.length; k++) d[k] = Math.min(d[k] * res, 1e6);
  return d;
}

class SpatialHash {
  private cells = new Map<number, Doodad[]>();
  constructor(private size: number) {}
  private key(cx: number, cz: number) {
    return (cx + 32768) * 65536 + (cz + 32768);
  }
  add(d: Doodad) {
    const k = this.key(Math.floor(d.x / this.size), Math.floor(d.z / this.size));
    const arr = this.cells.get(k);
    if (arr) arr.push(d);
    else this.cells.set(k, [d]);
  }
  overlaps(x: number, z: number, r: number) {
    const cx = Math.floor(x / this.size), cz = Math.floor(z / this.size);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const arr = this.cells.get(this.key(cx + dx, cz + dz));
        if (arr) for (const o of arr) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2) return true;
      }
    return false;
  }
}
