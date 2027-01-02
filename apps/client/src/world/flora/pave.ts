import { GROUND_GUTTER, groundCoverage, mulberry, type WorldChunk, type WorldIndex } from "@twilka/shared";
import type { Batch } from "./grow";
import { SPRITE } from "./paint";

/**
 * Real paving stones: cells of a jittered grid, cut by their neighbours, chamfered and raised above a gritty bed.
 * Every stone has its own tilt, height and tone; the edge of a pavement breaks up, some stones are lost.
 * The grid lives in world space, so stones match across chunks.
 */
type P2 = [number, number];
const hash = (i: number, j: number, k: number) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** how far the bed lies under the walking height; stones rise back to it */
export const BED = 0.1;

export const nodeMaterial = (c: WorldChunk, i: number, j: number) => {
  const gn = c.n + GROUND_GUTTER * 2, k = (v: number) => Math.max(0, Math.min(gn - 1, v + GROUND_GUTTER));
  return c.ground[k(j) * gn + k(i)];
};

export function* pave(chunk: WorldChunk, index: WorldIndex, near: boolean, batchAt: (x: number, z: number) => Batch, height: (x: number, z: number) => number, light: (x: number, z: number) => number): Generator<void, void> {
  const used = new Set(chunk.ground), size = index.chunkSize;
  for (const [m, id] of index.groundOrder.entries()) {
    const o = index.materials[id].pave;
    if (!o || !used.has(m)) continue;
    const s = o.size, site = (i: number, j: number): P2 => [(i + 0.5 + (j & 1 ? 0.25 : -0.25) + o.jitter * (hash(i, j, 1) - 0.5)) * s, (j + 0.5 + o.jitter * (hash(i, j, 2) - 0.5)) * s * 0.9];
    const cover = (x: number, z: number) => groundCoverage(x, z, chunk.x, chunk.z, index.res, (p, q) => nodeMaterial(chunk, p, q) === m);
    for (let j = Math.floor(chunk.z / s / 0.9) - 1; j <= (chunk.z + size) / s / 0.9 + 1; j++) {
      yield;
      for (let i = Math.floor(chunk.x / s) - 1; i <= (chunk.x + size) / s + 1; i++) {
        const [x, z] = site(i, j);
        if (x < chunk.x || z < chunk.z || x >= chunk.x + size || z >= chunk.z + size) continue;
        const c = cover(x, z), luck = hash(i, j, 3);
        if (c < 0.3 + 0.4 * luck || hash(i, j, 4) < o.lost) continue;
        const worn = Math.min(1, (c - 0.3) / 0.6), r = mulberry((hash(i, j, 5) * 4294967296) >>> 0), joint = s * (0.022 + 0.026 * r());
        // Voronoi cell around the site
        let poly: P2[] = [[-s, -s], [s, -s], [s, s], [-s, s]];
        for (let b = -2; b <= 2 && poly.length; b++)
          for (let a = -2; a <= 2; a++) {
            if (!a && !b) continue;
            const q = site(i + a, j + b), dx = q[0] - x, dz = q[1] - z, l = Math.hypot(dx, dz), d = l / 2 - joint, side = (p: P2) => (p[0] * dx + p[1] * dz) / l - d, out: P2[] = [];
            poly.forEach((p, k) => {
              const n = poly[(k + 1) % poly.length], A = side(p), B = side(n);
              if (A <= 0) out.push(p);
              if (A * B < 0) { const t = A / (A - B); out.push([p[0] + (n[0] - p[0]) * t, p[1] + (n[1] - p[1]) * t]); }
            });
            poly = out;
          }
        // drop tiny sides, cut the corners
        poly = poly.filter((p, k) => { const n = poly[(k + 1) % poly.length]; return Math.hypot(n[0] - p[0], n[1] - p[1]) > s * 0.1; });
        if (poly.length < 3) continue;
        if (near) poly = poly.flatMap((p, k) => { const a = poly[(k + poly.length - 1) % poly.length], n = poly[(k + 1) % poly.length], t = 0.2 + 0.1 * r(); return [[p[0] + (a[0] - p[0]) * t, p[1] + (a[1] - p[1]) * t], [p[0] + (n[0] - p[0]) * t, p[1] + (n[1] - p[1]) * t]] as P2[]; });
        const b = batchAt(x, z), y = height(x, z) - BED, rise = o.rise * (0.72 + 0.45 * r()) * (0.45 + 0.55 * worn), tx = (r() - 0.5) * 0.09, tz = (r() - 0.5) * 0.09;
        const tone = 0.74 + 0.42 * r(), warm = (r() - 0.5) * 0.14, tint: [number, number, number] = [tone * (1 + warm), tone, tone * (1 - warm)], g = light(x, z), u0 = 2 + r() * 4, v0 = r() * 0.5, n = poly.length;
        const put = (p: P2, k: number, h: number, nx: number, ny: number, nz: number, shade: number) => b.v(x + p[0] * k, y + h + (p[0] * tx + p[1] * tz) * (h > 0 ? 1 : 0), z + p[1] * k, nx + tx * 4, ny, nz + tz * 4, u0 + p[0] * 0.55, v0 + 0.25 + p[1] * 0.3, SPRITE.stone, m, 0, tint, g * shade);
        const mid = put([0, 0], 0, rise * 1.06, 0, 1, 0, 1), ring = b.size;
        for (const p of poly) { const l = Math.hypot(...p); put(p, 0.84, rise, (p[0] / l) * 0.3, 1, (p[1] / l) * 0.3, 1.0); }
        for (let k = 0; k < n; k++) b.tri(mid, ring + ((k + 1) % n), ring + k);
        const low = b.size;
        for (const p of poly) { const l = Math.hypot(...p); put(p, 1, rise * 0.55, p[0] / l, 0.75, p[1] / l, 0.72); }
        for (let k = 0; k < n; k++) { const e = (k + 1) % n; b.quad(ring + k, ring + e, low + k, low + e); }
        if (!near) continue;
        const foot = b.size;
        for (const p of poly) { const l = Math.hypot(...p); put(p, 1.02, -0.03, p[0] / l, 0.15, p[1] / l, 0.3); }
        for (let k = 0; k < n; k++) { const e = (k + 1) % n; b.quad(low + k, low + e, foot + k, foot + e); }
      }
    }
  }
}
