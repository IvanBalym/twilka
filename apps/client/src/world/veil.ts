import { SIGHT_RANGE, SIGHT_STEP, sightBlocked } from "@twilka/shared";

// R/G = previous/current visibility, B/A = previous/current exploration.
// Use the same world texel centres at every update so walking never drags shadows.
export const CELL = 0.5;
const RAYS = 384;
const START = 0.7;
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
export class Veil {
  readonly data: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
  private readonly reach = new Float32Array(RAYS);
  private previous = new Int32Array(stencil.length);
  private count = 0;
  private expired = new Int32Array(stencil.length);
  private expiredCount = 0;
  constructor(readonly bounds: readonly number[]) {
    this.width = Math.ceil((bounds[2] - bounds[0]) / CELL);
    this.height = Math.ceil((bounds[3] - bounds[1]) / CELL);
    this.data = new Uint8Array(this.width * this.height * 4);
  }
  offset(x: number, z: number) {
    const i = Math.floor((x - this.bounds[0]) / CELL), j = Math.floor((z - this.bounds[1]) / CELL);
    return i < 0 || i >= this.width || j < 0 || j >= this.height ? -1 : 4 * (i + j * this.width);
  }
  cast(x: number, z: number, blocked: (x: number, z: number) => boolean, reset = false) {
    const a = this.data;
    // Finish the previous transition even for cells that left the stencil.
    for (let i = 0; i < this.expiredCount; i++) a[this.expired[i]] = 0;
    for (let i = 0; i < this.count; i++) {
      const k = this.previous[i];
      a[k] = reset ? 0 : a[k + 1];
      a[k + 1] = 0;
      a[k + 2] = a[k + 3];
    }
    const spare = this.expired;
    this.expired = this.previous;
    this.expiredCount = this.count;
    this.previous = spare;
    this.count = 0;
    const cx = Math.floor((x - this.bounds[0]) / CELL), cz = Math.floor((z - this.bounds[1]) / CELL);
    for (let i = 0; i < RAYS; i++) {
      const [dx, dz] = directions[i];
      let d = START;
      while (d < SIGHT_RANGE && !blocked(x + dx * d, z + dz * d)) d += SIGHT_STEP;
      this.reach[i] = Math.min(d, SIGHT_RANGE);
    }
    for (const s of stencil) {
      const i = cx + s.i, j = cz + s.j;
      if (i < 0 || i >= this.width || j < 0 || j >= this.height) continue;
      const k = 4 * (j * this.width + i);
      this.previous[this.count++] = k;
      const range = clamp((SIGHT_RANGE - s.dist) / 2.5);
      // Filter visibility, never distances: an isolated gap cannot extend adjacent rays.
      const r = s.ray, d = s.dist;
      const coverage = .5 * clamp(this.reach[r] + 1 - d)
        + .25 * clamp(this.reach[(r + 1) % RAYS] + 1 - d)
        + .25 * clamp(this.reach[(r + RAYS - 1) % RAYS] + 1 - d);
      a[k + 1] = Math.round(255 * coverage * range);
      a[k + 3] = Math.max(a[k + 3], a[k + 1]);
    }
  }
}

// The great majority of ray steps are over open ground. Reuse the chunk for consecutive
// samples and consult the shared height/water test only for solid navigation cells.
export function rayBlocker(field: import("@twilka/shared").ChunkField, eye: number) {
  let chunk: import("@twilka/shared").WorldChunk | undefined;
  const { res, chunkSize, waters } = field.index;
  return (x: number, z: number): boolean => {
    if (!chunk || x < chunk.x || z < chunk.z || x >= chunk.x + chunkSize || z >= chunk.z + chunkSize)
      chunk = field.chunkAt(x, z);
    if (!chunk) return true;
    const i = Math.floor((x - chunk.x) / res), j = Math.floor((z - chunk.z) / res);
    return chunk.nav[j * (chunk.n - 1) + i] === 0 && sightBlocked(field, waters, x, z, eye);
  };
}
