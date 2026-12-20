import fs from "fs";
import path from "path";
import zlib from "zlib";
import type { Baked } from "./bake";

/**
 * Формат для игры (apps/client/public/world):
 *   index.json            — мир, регионы, интерактивы, спавны, палитры, каталог
 *   chunks/<ci>_<cj>.json — декорации, палитра материалов, биомы 8×8
 *   chunks/<ci>_<cj>.bin  — Int16 высоты (см) n×n | Uint8 веса n×n×P | Uint8 навигация 64×64
 */

export interface ChunkStat {
  id: string;
  ci: number;
  cj: number;
  doodads: number;
  tris: number;
  palette: string[];
  bytes: number;
  gzBytes: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function writeOutput(b: Baked, outDir: string): ChunkStat[] {
  const { model } = b;
  const { def, lib } = model;
  const cs = def.chunkSize;
  const cells = Math.round(cs / b.res);
  const n = cells + 1;
  const nm = model.materialIds.length;
  const nb = model.biomeIds.length;
  const chunksX = Math.round((b.nx - 1) / cells);
  const chunksZ = Math.round((b.nz - 1) / cells);
  if (Math.abs((b.nx - 1) / cells - chunksX) > 1e-6 || Math.abs((b.nz - 1) / cells - chunksZ) > 1e-6) {
    throw new Error(`Границы мира должны быть кратны размеру чанка (${cs} м)`);
  }
  fs.rmSync(path.join(outDir, "chunks"), { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, "chunks"), { recursive: true });

  const stats: ChunkStat[] = [];
  const byChunk = new Map<string, typeof b.doodads>();
  for (const d of b.doodads) {
    const ci = Math.floor((d.x - b.ox) / cs);
    const cj = Math.floor((d.z - b.oz) / cs);
    const k = `${ci}_${cj}`;
    const arr = byChunk.get(k);
    if (arr) arr.push(d);
    else byChunk.set(k, [d]);
  }
  const cw = b.nx - 1;

  for (let cj = 0; cj < chunksZ; cj++)
    for (let ci = 0; ci < chunksX; ci++) {
      const id = `${ci}_${cj}`;
      const i0 = ci * cells;
      const j0 = cj * cells;
      // палитра: материалы с заметным весом в чанке (до 8)
      const sums = new Float64Array(nm);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = (j0 + j) * b.nx + i0 + i;
        for (let m = 0; m < nm; m++) sums[m] += b.material[k * nm + m];
      }
      const total = sums.reduce((a, v) => a + v, 0);
      const pal = [...sums.keys()].filter((m) => sums[m] / total > 0.002).sort((a, c) => sums[c] - sums[a]).slice(0, 8);
      const P = pal.length;
      const heights = new Int16Array(n * n);
      const weights = new Uint8Array(n * n * P);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = (j0 + j) * b.nx + i0 + i;
        heights[j * n + i] = Math.round(b.height[k] * 100);
        let s = 0;
        for (const m of pal) s += b.material[k * nm + m];
        let acc = 0;
        pal.forEach((m, p) => {
          const w = p === P - 1 ? 255 - acc : Math.round((b.material[k * nm + m] / (s || 1)) * 255);
          weights[(j * n + i) * P + p] = Math.max(0, w);
          acc += Math.max(0, w);
        });
      }
      const nav = new Uint8Array(cells * cells);
      for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) nav[j * cells + i] = b.nav[(j0 + j) * cw + i0 + i];
      // биом-доминанта 8×8 (4 м) — для атмосферы и звука
      const bgrid: number[] = [];
      const step = Math.round(4 / b.res);
      for (let j = 0; j < cells; j += step) for (let i = 0; i < cells; i += step) {
        const k = (j0 + j + step / 2) * b.nx + i0 + i + step / 2;
        let bi = 0;
        for (let q = 1; q < nb; q++) if (b.biome[k * nb + q] > b.biome[k * nb + bi]) bi = q;
        bgrid.push(bi);
      }
      const ds = byChunk.get(id) || [];
      const bin = Buffer.concat([Buffer.from(heights.buffer), Buffer.from(weights.buffer), Buffer.from(nav.buffer)]);
      fs.writeFileSync(path.join(outDir, "chunks", `${id}.bin`), bin);
      const json = {
        id,
        ci,
        cj,
        x: b.ox + ci * cs,
        z: b.oz + cj * cs,
        n,
        palette: pal.map((m) => model.materialIds[m]),
        biomes: bgrid,
        doodads: ds.map((d) => ({ id: d.id, c: d.c, x: r2(d.x), y: r2(d.y), z: r2(d.z), r: r2(d.rot), s: r2(d.s), ...(d.sx ? { sx: r2(d.sx) } : {}), ...(d.solid ? {} : { ns: 1 }) })),
      };
      const js = JSON.stringify(json);
      fs.writeFileSync(path.join(outDir, "chunks", `${id}.json`), js);
      const tris = ds.reduce((a, d) => a + (lib.catalog[d.c]?.tris ?? 0), 0) + cells * cells * 2;
      stats.push({ id, ci, cj, doodads: ds.length, tris, palette: json.palette, bytes: bin.length + js.length, gzBytes: zlib.gzipSync(bin).length + zlib.gzipSync(js).length });
    }

  const index = {
    version: 1,
    name: def.name,
    bounds: def.bounds,
    chunkSize: cs,
    res: b.res,
    verts: n,
    cliffStep: def.cliffStep,
    defaultBiome: def.defaultBiome,
    chunks: { x: chunksX, z: chunksZ },
    biomes: model.biomeIds.map((id) => {
      const bd = lib.biomes[id];
      return { id, name: bd.name, color: bd.color, ambience: bd.ambience ?? {}, particles: bd.particles ?? [], vegetationTint: bd.vegetationTint ?? null };
    }),
    materials: Object.fromEntries(model.materialIds.map((id) => [id, { name: lib.materials[id].name, procedural: lib.materials[id].procedural, texture: lib.materials[id].texture ?? null, priority: lib.materials[id].priority }])),
    catalog: Object.fromEntries(Object.values(lib.catalog).map((c) => [c.id, { model: c.model, radius: c.radius, solid: c.solid }])),
    regions: model.regions.map((r) => ({ id: r.id, name: r.name, levelBand: r.levelBand, music: r.music, safe: !!r.raw.safe, shape: r.raw.shape })),
    playerSpawns: b.objects.playerSpawns,
    interactables: b.objects.interactables,
    buildings: b.objects.buildings,
    spawns: b.spawns,
    lights: b.objects.lights,
    emitters: b.objects.emitters,
    cameraRegions: b.objects.cameraRegions,
    decals: b.objects.decals.map((d) => ({ id: d.id, x: Math.round(d.x * 100) / 100, z: Math.round(d.z * 100) / 100, r: Math.round(d.rot * 1000) / 1000, s: Math.round(d.s * 100) / 100 })),
    decalDefs: Object.fromEntries([...new Set(b.objects.decals.map((d) => d.id))].sort().map((id) => {
      const dd = lib.decals[id];
      return [id, { size: dd.size_m, mode: dd.mode, tint: dd.tint ?? null, file: dd.file, ...(dd.emissive ? { emissive: dd.emissive } : {}) }];
    })),
    waters: model.waters.map((w) => ({ level: w.level, shape: w.raw })),
  };
  fs.writeFileSync(path.join(outDir, "index.json"), JSON.stringify(index, null, 1));
  return stats;
}
