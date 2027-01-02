import { SIGHT_RANGE, sightBlocked, type ChunkField, type WorldChunk } from "@twilka/shared";

/**
 * CPU side of the hero's sight. Two world-aligned half-metre grids:
 *  - data: the ground. Light travels along rays and FADES inside solid cells instead of stopping at their face, so the
 *    front of a wood or a wall is lit, its depth sinks into shade, and the shadow starts behind the obstacle;
 *  - objects: one value per standing object, taken from the ground in front of it (on the hero's side). A tree or a
 *    house is lit as a whole or not at all, never cut in half by the edge of a shadow.
 * Both hold R/G = previous/current visibility, B/A = previous/current exploration.
 */
export const CELL = 0.5;
/** side of the GPU copy, cells (power of two): 128 m around the hero, more than the camera ever shows */
export const WINDOW = 256;
const RAYS = 384;
const START = 0.7;
const STEP = 0.25;
const STEPS = Math.ceil(SIGHT_RANGE / STEP) + 2;
const directions = Array.from({ length: RAYS }, (_, i) => {
  const a = i * 2 * Math.PI / RAYS;
  return [Math.cos(a), Math.sin(a)];
});
const radius = Math.ceil(SIGHT_RANGE / CELL);
/** cells within sight: offsets, and where on the rays their light is read (ray, step, fraction, fade at the rim) */
const SI: number[] = [], SJ: number[] = [], SR: number[] = [], SK: number[] = [], SF: number[] = [], SE: number[] = [];
for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
  const dist = Math.hypot(i, j) * CELL;
  if (dist >= SIGHT_RANGE) continue;
  const k = Math.floor(dist / STEP);
  SI.push(i); SJ.push(j); SR.push((Math.round(Math.atan2(j, i) * RAYS / (2 * Math.PI)) + RAYS) % RAYS);
  SK.push(k); SF.push(dist / STEP - k); SE.push(Math.min(1, (SIGHT_RANGE - dist) / 5));
}
const stI = Int16Array.from(SI), stJ = Int16Array.from(SJ), stR = Int16Array.from(SR), stK = Int16Array.from(SK), stF = Float32Array.from(SF), stE = Float32Array.from(SE);
/** side of the local map of obstacles */
const SIDE = radius * 2 + 5;

/** x, z, radius, then the next object */
export type SightObjects = Float32Array;

/** one grid with a transition: values written since the last turn become "previous" on the next one */
class Layer {
  readonly data: Uint8Array<ArrayBuffer>;
  private live: number[] = [];
  private expired: number[] = [];
  constructor(size: number) { this.data = new Uint8Array(size * 4); }
  turn(reset: boolean) {
    const a = this.data;
    // finish the previous transition even for cells that are no longer touched
    for (const k of this.expired) a[k] = 0;
    for (const k of this.live) { a[k] = reset ? 0 : a[k + 1]; a[k + 1] = 0; a[k + 2] = a[k + 3]; }
    [this.expired, this.live] = [this.live, this.expired];
    this.live.length = 0;
  }
  /** seen and known: 0..255; several writers of a cell keep the strongest */
  put(k: number, seen: number, known: number) {
    const a = this.data;
    this.live.push(k);
    if (seen > a[k + 1]) a[k + 1] = seen;
    if (known > a[k + 3]) a[k + 3] = known;
  }
}

export class Veil {
  readonly width: number;
  readonly height: number;
  private readonly ground: Layer;
  private readonly things: Layer;
  private readonly light = new Float32Array(RAYS * STEPS);
  private readonly keep = new Float32Array(SIDE * SIDE);
  readonly groundWindow = new Uint8Array(WINDOW * WINDOW * 4);
  readonly objectWindow = new Uint8Array(WINDOW * WINDOW * 4);
  /** copy the surroundings of the hero into the cyclic windows: cell (i, j) of the world lives at (i mod W, j mod W) */
  fillWindows(x: number, z: number) {
    const i0 = Math.floor((x - this.bounds[0]) / CELL) - WINDOW / 2, j0 = Math.floor((z - this.bounds[1]) / CELL) - WINDOW / 2, M = WINDOW - 1;
    for (const [from, to] of [[this.data, this.groundWindow], [this.objects, this.objectWindow]]) {
      const a = new Uint32Array(from.buffer), b = new Uint32Array(to.buffer);
      for (let j = j0; j < j0 + WINDOW; j++) {
        const row = (j & M) * WINDOW;
        if (j < 0 || j >= this.height) { b.fill(0, row, row + WINDOW); continue; }
        for (let i = i0; i < i0 + WINDOW; ) { // runs between the edges of the world and the seam of the window
          const end = Math.min(i0 + WINDOW, (i | M) + 1);
          const p = Math.max(i, 0), q = Math.min(end, this.width);
          if (i < p) b.fill(0, row + (i & M), row + (i & M) + Math.min(end, p) - i);
          if (q > p) b.set(a.subarray(j * this.width + p, j * this.width + q), row + (p & M));
          if (end > q) b.fill(0, row + (Math.max(q, i) & M), row + ((end - 1) & M) + 1);
          i = end;
        }
      }
    }
  }
  get data() { return this.ground.data; }
  get objects() { return this.things.data; }
  constructor(readonly bounds: readonly number[]) {
    this.width = Math.ceil((bounds[2] - bounds[0]) / CELL);
    this.height = Math.ceil((bounds[3] - bounds[1]) / CELL);
    this.ground = new Layer(this.width * this.height);
    this.things = new Layer(this.width * this.height);
  }
  offset(x: number, z: number) {
    const i = Math.floor((x - this.bounds[0]) / CELL), j = Math.floor((z - this.bounds[1]) / CELL);
    return i < 0 || i >= this.width || j < 0 || j >= this.height ? -1 : 4 * (i + j * this.width);
  }
  /** fading: how much light a metre of this cell swallows, 0 — open ground */
  cast(x: number, z: number, fading: (x: number, z: number) => number, reset = false, lists: Iterable<SightObjects> = []) {
    this.ground.turn(reset);
    this.things.turn(reset);
    const L = this.light, cx = Math.floor((x - this.bounds[0]) / CELL), cz = Math.floor((z - this.bounds[1]) / CELL);
    // what a ray step keeps in every cell around: asked once per cell, not once per step
    const keep = this.keep, half = SIDE >> 1, i0 = cx - half, j0 = cz - half;
    for (let j = 0, k = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++, k++) {
      const f = fading(this.bounds[0] + (i0 + i + 0.5) * CELL, this.bounds[1] + (j0 + j + 0.5) * CELL);
      keep[k] = f > 0 ? Math.exp(-f * STEP) : 1;
    }
    const ox = (x - this.bounds[0]) / CELL - i0, oz = (z - this.bounds[1]) / CELL - j0, first = Math.ceil(START / STEP);
    for (let i = 0; i < RAYS; i++) {
      const dx = (directions[i][0] * STEP) / CELL, dz = (directions[i][1] * STEP) / CELL, row = i * STEPS;
      let v = 1, k = 0;
      for (; k < STEPS; k++) {
        if (k >= first) { v *= keep[((oz + dz * k) | 0) * SIDE + ((ox + dx * k) | 0)]; if (v < 0.01) break; }
        L[row + k] = v;
      }
      L.fill(0, row + k, row + STEPS);
    }
    const last = (RAYS - 1) * STEPS;
    for (let n = 0; n < stI.length; n++) {
      const i = cx + stI[n], j = cz + stJ[n];
      if (i < 0 || i >= this.width || j < 0 || j >= this.height) continue;
      const f = stF[n], r0 = stR[n] * STEPS, r = r0 + stK[n], b = (r0 === last ? 0 : r0 + STEPS) + stK[n], c = (r0 === 0 ? last : r0 - STEPS) + stK[n];
      const v = (0.5 * L[r] + 0.25 * (L[b] + L[c])) * (1 - f) + (0.5 * L[r + 1] + 0.25 * (L[b + 1] + L[c + 1])) * f, seen = Math.round(255 * v * stE[n]);
      this.ground.put(4 * (j * this.width + i), seen, seen);
    }
    // objects: the best lit point of the side turned to the hero
    const a = this.ground.data;
    for (const list of lists)
      for (let n = 0; n < list.length; n += 3) {
        const px = list[n], pz = list[n + 1], R = list[n + 2] + 0.45, dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
        if (d > SIGHT_RANGE + R) continue;
        const k = this.offset(px + NUDGE, pz + NUDGE);
        if (k < 0) continue;
        let seen = 0, known = 0;
        const look = (lx: number, lz: number) => { const q = this.offset(lx, lz); if (q >= 0) { seen = Math.max(seen, a[q + 1]); known = Math.max(known, a[q + 3]); } };
        if (d <= R) seen = known = 255;
        else {
          const ux = dx / d, uz = dz / d;
          look(px, pz);
          for (const t of [0, 0.8, -0.8, 1.5, -1.5]) { const c = Math.cos(t) * R, s = Math.sin(t) * R; look(px + ux * c - uz * s, pz + uz * c + ux * s); }
        }
        // 1 marks "there is an object here" for the shader
        this.things.put(k, Math.min(255, Math.round(seen * 1.35)), Math.max(1, known));
      }
  }
}
/** anchors lie on a centimetre grid: keep them off the borders of cells (the shader adds the same) */
export const NUDGE = 0.003;

/** how much light a metre takes away: a wood or a building thins it out, a cliff above the eyes stops it at once */
const WOOD = 0.95, CLIFF = 2.4;
// The great majority of ray steps are over open ground. Reuse the chunk for consecutive
// samples and consult the shared height/water test only for solid navigation cells.
export function rayFading(field: ChunkField, eye: number) {
  let chunk: WorldChunk | undefined;
  const { res, chunkSize, waters } = field.index;
  return (x: number, z: number): number => {
    if (!chunk || x < chunk.x || z < chunk.z || x >= chunk.x + chunkSize || z >= chunk.z + chunkSize)
      chunk = field.chunkAt(x, z);
    if (!chunk) return CLIFF;
    const i = Math.floor((x - chunk.x) / res), j = Math.floor((z - chunk.z) / res);
    if (chunk.nav[j * (chunk.n - 1) + i] !== 0 || !sightBlocked(field, waters, x, z, eye)) return 0;
    return field.heightAt(x, z) > eye + 1.6 ? CLIFF : WOOD;
  };
}

/** walls made of modules are lit by place, not as whole objects: otherwise neighbours would differ by a step */
const MODULAR = /^(cliff_|ruin_wall|prop_(rail|pipe)|bld_(castle_wall|palisade|fence|bridge|dock))/;
const known = new WeakMap<WorldChunk, SightObjects>();
export function sightObjects(field: ChunkField, chunk: WorldChunk): SightObjects {
  let list = known.get(chunk);
  if (!list) {
    const out: number[] = [];
    for (const d of chunk.doodads) { const c = field.index.catalog[d.c]; if (!MODULAR.test(d.c)) out.push(d.x, d.z, (c?.radius ?? 0.3) * d.s); }
    known.set(chunk, (list = Float32Array.from(out)));
  }
  return list;
}
