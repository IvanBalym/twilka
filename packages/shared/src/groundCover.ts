/**
 * Ground cover maths shared by the world builder, the client CPU code and (as the same formula) the ground shader.
 * Every grid node holds ONE material; the painted border between two materials is the 0.5 line of a bilinear
 * coverage, bent by a small tileable noise. Builder (carpet height), client (fringe geometry) and GPU must agree,
 * so the noise table lives here.
 */
export const GROUND_NOISE_SIZE = 128;
/** noise tiles per metre */
export const GROUND_NOISE_FREQ = 0.11;
/** border distortion, in grid nodes (peak to peak) */
export const GROUND_WARP = 2.4;
/** extra nodes stored around a chunk so that the distorted border never reads outside it */
export const GROUND_GUTTER = 3;

const smooth = (t: number) => t * t * (3 - 2 * t);
export const smoothstep = (a: number, b: number, x: number) => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let table: Uint8Array | null = null;
/** RGBA8, tileable; R and G bend the borders, B is spare detail noise */
export function groundNoise(): Uint8Array {
  if (table) return table;
  const N = GROUND_NOISE_SIZE;
  const r = mulberry(3);
  const lattice = (n: number) => {
    const g = Array.from({ length: n * n }, () => r());
    return (x: number, y: number) => {
      const u = (x / N) * n, v = (y / N) * n, i = Math.floor(u), j = Math.floor(v), f = smooth(u - i), h = smooth(v - j);
      const q = (a: number, b: number) => g[((b + n) % n) * n + ((a + n) % n)];
      return (q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - h) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * h;
    };
  };
  const ch = [0, 1, 2].map(() => [lattice(12), lattice(25), lattice(50)]);
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = (y * N + x) * 4;
      ch.forEach((c, i) => (d[k + i] = Math.round(255 * Math.min(1, Math.max(0, (c[0](x, y) * 0.55 + c[1](x, y) * 0.3 + c[2](x, y) * 0.15 - 0.5) * 1.5 + 0.5)))));
      d[k + 3] = 255;
    }
  return (table = d);
}

/** same as a repeating, linearly filtered texture() lookup */
function noiseAt(x: number, z: number, c: number) {
  const d = groundNoise(), N = GROUND_NOISE_SIZE, w = (a: number) => ((a % N) + N) % N;
  const u = x * GROUND_NOISE_FREQ * N - 0.5, v = z * GROUND_NOISE_FREQ * N - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, h = v - j;
  const q = (a: number, b: number) => d[(w(b) * N + w(a)) * 4 + c];
  return ((q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - h) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * h) / 255;
}

/** share (0..1) of nodes accepted by `test` around a world point; the visible border is at 0.5 */
export function groundCoverage(x: number, z: number, ox: number, oz: number, res: number, test: (i: number, j: number) => boolean) {
  const gx = (x - ox) / res + (noiseAt(x, z, 0) - 0.5) * GROUND_WARP, gz = (z - oz) / res + (noiseAt(x, z, 1) - 0.5) * GROUND_WARP;
  const i = Math.floor(gx), j = Math.floor(gz), f = gx - i, h = gz - j, a = (p: number, q: number) => (test(p, q) ? 1 : 0);
  return (a(i, j) * (1 - f) + a(i + 1, j) * f) * (1 - h) + (a(i, j + 1) * (1 - f) + a(i + 1, j + 1) * f) * h;
}
