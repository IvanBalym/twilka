/**
 * Modular cliffs (cliff v2): wall modules along a plateau contour.
 * Port of `layout()` from twilka-assets/tools/blender/preview_cliffs.py; rules in twilka-assets/docs/CLIFFS.md.
 *
 * Module frame: pivot on the contour at the lower ground, contour along local +X, plateau on +Y (Blender),
 * face looks to −Y. In the game (x, z) the Blender plane is (x, −z), and rotation.y equals the Blender angle.
 * All maths below runs in the Blender plane: contour counter-clockwise, plateau on the left.
 */
import { strHash, type Vec } from "./geom";

export type EdgeKind = "wall" | "ramp_down" | "ramp_up" | "open";
export type CliffSize = "M" | "L";

export interface CliffPlacement { c: string; x: number; z: number; rot: number; sx: number }

const RAMP_L: Record<CliffSize, number> = { M: 7, L: 12 };
/** arm of a corner module along each edge, m */
export const ARM = 2;
/** core length of a straight module, m */
const CORE = 4;

type P = { x: number; y: number };
const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y });
const len = (a: P) => Math.hypot(a.x, a.y);
const norm = (a: P): P => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
const cross = (a: P, b: P) => a.x * b.y - a.y * b.x;
const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;

/** game (x, z) → Blender plane */
export const toBl = ([x, z]: Vec): P => ({ x, y: -z });
export const toGame = (p: P): Vec => [p.x, -p.y];

/** signed turn d0 → d1, degrees (left +) */
function turn(d0: P, d1: P) {
  return (Math.atan2(cross(d0, d1), dot(d0, d1)) * 180) / Math.PI;
}

const vhash = (p: P, salt: number) => strHash(`${Math.round(p.x * 10)}:${Math.round(p.y * 10)}:${salt}`);

/**
 * Modules along a closed contour (Blender plane, CCW, plateau on the left).
 * kinds[i] is the edge i → i+1. Returns game-space placements; `warn` gets stretch problems.
 */
export function layout(V: P[], kinds: EdgeKind[], size: CliffSize, seed: number, warn: (s: string) => void): CliffPlacement[] {
  const n = V.length;
  const at = (i: number) => (i + n) % n;
  const D = V.map((v, i) => norm(sub(V[at(i + 1)], v)));
  const L = V.map((v, i) => len(sub(V[at(i + 1)], v)));
  const out: CliffPlacement[] = [];
  const put = (c: string, p: P, a: number, sx = 1) => {
    const [x, z] = toGame(p);
    out.push({ c, x, z, rot: a, sx });
  };
  const arm = new Array<number>(n).fill(0);
  // 1) vertices: joints and corners
  for (let i = 0; i < n; i++) {
    if (kinds[at(i - 1)] === "open" || kinds[i] === "open") continue;
    const dIn = D[at(i - 1)], dOut = D[i];
    const th = turn(dIn, dOut);
    if (Math.abs(th) < 5) continue;
    if (Math.abs(th) <= 30) {
      const b = norm({ x: dIn.x + dOut.x, y: dIn.y + dOut.y });
      put(`cliff_joint_${size}_01`, V[i], Math.atan2(b.y, b.x));
      continue;
    }
    const kind = (Math.abs(th) <= 67.5 ? "corner45" : "corner") + (th > 0 ? "_out" : "_in");
    put(`cliff_${kind}_${size}_01`, V[i], Math.atan2(dIn.y, dIn.x));
    arm[i] = ARM;
  }
  // 2) edges: straight walls and ramp sides
  for (let i = 0; i < n; i++) {
    const k = kinds[i];
    if (k === "open") continue;
    const d = D[i], a = Math.atan2(d.y, d.x);
    const s0 = arm[i], s1 = L[i] - arm[at(i + 1)];
    const u = s1 - s0;
    if (u <= 0.5) continue;
    const pt = (s: number): P => ({ x: V[i].x + d.x * s, y: V[i].y + d.y * s });
    if (k === "wall") {
      const m = Math.max(1, Math.round(u / CORE));
      const sx = u / (CORE * m);
      if (sx < 0.75 || sx > 1.25) warn(`cliff: edge ${i} of ${u.toFixed(1)} m stretches walls ×${sx.toFixed(2)} (keep 0.75–1.25)`);
      for (let j = 0; j < m; j++) {
        const c = pt(s0 + CORE * sx * (j + 0.5));
        const h = vhash(c, seed);
        put(`cliff_wall_${size}_0${(h % 3) + 1}`, c, a, sx);
        // scree at the foot of about every third straight
        if ((h >>> 8) % 3 === 0) put(`cliff_scree_${size}_01`, c, a);
      }
    } else {
      const c = pt(s0 + u / 2);
      put(`cliff_ramp_side_${size}_${k === "ramp_down" ? "01" : "02"}`, c, a, u / RAMP_L[size]);
    }
  }
  return out;
}

export interface RampIn { a: Vec; b: Vec; half: number }
export interface RampTrim { index: number; a: Vec; b: Vec; inside: "a" | "b" }

export interface ContourResult {
  /** contour in game coordinates (polygon with ramp notches) — the cliff's shape */
  polygon: Vec[];
  kinds: EdgeKind[];
  /** Blender-plane contour, CCW */
  bl: P[];
  /** ramps cut by the contour: they now run from the contour (a) to their outer end (b) */
  ramps: RampTrim[];
}

/** segment–segment intersection: parameter t on p→p2, or null */
function segHit(p: P, p2: P, q: P, q2: P) {
  const r = sub(p2, p), s = sub(q2, q);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-9) return null;
  const qp = sub(q, p);
  const t = cross(qp, s) / den, u = cross(qp, r) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

/**
 * Contour of a modular cliff: the polygon (CCW, plateau left), ramp notches cut around ramps that cross an edge,
 * openings (cave/crypt entrances) and edges on the world bounds marked `open`.
 */
export function buildContour(
  poly: Vec[],
  ramps: RampIn[],
  openings: [number, number, number][],
  bounds: [number, number, number, number],
  warn: (s: string) => void,
): ContourResult {
  let V = poly.map(toBl);
  let area = 0;
  for (let i = 0; i < V.length; i++) area += cross(V[i], V[(i + 1) % V.length]);
  if (area < 0) V = V.reverse();
  type Node = { p: P; k: EdgeKind };
  let C: Node[] = V.map((p) => ({ p, k: "wall" as EdgeKind }));

  // edges on the world bounds: no wall
  const onBound = (p: P, q: P) => {
    const [a, b] = [toGame(p), toGame(q)];
    const near = (u: number, v: number) => Math.abs(u - v) < 0.5;
    return (near(a[0], bounds[0]) && near(b[0], bounds[0])) || (near(a[0], bounds[2]) && near(b[0], bounds[2])) ||
      (near(a[1], bounds[1]) && near(b[1], bounds[1])) || (near(a[1], bounds[3]) && near(b[1], bounds[3]));
  };
  C.forEach((nd, i) => { if (onBound(nd.p, C[(i + 1) % C.length].p)) nd.k = "open"; });

  // ramp notches
  const trims: RampTrim[] = [];
  ramps.forEach((r, ri) => {
    const A = toBl(r.a), B = toBl(r.b);
    for (let i = 0; i < C.length; i++) {
      const p = C[i].p, q = C[(i + 1) % C.length].p;
      if (C[i].k !== "wall") continue;
      const hit = segHit(A, B, p, q);
      if (!hit) continue;
      const d = norm(sub(q, p));
      // outer end: to the right of the edge
      const outB = cross(d, sub(B, p)) < 0;
      const Q = outB ? B : A;
      const X = { x: A.x + (B.x - A.x) * hit.t, y: A.y + (B.y - A.y) * hit.t };
      const o = norm(sub(Q, X)), nrm = { x: -o.y, y: o.x };
      const dxo = cross(d, o);
      if (Math.abs(dxo) < 0.3) {
        warn(`cliff: ramp ${ri} runs almost along the contour, no notch`);
        continue;
      }
      const side = (s: number) => {
        const k = (s * r.half * cross(nrm, o)) / dxo;
        return { k, E: { x: X.x + d.x * k, y: X.y + d.y * k }, F: { x: Q.x + nrm.x * s * r.half, y: Q.y + nrm.y * s * r.half } };
      };
      const [s1, s2] = [side(1), side(-1)].sort((u, v) => u.k - v.k);
      const L = len(sub(q, p));
      const k0 = dot(sub(X, p), d);
      if (k0 + s1.k < 0.5 || k0 + s2.k > L - 0.5) warn(`cliff: ramp ${ri} notch reaches a contour vertex`);
      C.splice(i + 1, 0, { p: s1.E, k: "ramp_down" }, { p: s1.F, k: "open" }, { p: s2.F, k: "ramp_up" }, { p: s2.E, k: "wall" });
      trims.push({ index: ri, a: toGame(X), b: toGame(Q), inside: outB ? "a" : "b" });
      break;
    }
  });

  // openings: an `open` stretch of the nearest wall edge
  for (const [ox, oz, w] of openings) {
    const O = toBl([ox, oz]);
    let best = -1, bestD = 3, bestK = 0;
    for (let i = 0; i < C.length; i++) {
      if (C[i].k !== "wall") continue;
      const p = C[i].p, q = C[(i + 1) % C.length].p;
      const d = norm(sub(q, p)), L = len(sub(q, p));
      const k = dot(sub(O, p), d);
      if (k < w / 2 || k > L - w / 2) continue;
      const dist = Math.abs(cross(d, sub(O, p)));
      if (dist < bestD) [best, bestD, bestK] = [i, dist, k];
    }
    if (best < 0) {
      warn(`cliff: opening at [${ox}, ${oz}] is not on a wall edge`);
      continue;
    }
    const p = C[best].p, q = C[(best + 1) % C.length].p, d = norm(sub(q, p));
    const pt = (k: number): P => ({ x: p.x + d.x * k, y: p.y + d.y * k });
    C.splice(best + 1, 0, { p: pt(bestK - w / 2), k: "open" }, { p: pt(bestK + w / 2), k: "wall" });
  }

  C = C.filter((nd, i) => len(sub(nd.p, C[(i + 1) % C.length].p)) > 1e-6);
  return { polygon: C.map((nd) => toGame(nd.p)), kinds: C.map((nd) => nd.k), bl: C.map((nd) => nd.p), ramps: trims };
}

/** wall segments (everything but `open`) in game coordinates — for nav blocking and keep-outs */
export function wallSegments(res: ContourResult): [Vec, Vec][] {
  const n = res.polygon.length;
  const out: [Vec, Vec][] = [];
  for (let i = 0; i < n; i++) if (res.kinds[i] !== "open") out.push([res.polygon[i], res.polygon[(i + 1) % n]]);
  return out;
}
