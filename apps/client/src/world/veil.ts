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
const RAYS = 384;
const START = 0.7;
const STEP = 0.25;
const STEPS = Math.ceil(SIGHT_RANGE / STEP) + 2;
const directions = Array.from({ length: RAYS }, (_, i) => {
  const a = i * 2 * Math.PI / RAYS;
  return [Math.cos(a), Math.sin(a)];
});
const radius = Math.ceil(SIGHT_RANGE / CELL);
const stencil: { i: number; j: number; ray: number; dist: number }[] = [];
for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
  const dist = Math.hypot(i, j) * CELL;
  if (dist < SIGHT_RANGE)
    stencil.push({ i, j, dist, ray: (Math.round(Math.atan2(j, i) * RAYS / (2 * Math.PI)) + RAYS) % RAYS });
}
const clamp = (v: number) => Math.max(0, Math.min(1, v));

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
    for (let i = 0; i < RAYS; i++) {
      const [dx, dz] = directions[i], row = i * STEPS;
      let v = 1, k = 0;
      for (; k < STEPS; k++) {
        const d = k * STEP;
        if (d >= START) { const f = fading(x + dx * d, z + dz * d); if (f > 0) v *= Math.exp(-f * STEP); }
        if (v < 0.01) break;
        L[row + k] = v;
      }
      L.fill(0, row + k, row + STEPS);
    }
    const at = (ray: number, d: number) => {
      const u = d / STEP, k = u | 0, f = u - k, r = ((ray + RAYS) % RAYS) * STEPS + k;
      return L[r] * (1 - f) + L[r + 1] * f;
    };
    for (const s of stencil) {
      const i = cx + s.i, j = cz + s.j;
      if (i < 0 || i >= this.width || j < 0 || j >= this.height) continue;
      const range = clamp((SIGHT_RANGE - s.dist) / 5), v = 0.5 * at(s.ray, s.dist) + 0.25 * at(s.ray + 1, s.dist) + 0.25 * at(s.ray - 1, s.dist);
      const seen = Math.round(255 * v * range);
      this.ground.put(4 * (j * this.width + i), seen, seen);
    }
    // objects: the best lit point of the side turned to the hero
    const a = this.ground.data;
    for (const list of lists)
      for (let n = 0; n < list.length; n += 3) {
        const ox = list[n], oz = list[n + 1], R = list[n + 2] + 0.45, dx = x - ox, dz = z - oz, d = Math.hypot(dx, dz);
        if (d > SIGHT_RANGE + R) continue;
        const k = this.offset(ox + NUDGE, oz + NUDGE);
        if (k < 0) continue;
        let seen = 0, known = 0;
        const look = (px: number, pz: number) => { const q = this.offset(px, pz); if (q >= 0) { seen = Math.max(seen, a[q + 1]); known = Math.max(known, a[q + 3]); } };
        if (d <= R) seen = known = 255;
        else {
          const ux = dx / d, uz = dz / d;
          look(ox, oz);
          for (const t of [0, 0.8, -0.8, 1.5, -1.5]) { const c = Math.cos(t) * R, s = Math.sin(t) * R; look(ox + ux * c - uz * s, oz + uz * c + ux * s); }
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
