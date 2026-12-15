/**
 * Векторная геометрия мира: фигуры задаются в метрах и превращаются в SDF
 * (signed distance: < 0 внутри, > 0 снаружи). Никакой сетки — точность любая.
 */

export type Vec = [number, number];

export type Shape =
  | "all"
  | { all: true }
  | { circle: [number, number, number] }
  | { rect: [number, number, number, number] }
  | { polygon: Vec[] }
  | { spline: Vec[]; width: number }
  | { noise: { scale: number; threshold: number; seed?: number; within?: Shape } };

export interface CompiledShape {
  sdf(x: number, z: number): number;
  /** ограничивающий прямоугольник [minX, minZ, maxX, maxZ] (Infinity для all) */
  bbox: [number, number, number, number];
}

// ---------------- шум ----------------

function hash2(ix: number, iz: number, seed: number) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Value noise 0..1 со сглаживанием */
export function noise2(x: number, z: number, seed = 0) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Фрактальный шум 0..1 */
export function fbm(x: number, z: number, seed = 0, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * f, z * f, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** Детерминированный ГПСЧ из набора чисел */
export function rngFrom(...parts: number[]) {
  let s = 2166136261;
  for (const p of parts) s = Math.imul(s ^ (p | 0), 16777619) ^ Math.imul((p * 1000) | 0, 2246822519);
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function strHash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------------- утилиты ----------------

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Маска фигуры с мягким краем: 1 внутри, 0 снаружи, переход шириной edge по границе */
export function maskOf(sdf: number, edge: number) {
  if (edge <= 0) return sdf <= 0 ? 1 : 0;
  return smooth(clamp(0.5 - sdf / edge));
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-9;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Catmull-Rom → ломаная с шагом ~step метров */
export function sampleSpline(points: Vec[], step = 1): Vec[] {
  if (points.length < 3) return points.slice();
  const out: Vec[] = [];
  const P = [points[0], ...points, points[points.length - 1]];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export function polylineDist(pts: Vec[], x: number, z: number) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  return d;
}

function pointInPolygon(pts: Vec[], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function bboxOf(pts: Vec[], pad = 0): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, z] of pts) {
    a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z);
  }
  return [a - pad, b - pad, c + pad, d + pad];
}

const INF_BOX: [number, number, number, number] = [-Infinity, -Infinity, Infinity, Infinity];

export function compileShape(shape: Shape): CompiledShape {
  if (shape === "all" || (typeof shape === "object" && "all" in shape)) return { sdf: () => -1e6, bbox: INF_BOX };
  if ("circle" in shape) {
    const [cx, cz, r] = shape.circle;
    return { sdf: (x, z) => Math.hypot(x - cx, z - cz) - r, bbox: [cx - r, cz - r, cx + r, cz + r] };
  }
  if ("rect" in shape) {
    const [x1, z1, x2, z2] = shape.rect;
    const ax = Math.min(x1, x2), bx = Math.max(x1, x2), az = Math.min(z1, z2), bz = Math.max(z1, z2);
    const cx = (ax + bx) / 2, cz = (az + bz) / 2, hx = (bx - ax) / 2, hz = (bz - az) / 2;
    return {
      sdf: (x, z) => {
        const dx = Math.abs(x - cx) - hx;
        const dz = Math.abs(z - cz) - hz;
        return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
      },
      bbox: [ax, az, bx, bz],
    };
  }
  if ("polygon" in shape) {
    const pts = shape.polygon;
    const closed: Vec[] = [...pts, pts[0]];
    return {
      sdf: (x, z) => {
        const d = polylineDist(closed, x, z);
        return pointInPolygon(pts, x, z) ? -d : d;
      },
      bbox: bboxOf(pts),
    };
  }
  if ("spline" in shape) {
    const pts = sampleSpline(shape.spline);
    const half = shape.width / 2;
    return { sdf: (x, z) => polylineDist(pts, x, z) - half, bbox: bboxOf(pts, half) };
  }
  if ("noise" in shape) {
    const { scale, threshold, seed = 0, within } = shape.noise;
    const inner = within ? compileShape(within) : null;
    return {
      sdf: (x, z) => {
        const n = (threshold - fbm(x * scale, z * scale, seed)) / (scale * 2);
        return inner ? Math.max(n, inner.sdf(x, z)) : n;
      },
      bbox: inner ? inner.bbox : INF_BOX,
    };
  }
  throw new Error(`Неизвестная фигура: ${JSON.stringify(shape)}`);
}

export function inBox(b: [number, number, number, number], x: number, z: number, pad = 0) {
  return x >= b[0] - pad && x <= b[2] + pad && z >= b[1] - pad && z <= b[3] + pad;
}
