import * as THREE from "three";
import { GROUND_GUTTER, groundCoverage, mulberry, shapeSdf, type ChunkField, type WorldChunk, type WorldIndex } from "@twilka/shared";
import { ROW, type Looks } from "./looks";
import { SPRITE } from "./paint";
import { Batch, bush, card, mushroom, snag, stone, tree } from "./grow";

/** Everything that grows on one chunk, as a handful of merged geometries (16 m squares + one for carpet edges). */

const FIR: Record<string, number> = { S: 3.1, M: 5.1, L: 8.1, XL: 11 };
const LEAFY: Record<string, number> = { S: 4.7, M: 6.2, L: 8.6 };
const ROCK: Record<string, number> = { S: 0.28, M: 0.5, L: 0.95 };
const GROWN = /^(veg_(spruce|oak|tree_dead|spruce_dead|bush|bush_flower|grass_clump|fern|flower|mushroom)_|rock_(boulder|pebbles)_|gen_|spruce$)/;
/** models drawn by the grower instead of GLB files */
export const isGrown = (model: string) => GROWN.test(model);

const sizeOf = (m: string) => /_(XL|S|M|L)(_|$)/.exec(m)?.[1] ?? "M";
type V3 = [number, number, number];
const WHITE: V3 = [1, 1, 1];

export function buildPlants(chunk: WorldChunk, field: ChunkField, looks: Looks, lod: 1 | 2): THREE.BufferGeometry[] {
  const { index } = looks, size = index.chunkSize, near = lod === 1, half = size / 2;
  const squares = [0, 1, 2, 3].map(() => new Batch());
  const batchAt = (x: number, z: number) => squares[(x - chunk.x >= half ? 1 : 0) + (z - chunk.z >= half ? 2 : 0)];
  const c = new THREE.Color();
  const tints = index.biomes.map((b) => (b.flora?.tints ?? []).map((t): V3 => { c.set(t); return [c.r, c.g, c.b]; }));

  for (const d of chunk.doodads) {
    const model = index.catalog[d.c]?.model ?? d.c;
    if (!isGrown(model)) continue;
    const r = mulberry(Math.round(d.x * 100) * 73856093 ^ Math.round(d.z * 100) * 19349663);
    const bi = Math.max(0, field.biomeAt(d.x, d.z)), row = (k: number) => looks.row(bi, k), f = index.biomes[bi]?.flora ?? {}, b = batchAt(d.x, d.z), { x, y, z, s } = d, sz = sizeOf(model);
    const q = 0.86 + 0.24 * r(), set = tints[bi], own = set?.length ? set[Math.floor(r() * set.length)] : WHITE, tint: V3 = [own[0] * q * (0.94 + 0.12 * r()), own[1] * q, own[2] * q * (0.92 + 0.16 * r())];
    const seg = near ? 10 : 7, sides = near ? 6 : 4, tiers = near ? 7 : 5;
    if (model.startsWith("gen_shroom")) {
      const big = sz !== "S", h = (sz === "L" ? 5.6 : sz === "M" ? 3 : 0.9) * s, o = { seg: big ? (near ? 12 : 8) : near ? 8 : 5, rows: big && near ? 4 : 2, sides: big ? sides : 4, row: row(ROW.cap), bark: row(ROW.bark), tint };
      mushroom(b, r, x, y, z, { ...o, h });
      // a family: smaller ones lean out from the same foot
      if (near) for (let i = big ? 2 : 1 + Math.floor(r() * 2); i > 0; i--) { const a = r() * 6.28, k = h * (0.12 + 0.1 * r()); mushroom(b, r, x + Math.cos(a) * k, y, z + Math.sin(a) * k, { ...o, seg: 8, rows: 2, sides: 4, h: h * (0.22 + 0.3 * r()) }); }
    } else if (model === "gen_sprig" || model.startsWith("veg_flower")) {
      if (near) for (let i = 0; i < 2; i++) card(b, r, x + (r() - 0.5) * 0.5, y, z + (r() - 0.5) * 0.5, 0.62 * s, (0.55 + 0.3 * r()) * s, SPRITE.sprig, row(r() < 0.55 ? ROW.sprigA : ROW.sprigB), WHITE, 1);
    } else if (/^veg_(tree_dead|spruce_dead)/.test(model)) snag(b, r, x, y, z, (sz === "L" ? 7.4 : 5.2) * s, sides, row(ROW.bark), near ? 7 : 4);
    else if (/^(veg_spruce|spruce$)/.test(model)) tree(b, r, x, y, z, { kind: "fir", h: (FIR[sz] ?? 6) * s, tiers, seg, sides, row: row(ROW.fir), bark: row(ROW.bark), tint });
    else if (/^(veg_oak|gen_maple)/.test(model)) tree(b, r, x, y, z, { kind: "broad", h: (LEAFY[sz] ?? 6) * s, tiers, seg, sides, row: row(ROW.broad), bark: row(ROW.bark), tint });
    else if (model.startsWith("veg_bush")) {
      const h = (sz === "L" ? 1.15 : sz === "S" ? 0.6 : 0.85) * s;
      bush(b, r, x, y, z, h, near ? 8 : 6, row(ROW.broad), tint);
      if (near && model.includes("flower")) for (let i = 0; i < 4; i++) card(b, r, x + (r() - 0.5) * h, y + h * 0.5, z + h * (0.3 + 0.4 * r()), 0.34, 0.4, SPRITE.sprig, row(ROW.sprigA + (i & 1)), WHITE, 1);
    } else if (model.startsWith("rock_")) {
      const pebbles = model.includes("pebbles"), R = (pebbles ? 0.2 : ROCK[sz] ?? 0.5) * s, snowy = !f.glow && (f.accent?.cover ?? 0) > 0.4;
      stone(b, r, x, y, z, R, !pebbles && near, row(ROW.stone), snowy);
      if (near) for (let i = pebbles ? 3 : 2; i > 0; i--) { const a = r() * 6.28, k = R * (1.3 + r()); stone(b, r, x + Math.cos(a) * k, y, z + Math.sin(a) * k, R * (pebbles ? 0.5 + 0.6 * r() : 0.2 + 0.2 * r()), false, row(ROW.stone), snowy); }
    } else if (near) { // grass clumps, ferns
      for (let i = 0; i < 2; i++) { const px = x + (r() - 0.5) * 0.7, pz = z + (r() - 0.5) * 0.7; card(b, r, px, y, pz, 0.8 * s, (0.4 + 0.25 * r()) * s, SPRITE.tuft, groundRow(chunk, index, px, pz), WHITE, 1); }
    }
  }

  const out: Batch[] = [...squares];
  if (near) {
    sprinkle(chunk, field, looks, batchAt);
    const edge = new Batch();
    for (const line of outline(chunk, index)) fringe(edge, line, chunk, index);
    out.push(edge);
  }
  return out.filter((b) => b.triangles > 0).map((b) => b.geometry());
}

const nodeAt = (chunk: WorldChunk, i: number, j: number) => {
  const gn = chunk.n + GROUND_GUTTER * 2;
  return chunk.ground[Math.max(0, Math.min(gn - 1, j + GROUND_GUTTER)) * gn + Math.max(0, Math.min(gn - 1, i + GROUND_GUTTER))];
};
const groundRow = (chunk: WorldChunk, index: WorldIndex, x: number, z: number) => nodeAt(chunk, Math.round((x - chunk.x) / index.res), Math.round((z - chunk.z) / index.res));
const thickness = (index: WorldIndex, m: number) => index.materials[index.groundOrder[m]]?.carpet ?? 0;

/** tufts and flowers scattered over the carpets: they break the flat top of the painted grass */
function sprinkle(chunk: WorldChunk, field: ChunkField, looks: Looks, batchAt: (x: number, z: number) => Batch) {
  const { index } = looks, r = mulberry(chunk.ci * 7919 + chunk.cj * 104729 + 5), size = index.chunkSize;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = chunk.x + i + r(), z = chunk.z + j + r(), m = groundRow(chunk, index, x, z), p = r(), q = r();
      if (!thickness(index, m)) continue;
      const bi = Math.max(0, field.biomeAt(x, z)), f = index.biomes[bi]?.flora ?? {}, y = localHeight(chunk, index.res, x, z), light = shadeAt(chunk, index.res, x, z);
      if (p < (f.tufts ?? 0) / 100 && index.materials[index.groundOrder[m]].struct === "tall") card(batchAt(x, z), r, x, y, z, 0.7 + 0.35 * r(), 0.42 + 0.3 * r(), SPRITE.tuft, m, WHITE, light);
      if (q < (f.sprigs ?? 0) / 100) card(batchAt(x, z), r, x, y, z, f.glow ? 0.62 : 0.4, (f.glow ? 0.55 : 0.4) + 0.3 * r(), SPRITE.sprig, looks.row(bi, r() < 0.55 ? ROW.sprigA : ROW.sprigB), WHITE, f.glow ? 1 : light);
    }
}
const shadeAt = (c: WorldChunk, res: number, x: number, z: number) => 0.35 + (0.65 * c.shade[(Math.min(c.n - 1, Math.max(0, Math.round((z - c.z) / res))) * c.n + Math.min(c.n - 1, Math.max(0, Math.round((x - c.x) / res)))) * 2]) / 255;
function localHeight(c: WorldChunk, res: number, x: number, z: number) {
  const u = Math.max(0, Math.min(c.n - 1.001, (x - c.x) / res)), v = Math.max(0, Math.min(c.n - 1.001, (z - c.z) / res)), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * c.n + i, h = c.heights;
  return ((h[k] * (1 - f) + h[k + 1] * f) * (1 - g) + (h[k + c.n] * (1 - f) + h[k + c.n + 1] * f) * g) / 100;
}

type P2 = [number, number];
const coverAt = (chunk: WorldChunk, index: WorldIndex, x: number, z: number) => groundCoverage(x, z, chunk.x, chunk.z, index.res, (i, j) => thickness(index, nodeAt(chunk, i, j)) > 0);

/** the visible border of the carpets, chained into polylines (marching squares, 0.4 m) */
function outline(chunk: WorldChunk, index: WorldIndex): P2[][] {
  const s = 0.4, n = Math.round(index.chunkSize / s), w = n + 1, C = new Float32Array(w * w);
  let any = false;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const v = coverAt(chunk, index, chunk.x + i * s, chunk.z + j * s) - 0.5; C[j * w + i] = v || 1e-4; any ||= v > 0; }
  if (!any) return [];
  const next = new Map<number, number>(), pts = new Map<number, P2>();
  const pt = (i: number, j: number, e: number) => {
    const k = (j * w + i) * 2 + e;
    if (!pts.has(k)) { const a = C[j * w + i], b = e ? C[(j + 1) * w + i] : C[j * w + i + 1], t = a / (a - b); pts.set(k, [chunk.x + (i + (e ? 0 : t)) * s, chunk.z + (j + (e ? t : 0)) * s]); }
    return k;
  };
  const SIDES: Record<number, string> = { 1: "LT", 2: "TR", 3: "LR", 4: "RD", 5: "LTRD", 6: "TD", 7: "LD", 8: "DL", 9: "DT", 10: "TRDL", 11: "DR", 12: "RL", 13: "RT", 14: "TL" };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const code = (C[j * w + i] > 0 ? 1 : 0) | (C[j * w + i + 1] > 0 ? 2 : 0) | (C[(j + 1) * w + i + 1] > 0 ? 4 : 0) | (C[(j + 1) * w + i] > 0 ? 8 : 0), S = SIDES[code];
      if (!S) continue;
      const side = (ch: string) => (ch === "T" ? pt(i, j, 0) : ch === "R" ? pt(i + 1, j, 1) : ch === "D" ? pt(i, j + 1, 0) : pt(i, j, 1));
      for (let q = 0; q < S.length; q += 2) next.set(side(S[q]), side(S[q + 1]));
    }
  const heads = new Set(next.values()), seen = new Set<number>(), lines: P2[][] = [];
  const walk = (from: number) => {
    const l: P2[] = [];
    let k: number | undefined = from;
    while (k !== undefined && !seen.has(k)) { seen.add(k); l.push(pts.get(k)!); k = next.get(k); }
    if (k !== undefined && l.length > 2) l.push(pts.get(k)!);
    if (l.length > 2) lines.push(l);
  };
  for (const k of next.keys()) if (!heads.has(k)) walk(k);
  for (const k of next.keys()) if (!seen.has(k)) walk(k);
  return lines;
}

/** ribbon of hanging blades: roots on the carpet, tips on the lower ground */
function fringe(b: Batch, line: P2[], chunk: WorldChunk, index: WorldIndex) {
  const n = line.length, closed = line[0] === line[n - 1], res = index.res;
  let u = 0, prev = -1, turn = 0;
  for (let i = 0; i < n; i++) {
    const A = line[i ? i - 1 : closed ? n - 2 : 0], B = line[i < n - 1 ? i + 1 : closed ? 1 : n - 1], P = line[i];
    const dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz) || 1, ox = -dz / l, oz = dx / l;
    const out = coverAt(chunk, index, P[0] + ox * 0.3, P[1] + oz * 0.3) > coverAt(chunk, index, P[0] - ox * 0.3, P[1] - oz * 0.3) ? -1 : 1;
    const X = ox * out, Z = oz * out, at = (d: number): P2 => [P[0] + X * d, P[1] + Z * d];
    if (i) u += Math.hypot(P[0] - line[i - 1][0], P[1] - line[i - 1][1]);
    // edges turned away from the camera show only the tips
    const w = (0.55 + 0.15 * Math.sin(u * 2.3) + 0.1 * Math.sin(u * 5.1 + 1)) * (Z < -0.3 ? 0.6 : 1), R = at(-0.42), M = at(0.02), E = at(w);
    let m = groundRow(chunk, index, ...at(-0.6));
    if (!thickness(index, m)) m = groundRow(chunk, index, ...at(-1));
    const lay = Math.floor(u / 11.2);
    if (!thickness(index, m) || index.materials[index.groundOrder[m]].struct !== "tall") { prev = -1; continue; }
    const k = b.size, top = localHeight(chunk, res, ...R), t = (u % 11.2) / 1.6, g = shadeAt(chunk, res, ...P);
    b.v(R[0], top + 0.03, R[1], 0, 1, 0, t, 0.02, SPRITE.fringe, m, 0.2, WHITE, g);
    b.v(M[0], top + 0.07, M[1], X * 0.1, 1, Z * 0.1, t, 0.42, SPRITE.fringe, m, 0.3, WHITE, g);
    b.v(E[0], Math.min(top - 0.02, localHeight(chunk, res, ...E) + 0.05), E[1], X * 0.25, 1, Z * 0.25, t, 0.98, SPRITE.fringe, m, 0.25, WHITE, g);
    if (prev >= 0 && turn === lay) for (let j = 0; j < 2; j++) { if (out < 0) b.quad(prev + j, k + j, prev + j + 1, k + j + 1); else b.quad(k + j, prev + j, k + j + 1, prev + j + 1); }
    prev = k;
    turn = lay;
  }
}

/** water surface over this chunk: 1 m grid, depth in the vertices */
export function buildWater(chunk: WorldChunk, field: ChunkField, looks: Looks): THREE.BufferGeometry | null {
  const { index } = looks, pos: number[] = [], dep: number[] = [], idx: number[] = [], n = chunk.n, step = Math.round(1 / index.res);
  for (const w of index.waters) {
    for (let j = 0; j < n - 1; j += step)
      for (let i = 0; i < n - 1; i += step) {
        const x = chunk.x + i * index.res, z = chunk.z + j * index.res;
        if (shapeSdf(w.shape, x + 0.5, z + 0.5) > 2.5) continue;
        const d = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([p, q]) => w.level - chunk.heights[(j + q * step) * n + i + p * step] / 100);
        if (Math.max(...d) < -0.1) continue;
        const k = pos.length / 3, row = looks.row(field.biomeAt(x + 0.5, z + 0.5), ROW.water);
        [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([p, q], c) => { pos.push(x + p, w.level, z + q); dep.push(d[c], row); });
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute("aD", new THREE.Float32BufferAttribute(dep, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
