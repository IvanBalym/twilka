import * as THREE from "three";
import { GROUND_GUTTER, groundCoverage, groundNoise, GROUND_NOISE_SIZE, mulberry, shapeSdf, type ChunkField, type WorldChunk, type WorldIndex } from "@twilka/shared";
import { ROW, type Looks } from "./looks";
import { SPRITE } from "./paint";
import { Batch, bush, card, mushroom, patch, snag, stone, tree } from "./grow";
import { nodeMaterial as nodeAt, pave } from "./pave";

/** Everything that grows on one chunk, as a handful of merged geometries (16 m squares + one for carpet edges). */

const FIR: Record<string, number> = { S: 6, M: 10, L: 15.5, XL: 20 };
const LEAFY: Record<string, number> = { S: 9, M: 12, L: 16.5 };
const ROCK: Record<string, number> = { S: 0.28, M: 0.5, L: 0.95 };
const GROWN = /^(veg_(spruce|oak|tree_dead|spruce_dead|bush|bush_flower|grass_clump|fern|flower|mushroom)_|rock_(boulder|pebbles)_|gen_|spruce$)/;
/** models drawn by the grower instead of GLB files */
export const isGrown = (model: string) => GROWN.test(model);

const sizeOf = (m: string) => /_(XL|S|M|L)(_|$)/.exec(m)?.[1] ?? "M";
type V3 = [number, number, number];
const WHITE: V3 = [1, 1, 1];

export function buildPlants(chunk: WorldChunk, field: ChunkField, looks: Looks, lod: 1 | 2): THREE.BufferGeometry[] {
  const job = growPlants(chunk, field, looks, lod);
  for (;;) { const s = job.next(); if (s.done) return s.value; }
}

/** the same in small steps (well under a millisecond each): the scene grows a chunk over several frames without hitches */
export function* growPlants(chunk: WorldChunk, field: ChunkField, looks: Looks, lod: 1 | 2): Generator<void, THREE.BufferGeometry[]> {
  const { index } = looks, size = index.chunkSize, near = lod === 1, half = size / 2;
  const squares = [0, 1, 2, 3].map(() => new Batch());
  const batchAt = (x: number, z: number) => squares[(x - chunk.x >= half ? 1 : 0) + (z - chunk.z >= half ? 2 : 0)];
  const c = new THREE.Color();
  const tints = index.biomes.map((b) => (b.flora?.tints ?? []).map((t): V3 => { c.set(t); return [c.r, c.g, c.b]; }));

  let turn = 0;
  for (const d of chunk.doodads) {
    const model = index.catalog[d.c]?.model ?? d.c;
    if (!isGrown(model)) continue;
    if (++turn % 8 === 0) yield;
    // a tree that stands between the camera and a road is lower: the road must stay visible
    const low = [3, 6, 9].some((q) => { const g = index.materials[index.groundOrder[field.groundAt(d.x, d.z - q)]]; return !!g && (!!g.pave || (g.carpet ?? 0) < 0); }) ? 0.72 : 1;
    const r = mulberry(Math.round(d.x * 100) * 73856093 ^ Math.round(d.z * 100) * 19349663);
    const kin = meeting(field, looks, d.x, d.z), bi = kin.biome, row = (k: number) => looks.row(bi, k), f = index.biomes[bi]?.flora ?? {}, b = batchAt(d.x, d.z), { x, y, z, s } = d, sz = sizeOf(model);
    b.blend(...kin.blend(r()));
    b.anchor(d.x, d.z); // one object — one visibility (sight.ts)
    const q = 0.86 + 0.24 * r(), set = tints[bi], own = set?.length ? set[Math.floor(r() * set.length)] : WHITE, tint: V3 = [own[0] * q * (0.94 + 0.12 * r()), own[1] * q, own[2] * q * (0.92 + 0.16 * r())];
    const seg = near ? 10 : 7, sides = near ? 6 : 4, tiers = near ? 8 : 6;
    if (model.startsWith("gen_shroom")) {
      const big = sz !== "S", h = (sz === "L" ? 11.2 : sz === "M" ? 6.2 : 1.5) * s * low, o = { seg: big ? (near ? 12 : 8) : near ? 8 : 5, rows: big && near ? 4 : 2, sides: big ? sides : 4, row: row(ROW.cap), bark: row(ROW.bark), tint };
      mushroom(b, r, x, y, z, { ...o, h });
      // a family: smaller ones lean out from the same foot
      if (near) for (let i = big ? 2 : 1 + Math.floor(r() * 2); i > 0; i--) { const a = r() * 6.28, k = h * (0.12 + 0.1 * r()); mushroom(b, r, x + Math.cos(a) * k, y, z + Math.sin(a) * k, { ...o, seg: 8, rows: 2, sides: 4, h: h * (0.22 + 0.3 * r()) }); }
    } else if (model === "gen_sprig" || model.startsWith("veg_flower")) {
      if (near) for (let i = 0; i < 2; i++) card(b, r, x + (r() - 0.5) * 0.5, y, z + (r() - 0.5) * 0.5, 0.62 * s, (0.55 + 0.3 * r()) * s, SPRITE.sprig, row(r() < 0.55 ? ROW.sprigA : ROW.sprigB), WHITE, 1);
    } else if (/^veg_(tree_dead|spruce_dead)/.test(model)) snag(b, r, x, y, z, (sz === "L" ? 13 : 9.5) * s, sides, row(ROW.bark), near ? 7 : 4);
    else if (/^(veg_spruce|spruce$)/.test(model)) tree(b, r, x, y, z, { kind: "fir", h: (FIR[sz] ?? 6) * s * low, tiers, seg, sides, row: row(ROW.fir), bark: row(ROW.bark), tint });
    else if (/^(veg_oak|gen_maple)/.test(model)) tree(b, r, x, y, z, { kind: "broad", h: (LEAFY[sz] ?? 6) * s * low, tiers, seg, sides, row: row(ROW.broad), bark: row(ROW.bark), tint });
    else if (model.startsWith("veg_bush")) {
      const h = (sz === "L" ? 1.15 : sz === "S" ? 0.6 : 0.85) * s;
      bush(b, r, x, y, z, h, near ? 9 : 6, row(ROW.broad), tint);
      if (near && model.includes("flower")) for (let i = 0; i < 4; i++) card(b, r, x + (r() - 0.5) * h, y + h * 0.5, z + h * (0.3 + 0.4 * r()), 0.34, 0.4, SPRITE.sprig, row(ROW.sprigA + (i & 1)), WHITE, 1);
    } else if (model.startsWith("rock_")) {
      const pebbles = model.includes("pebbles"), R = (pebbles ? 0.2 : ROCK[sz] ?? 0.5) * s, snowy = !f.glow && (f.accent?.cover ?? 0) > 0.4;
      stone(b, r, x, y, z, R, !pebbles && near, row(ROW.stone), snowy);
      if (near) for (let i = pebbles ? 3 : 2; i > 0; i--) { const a = r() * 6.28, k = R * (1.3 + r()); stone(b, r, x + Math.cos(a) * k, y, z + Math.sin(a) * k, R * (pebbles ? 0.5 + 0.6 * r() : 0.2 + 0.2 * r()), false, row(ROW.stone), snowy); }
    } else if (near) { // grass clumps, ferns
      for (let i = 0; i < 2; i++) { const px = x + (r() - 0.5) * 0.7, pz = z + (r() - 0.5) * 0.7; card(b, r, px, y, pz, 0.8 * s, (0.4 + 0.25 * r()) * s, SPRITE.tuft, groundRow(chunk, index, px, pz), WHITE, 1); }
    }
  }

  for (const b of squares) { b.anchor(); b.blend(); }
  yield* pave(chunk, index, near, batchAt, (x, z) => localHeight(chunk, index.res, x, z), (x, z) => shadeAt(chunk, index.res, x, z));
  const out: Batch[] = [...squares];
  if (near) {
    yield* sprinkle(chunk, field, looks, batchAt);
    const edge = new Batch();
    for (const line of yield* outline(chunk, index)) yield* fringe(edge, line, chunk, index, (x, z, luck) => meeting(field, looks, x, z).blend(luck));
    out.push(edge);
  }
  const ready: THREE.BufferGeometry[] = [];
  for (const b of out) if (b.triangles > 0) { yield; ready.push(b.geometry()); }
  return ready;
}

const groundRow = (chunk: WorldChunk, index: WorldIndex, x: number, z: number) => nodeAt(chunk, Math.round((x - chunk.x) / index.res), Math.round((z - chunk.z) / index.res));
const thickness = (index: WorldIndex, m: number) => Math.max(0, index.materials[index.groundOrder[m]]?.carpet ?? 0);

/** the biome of a plant and the neighbour it takes colours from (chunk.mix) */
function meeting(field: ChunkField, looks: Looks, x: number, z: number) {
  const all = field.mixAt(x, z), biome = Math.max(0, all[0]?.[0] ?? 0), second = all[1];
  const blend = (luck: number): [number, number, number] => {
    if (!second) return [0, 0, 0];
    const k = second[1] / (second[1] + all[0][1]);
    return [second[0], Math.max(0, Math.min(0.85, k * 1.25 + (luck - 0.5) * 0.5 * Math.min(1, k * 5))), looks.biomeGround[second[0]]];
  };
  /** small things don't blend: each belongs to one of the biomes, by their shares */
  const pick = (luck: number) => { let q = luck; for (const [b, w] of all) if ((q -= w) <= 0) return b; return biome; };
  return { biome, blend, pick };
}

/** slow noise 0..1: details come in groups with empty places between them */
const cluster = (x: number, z: number) => { const N = GROUND_NOISE_SIZE, w = (v: number) => ((Math.round(v * 3.5) % N) + N) % N; return groundNoise()[(w(z) * N + w(x)) * 4 + 2] / 255; };

/** small things over every ground: tussocks, flowers, rosettes, laid grass, stones, low shrubs */
function* sprinkle(chunk: WorldChunk, field: ChunkField, looks: Looks, batchAt: (x: number, z: number) => Batch): Generator<void, void> {
  const { index } = looks, r = mulberry(chunk.ci * 7919 + chunk.cj * 104729 + 5), size = index.chunkSize, height = (x: number, z: number) => localHeight(chunk, index.res, x, z);
  // tussocks on paths and litter take the colours of the nearest tall grass of the chunk
  const talls = index.groundOrder.map((id, m) => (index.materials[id].struct === "tall" ? m : -1)).filter((m) => m >= 0 && chunk.ground.includes(m));
  for (let j = 0; j < size; j++) {
    yield;
    for (let i = 0; i < size; i++) {
      const x = chunk.x + i + r(), z = chunk.z + j + r(), m = groundRow(chunk, index, x, z), mat = index.materials[index.groundOrder[m]], p = r(), q = r(), w = r(), v = r();
      if (!mat || mat.pave) continue;
      const kin = meeting(field, looks, x, z), bi = kin.pick(r()), y = height(x, z);
      if (index.waters.length && index.waters.some((a) => y < a.level + 0.05 && shapeSdf(a.shape, x, z) < 1)) continue;
      const f = index.biomes[bi]?.flora ?? {}, b = batchAt(x, z), light = shadeAt(chunk, index.res, x, z), row = (k: number) => looks.row(bi, k), st = mat.struct, tall = st === "tall", green = tall || st === "short", path = st === "clods" || (st === "snow" && (mat.carpet ?? 0) < 0);
      b.anchor(x, z);
      b.blend(...kin.blend(r()));
      const meadow = talls[0] ?? row(ROW.fir), g = cluster(x, z), many = g > 0.56 ? 2.4 : g < 0.42 ? 0.25 : 1, k = 0.85 + 0.3 * r(), tone: V3 = [k, k, k], snowy = st === "snow";
      // laid grass
      const border = kin.blend(0.5)[1] > 0.12; // laid grass and rosettes would look like blots there
      if (green && !border && w < 0.03 * many) patch(b, r, x, z, 1.3 + 1.3 * r(), SPRITE.matted, m, [k * 1.12, k * 1.06, k * 0.86], light, height);
      // tussocks; on short ground they are what makes it grass
      const tuft = tall ? 0.24 : st === "short" ? 0.2 : st === "litter" ? 0.06 : path ? 0.025 : snowy ? 0.018 : 0.03;
      if (p < tuft * many) for (let n = tall ? 1 : 2; n > 0; n--) card(b, r, x + (r() - 0.5) * 0.6, y, z + (r() - 0.5) * 0.5, 0.6 + 0.5 * r(), (tall ? 0.5 : 0.3) + 0.35 * r(), SPRITE.tuft, green ? m : snowy ? row(ROW.bark) : meadow, tone, light);
      if (q < ((f.sprigs ?? 0) / 100) * (green ? 1.2 * many : st === "litter" ? 0.8 : 0)) for (let n = 1 + Math.floor(r() * 3), c = r() < 0.55 ? ROW.sprigA : ROW.sprigB; n > 0; n--) card(b, r, x + (r() - 0.5) * 0.8, y, z + (r() - 0.5) * 0.8, f.glow ? 0.6 : 0.36, (f.glow ? 0.5 : 0.36) + 0.3 * r(), SPRITE.sprig, row(c), WHITE, f.glow ? 1 : light);
      if (!snowy && !path && !tall && !border && v < 0.05 * many) patch(b, r, x, z, 0.4 + 0.45 * r(), SPRITE.rosette, row(r() < 0.5 ? ROW.broad : ROW.fir), tone, light, height, 0.06);
      // stones: mostly small, sometimes a family round a bigger one
      const s0 = path ? 0.075 : st === "pebbles" ? 0.09 : 0.022 * many;
      if (v > 1 - s0) {
        const R = path ? 0.05 + 0.08 * r() : 0.09 + 0.26 * r() * r(), cap = !f.glow && (f.accent?.cover ?? 0) > 0.4;
        stone(b, r, x, y, z, R, R > 0.24, row(ROW.stone), cap);
        for (let n = Math.floor(r() * 4); n > 0; n--) { const a = r() * 6.28, d = R * (1.4 + 1.6 * r()); stone(b, r, x + Math.cos(a) * d, height(x + Math.cos(a) * d, z + Math.sin(a) * d), z + Math.sin(a) * d, R * (0.25 + 0.3 * r()), false, row(ROW.stone), cap); }
      } else if (!path && st !== "pebbles" && v > 0.984 - 0.01 * many && v < 0.984) bush(b, r, x, y, z, 0.28 + 0.3 * r(), 6, row(ROW.broad), tone);
    }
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
function* outline(chunk: WorldChunk, index: WorldIndex): Generator<void, P2[][]> {
  const s = 0.4, n = Math.round(index.chunkSize / s), w = n + 1, C = new Float32Array(w * w);
  let any = false;
  for (let j = 0; j <= n; j++) { if (j % 8 === 7) yield; for (let i = 0; i <= n; i++) { const v = coverAt(chunk, index, chunk.x + i * s, chunk.z + j * s) - 0.5; C[j * w + i] = v || 1e-4; any ||= v > 0; } }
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

/**
 * Edge of a carpet: single tussocks, not a trim. They start at different depths inside the carpet, lean partly outwards
 * and partly the way the painted grass is combed (down the screen), and hang over the border by different lengths.
 */
function* fringe(b: Batch, line: P2[], chunk: WorldChunk, index: WorldIndex, kin: (x: number, z: number, luck: number) => [number, number, number]): Generator<void, void> {
  const n = line.length, res = index.res, h = (x: number, z: number) => localHeight(chunk, res, x, z);
  for (let i = 1; i < n; i++) {
    if (i % 12 === 0) yield;
    const A = line[i - 1], B = line[i], dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz);
    if (l < 1e-3) continue;
    const cx = (A[0] + B[0]) / 2, cz = (A[1] + B[1]) / 2, ox = -dz / l, oz = dx / l;
    const out = coverAt(chunk, index, cx + ox * 0.3, cz + oz * 0.3) > coverAt(chunk, index, cx - ox * 0.3, cz - oz * 0.3) ? -1 : 1, X = ox * out, Z = oz * out;
    const r = mulberry(Math.round(cx * 64) * 73856093 ^ Math.round(cz * 64) * 19349663), wild = cluster(cx * 1.7, cz * 1.7);
    let m = groundRow(chunk, index, cx - X * 0.6, cz - Z * 0.6);
    if (!thickness(index, m)) m = groundRow(chunk, index, cx - X, cz - Z);
    if (!thickness(index, m) || index.materials[index.groundOrder[m]].struct !== "tall") continue;
    // three depths: over the border, on it, and well inside the carpet; fewer and fewer inwards
    for (let q = l * (5 + 5 * wild); q > 0; q--) {
      if (q < 1 && r() > q) break;
      const t = r(), depth = r() < 0.55 ? 0.05 + 0.35 * r() : 0.35 + 1.5 * r() * r(), reach = (0.55 + 0.55 * r()) * (0.75 + 0.6 * wild), w = (0.5 + 0.45 * r()) * (Z < -0.3 ? 0.8 : 1);
      const px = A[0] + dx * t - X * depth, pz = A[1] + dz * t - Z * depth;
      // direction: outwards near the border, combed deeper inside
      const k = Math.min(1, depth / 1.1), a = Math.atan2(Z, X), c = Math.cos(a) * (1 - k) + (r() - 0.5) * 0.7, d = Math.sin(a) * (1 - k) + 0.35 + 0.65 * k + (r() - 0.5) * 0.5, L = Math.hypot(c, d) || 1, ux = c / L, uz = d / L;
      const ex = px + ux * reach, ez = pz + uz * reach, mx = px + ux * reach * 0.5, mz = pz + uz * reach * 0.5, top = h(px, pz), g = shadeAt(chunk, res, px, pz), v0 = (b.blend(...kin(px, pz, r())), b.size), tone = 0.86 + 0.24 * r();
      const row = (x: number, z: number, y: number, v: number, ww: number, wind: number) => { for (const e of [-1, 1]) b.v(x - uz * e * ww, y, z + ux * e * ww, ux * 0.15, 1, uz * 0.15, e < 0 ? 0.01 : 0.99, v, SPRITE.fringe, m, wind, [tone, tone, tone], g); };
      row(px, pz, top + 0.02, 0.01, w * 0.5, 0.05);
      row(mx, mz, Math.max(h(mx, mz), top - 0.1) + 0.11, 0.5, w * 0.55, 0.25);
      row(ex, ez, Math.min(top + 0.02, h(ex, ez) + 0.05), 0.99, w * 0.6, 0.3);
      b.quad(v0 + 1, v0, v0 + 3, v0 + 2); b.quad(v0 + 3, v0 + 2, v0 + 5, v0 + 4);
    }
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
        const k = pos.length / 3, row = looks.row(field.mixAt(x + 0.5, z + 0.5)[0]?.[0] ?? 0, ROW.water);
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
