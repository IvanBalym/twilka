import * as THREE from "three";
import { SPRITE } from "./paint";

/**
 * One grower for everything that stands: an axis with 2–3 kinks and ring-shaped sprites threaded on it.
 * A fir, a leafy tree and a mushroom differ only in the recipe. Every call gives a new plant; the result is written
 * straight into a shared Batch, so plants standing close to each other become one mesh and one draw call.
 */
type Rnd = () => number;
type V3 = [number, number, number];
const TAU = Math.PI * 2;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const WHITE: V3 = [1, 1, 1];

/** the camera never turns: how near a point is to it, up to a constant (pitch 56°) */
const NEAR_Y = 0.829, NEAR_Z = 0.559;

/** merged plants of one square: typed arrays that grow by doubling, no garbage per vertex */
export class Batch {
  private room = 1024;
  private count = 0;
  private p = new Float32Array(1024 * 3);
  private n = new Int8Array(1024 * 4);
  private m = new Uint8Array(1024 * 4);
  private c = new Uint8Array(1024 * 4);
  private k = new Uint8Array(1024 * 4);
  private u = new Uint16Array(1024 * 2);
  private b = new Int16Array(1024 * 2);
  private i = new Uint32Array(3072);
  private ic = 0;
  private foot = false;
  private fx = 0;
  private fz = 0;
  private kb = 0;
  private ks = 0;
  private kg = 0;
  /** foot of the plant being written: sight is sampled there, so a tree is never half in the dark */
  anchor(x?: number, z?: number) { this.foot = x !== undefined; this.fx = x ?? 0; this.fz = z ?? 0; }
  /** neighbouring biome: its index, share 0..1, its main ground material (palette row for grass) */
  blend(biome = 0, share = 0, ground = 0) { this.kb = biome; this.ks = share * 255; this.kg = ground; }
  get size() { return this.count; }
  get triangles() { return this.ic / 3; }
  /** row — palette row, wind — sway 0..1, shade — baked light, phase — random 0..1 per plant */
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, sprite: number, row: number, wind: number, tint: V3, shade = 1, phase = 0) {
    if (this.count === this.room) this.grow();
    const i = this.count++, l = 127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1), a = i * 3, b = i * 4, d = i * 2, { p, n, m, c, k } = this;
    p[a] = x; p[a + 1] = y; p[a + 2] = z;
    n[b] = nx * l; n[b + 1] = ny * l; n[b + 2] = nz * l;
    m[b] = sprite; m[b + 1] = row; m[b + 2] = wind * 255; m[b + 3] = phase * 255;
    c[b] = Math.min(255, tint[0] * 255 + 0.5); c[b + 1] = Math.min(255, tint[1] * 255 + 0.5); c[b + 2] = Math.min(255, tint[2] * 255 + 0.5); c[b + 3] = Math.min(255, shade * 255 + 0.5);
    k[b] = this.kb; k[b + 1] = this.ks; k[b + 2] = this.kg;
    this.u[d] = Math.max(0, Math.min(65535, (u / 8) * 65535)); this.u[d + 1] = Math.max(0, Math.min(65535, v * 65535));
    if (this.foot) { this.b[d] = (this.fx - x) * 1000; this.b[d + 1] = (this.fz - z) * 1000; }
    return i;
  }
  private grow() {
    this.room *= 2;
    const wider = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array | Int16Array>(a: T): T => { const b = new (a.constructor as new (n: number) => T)(a.length * 2); b.set(a); return b; };
    this.p = wider(this.p); this.n = wider(this.n); this.m = wider(this.m); this.c = wider(this.c); this.k = wider(this.k); this.u = wider(this.u); this.b = wider(this.b);
  }
  tri(a: number, b: number, c: number) {
    if (this.ic + 3 > this.i.length) { const i = new Uint32Array(this.i.length * 2); i.set(this.i); this.i = i; }
    this.i[this.ic++] = a; this.i[this.ic++] = b; this.i[this.ic++] = c;
  }
  quad(a: number, b: number, c: number, d: number) { this.tri(a, b, c); this.tri(b, d, c); }
  /**
   * Triangles go front to back (counting sort, steps of 0.4 m): leaves that are covered are rejected by depth before
   * shading. The picture is the same, a wood costs far fewer fragments.
   */
  private sorted() {
    const n = this.ic / 3, key = new Uint16Array(n), { p, i } = this, out = this.count > 65535 ? new Uint32Array(this.ic) : new Uint16Array(this.ic);
    let lo = Infinity, hi = -Infinity;
    const near = (t: number) => { const a = i[t * 3] * 3, b = i[t * 3 + 1] * 3, c = i[t * 3 + 2] * 3; return ((p[a + 1] + p[b + 1] + p[c + 1]) * NEAR_Y + (p[a + 2] + p[b + 2] + p[c + 2]) * NEAR_Z) / 3; };
    for (let t = 0; t < n; t++) { const d = near(t); if (d < lo) lo = d; if (d > hi) hi = d; }
    const bins = Math.min(4095, Math.ceil((hi - lo) / 0.4) + 1), at = new Uint32Array(bins + 1);
    for (let t = 0; t < n; t++) { const k = Math.min(bins - 1, ((hi - near(t)) / 0.4) | 0); key[t] = k; at[k + 1]++; }
    for (let k = 0; k < bins; k++) at[k + 1] += at[k];
    for (let t = 0; t < n; t++) { const o = at[key[t]]++ * 3; out[o] = i[t * 3]; out[o + 1] = i[t * 3 + 1]; out[o + 2] = i[t * 3 + 2]; }
    return out;
  }
  geometry() {
    const g = new THREE.BufferGeometry(), v = this.count;
    g.setAttribute("position", new THREE.BufferAttribute(this.p.slice(0, v * 3), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(this.n.slice(0, v * 4), 4, true));
    g.setAttribute("aU", new THREE.BufferAttribute(this.u.slice(0, v * 2), 2, true));
    g.setAttribute("aM", new THREE.BufferAttribute(this.m.slice(0, v * 4), 4, false));
    g.setAttribute("aC", new THREE.BufferAttribute(this.c.slice(0, v * 4), 4, true));
    g.setAttribute("aN", new THREE.BufferAttribute(this.k.slice(0, v * 4), 4, false));
    g.setAttribute("aB", new THREE.BufferAttribute(this.b.slice(0, v * 2), 2, false));
    g.setIndex(new THREE.BufferAttribute(this.sorted(), 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** a straight stick with a few kinks; each next kink leans the other way, so the plant stays upright */
function axis(r: Rnd, x: number, y: number, z: number, h: number, bend: number, kinks: number) {
  const P: V3[] = [[x, y - 0.15, z]];
  let a = r() * TAU;
  for (let i = 1; i <= kinks + 1; i++) {
    const t = Math.tan(bend * (0.45 + 0.55 * r())) * (i === 1 ? 0.6 : 1), s = h / (kinks + 1), q = P[i - 1];
    P.push([q[0] + Math.cos(a) * t * s, q[1] + s, q[2] + Math.sin(a) * t * s]);
    a += Math.PI + (r() - 0.5) * 1.9;
  }
  const at = (t: number): V3 => {
    const u = Math.min(0.9999, Math.max(0, t)) * (kinks + 1), i = Math.floor(u), f = u - i, A = P[i], B = P[i + 1];
    return [mix(A[0], B[0], f), mix(A[1], B[1], f), mix(A[2], B[2], f)];
  };
  return { P, at };
}
type Axis = ReturnType<typeof axis>;

/** round look from 5–6 sides: smooth normals do the rest. `flare` widens the roots */
function stem(b: Batch, ax: Axis, R: number, top: number, sides: number, row: number, flare: number, wind: number) {
  const n = ax.P.length - 1, rows: [number, number][] = [[0, flare], [0.07, 1.06]];
  for (let i = 1; i <= n; i++) rows.push([i / n, mix(1, top, i / n)]);
  let prev = -1;
  rows.forEach(([t, k], j) => {
    const c = ax.at(t), s = b.size;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * TAU, x = Math.cos(a), z = Math.sin(a), f = j === 0 ? 1 + 0.28 * Math.cos(a * 3 + R * 40) : 1;
      b.v(c[0] + x * R * k * f, c[1], c[2] + z * R * k * f, x, j === 0 ? 0.5 : 0.1, z, (i / sides) * 2, Math.min(0.99, t), SPRITE.bark, row, wind * t * t, WHITE, mix(0.62, 1, Math.min(1, t * 4)));
    }
    if (prev >= 0) for (let i = 0; i < sides; i++) b.quad(s + i, s + i + 1, prev + i, prev + i + 1);
    prev = s;
  });
}

/** one tier: a ring sprite folded into a skirt, `ang` below the horizon */
function skirt(b: Batch, r: Rnd, c: V3, R: number, ang: number, seg: number, rep: number, sprite: number, row: number, tint: V3, shade: number, wind: number, top = false) {
  const s = b.size, off = r() * TAU, uo = Math.floor(r() * 5) / 5, sn = Math.sin(ang), cs = Math.cos(ang), w = top ? 0 : 0.1, v0 = top ? 0.5 : 0.01; // the top tier is closed and lit
  let j0 = 0, j1 = 0;
  for (let i = 0; i <= seg; i++) {
    const a = off + (i / seg) * TAU, x = Math.cos(a), z = Math.sin(a), u = uo + (i / seg) * rep;
    let k = 1 + (r() - 0.5) * 0.2, d = (r() - 0.5) * 0.16 * R;
    if (i === 0) { j0 = k; j1 = d; }
    if (i === seg) { k = j0; d = j1; }
    b.v(c[0] + x * R * w, c[1], c[2] + z * R * w, x * sn * 0.6, cs + 0.2, z * sn * 0.6, u, v0, sprite, row, wind * 0.7, tint, top ? shade : shade * 0.8);
    b.v(c[0] + x * R * k, c[1] - R * (1 - w) * Math.tan(ang) * 0.92 + d, c[2] + z * R * k, x * sn, cs, z * sn, u, 0.985, sprite, row, wind, tint, shade);
  }
  for (let i = 0; i < seg; i++) b.quad(s + i * 2, s + i * 2 + 2, s + i * 2 + 1, s + i * 2 + 3);
}

const DEG = Math.PI / 180;
export interface TreeRecipe {
  kind: "fir" | "broad";
  h: number;
  /** tiers of foliage; 0 draws none */
  tiers: number;
  seg: number;
  sides: number;
  row: number;
  bark: number;
  tint: V3;
}
export function tree(b: Batch, r: Rnd, x: number, y: number, z: number, o: TreeRecipe) {
  const fir = o.kind === "fir", h = o.h, ax = axis(r, x, y, z, h, (5 + 5 * r()) * DEG, r() < 0.5 ? 2 : 3);
  const R = h * (0.021 + 0.012 * r()), crown = h * (fir ? 0.15 + 0.04 * r() : 0.2 + 0.045 * r());
  stem(b, ax, R, 0.08, o.sides, o.bark, 1.75, 0.25);
  // fir: wide below, steep above; leafy crown: hanging below, flat on top — a dome
  const lo = fir ? 0.27 : 0.42, wide = (36 + 8 * r()) * DEG, steep = 66 * DEG;
  for (let i = 0; i < o.tiers; i++) {
    const u = i / (o.tiers - 1), c = ax.at(mix(lo, 1, u)), g = mix(0.66, 1.05, u), k = h / 14;
    const Rt = fir ? crown * (1 - u) ** 0.85 * (0.94 + 0.12 * r()) + (0.72 + 0.45 * u * u) * k : crown * Math.sin(Math.PI * (0.2 + 0.7 * u)) ** 0.8;
    skirt(b, r, [c[0], c[1] + (fir ? 0.3 : 0.55) * k, c[2]], Rt, fir ? mix(wide, steep, u) : mix(62 * DEG, 20 * DEG, u), Math.max(6, Math.round(o.seg * (1 - 0.3 * u))), Rt > 1.2 ? 3 : Rt > 0.6 ? 2 : 1,
      fir ? SPRITE.fir : SPRITE.broad, o.row, [o.tint[0] * g, o.tint[1] * g, o.tint[2] * g], mix(0.74, 1, u), 0.3 + 0.7 * u, i === o.tiers - 1);
  }
}

/** a bush is a tree without a trunk */
export function bush(b: Batch, r: Rnd, x: number, y: number, z: number, h: number, seg: number, row: number, tint: V3) {
  for (let i = 0; i < 3; i++) skirt(b, r, [x + (r() - 0.5) * 0.2, y + h * (0.55 + 0.3 * i), z + (r() - 0.5) * 0.2], h * (0.95 - 0.27 * i), (34 + 10 * i) * DEG, seg, 2, SPRITE.broad, row, tint, 0.78 + 0.11 * i, 0.4, i === 2);
}

/** dead tree: the same kinked axis with bare boughs */
export function snag(b: Batch, r: Rnd, x: number, y: number, z: number, h: number, sides: number, bark: number, boughs: number) {
  const ax = axis(r, x, y, z, h, 10 * DEG, 3), R = h * 0.045;
  stem(b, ax, R, 0.12, sides, bark, 1.9, 0.08);
  for (let i = 0; i < boughs; i++) {
    const t = 0.35 + (0.55 * i) / boughs, c = ax.at(t), a = i * 2.4 + r(), l = h * (0.34 - 0.2 * t) * (0.8 + 0.5 * r()), up = 0.35 + 0.5 * r(), s = b.size, w = R * (1 - t) * 0.9;
    const dx = Math.cos(a), dz = Math.sin(a), m: V3 = [c[0] + dx * l * 0.55, c[1] + l * 0.18, c[2] + dz * l * 0.55], e: V3 = [c[0] + dx * l + dz * l * 0.15, c[1] + l * up, c[2] + dz * l - dx * l * 0.15];
    for (const [q, k] of [[c, 1], [m, 0.6]] as [V3, number][]) for (let j = 0; j < 3; j++) { const g = (j / 3) * TAU; b.v(q[0] - dz * Math.cos(g) * w * k, q[1] + Math.sin(g) * w * k, q[2] + dx * Math.cos(g) * w * k, -dz * Math.cos(g), Math.sin(g) + 0.2, dx * Math.cos(g), j / 3, k, SPRITE.bark, bark, 0.1, WHITE); }
    const tip = b.v(e[0], e[1], e[2], dx, 1, dz, 0.5, 0.1, SPRITE.bark, bark, 0.15, WHITE);
    for (let j = 0; j < 3; j++) { const q = (j + 1) % 3; b.quad(s + j, s + q, s + 3 + j, s + 3 + q); b.quad(s + q, s + j, s + 3 + q, s + 3 + j); b.tri(s + 3 + j, s + 3 + q, tip); b.tri(s + 3 + q, s + 3 + j, tip); }
  }
}

/** the same axis with one domed disc */
export function mushroom(b: Batch, r: Rnd, x: number, y: number, z: number, o: { h: number; seg: number; rows: number; sides: number; row: number; bark: number; tint: V3 }) {
  const { h, seg, rows } = o, ax = axis(r, x, y, z, h, (9 + 8 * r()) * DEG, h > 1.5 ? 2 : 1), R = h * (0.2 + 0.11 * r()), stalk = h * (0.032 + 0.018 * r()), ph = r();
  stem(b, ax, stalk, 0.62, o.sides, o.bark, 1.5, 0.12);
  const c = ax.at(1), dome = R * (0.45 + 0.35 * r()), s = b.size, tx = (r() - 0.5) * 0.25, tz = (r() - 0.5) * 0.25, rep = R > 0.8 ? 3 : 2;
  for (let j = 0; j <= rows; j++) {
    const f = (j / rows) * 1.62, q = Math.sin(f) * R, Y = Math.cos(f) * dome;
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * TAU, X = Math.cos(a), Z = Math.sin(a); b.v(c[0] + X * q, c[1] + Y + (X * tx + Z * tz) * q, c[2] + Z * q, X * Math.sin(f), Math.cos(f) + 0.15, Z * Math.sin(f), (i / seg) * rep, j / rows, SPRITE.cap, o.row, 0.12, o.tint, 1, ph); }
  }
  const w = seg + 1;
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) b.quad(s + j * w + i, s + j * w + i + 1, s + (j + 1) * w + i, s + (j + 1) * w + i + 1);
}

const X = 0.525731, Z = 0.850651;
const ICO_V: V3[] = [[-X, 0, Z], [X, 0, Z], [-X, 0, -Z], [X, 0, -Z], [0, Z, X], [0, Z, -X], [0, -Z, X], [0, -Z, -X], [Z, X, 0], [-Z, X, 0], [Z, -X, 0], [-Z, -X, 0]];
const ICO_F = [[0, 1, 4], [0, 4, 9], [9, 4, 5], [4, 8, 5], [4, 1, 8], [8, 1, 10], [8, 10, 3], [5, 8, 3], [5, 3, 2], [2, 3, 7], [7, 3, 10], [7, 10, 6], [7, 6, 11], [11, 6, 0], [0, 6, 1], [6, 10, 1], [9, 11, 0], [9, 2, 11], [9, 5, 2], [7, 11, 2]];
/** a dented lump; snow (or moss) lies on the faces that look up */
export function stone(b: Batch, r: Rnd, x: number, y: number, z: number, s: number, fine: boolean, row: number, capped: boolean) {
  const k: V3 = [1 + 0.6 * r(), 0.6 + 0.35 * r(), 0.8 + 0.4 * r()], q = r() * TAU, a = r() * 9;
  const warp = (p: V3): V3 => {
    const l = Math.hypot(...p), f = (s * (0.86 + 0.2 * Math.sin((p[0] / l) * 3 + a) * Math.cos((p[2] / l) * 4 + a) + 0.12 * Math.sin((p[1] / l) * 7 + a))) / l;
    const u = p[0] * f * k[0], v = Math.max(-0.25 * s, p[1] * f * k[1]), t = p[2] * f * k[2];
    return [u * Math.cos(q) - t * Math.sin(q), v, u * Math.sin(q) + t * Math.cos(q)];
  };
  const mid = (A: V3, B: V3): V3 => { const m: V3 = [A[0] + B[0], A[1] + B[1], A[2] + B[2]], l = Math.hypot(...m); return [m[0] / l, m[1] / l, m[2] / l]; };
  let T = ICO_F.map((f) => f.map((i) => ICO_V[i]));
  if (fine) T = T.flatMap(([A, B, C]) => { const d = mid(A, B), e = mid(B, C), f = mid(C, A); return [[A, d, f], [B, e, d], [C, f, e], [d, e, f]]; });
  for (const t of T) {
    const [A, B, C] = t.map(warp), U = B.map((e, i) => e - A[i]), V = C.map((e, i) => e - A[i]);
    const n: V3 = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]], l = Math.hypot(...n) || 1, ny = n[1] / l;
    if (ny < -0.5) continue;
    const g = 0.6 + 0.45 * Math.max(0, ny), up = capped && ny > 0.5;
    const I = [A, B, C].map((p) => b.v(x + p[0], y + p[1], z + p[2], n[0] / l + (p[0] / s) * 0.3, ny, n[2] / l + (p[2] / s) * 0.3, ((p[0] + p[1] + 3) * 0.8) % 7, Math.abs(p[2] + p[1] * 0.6) % 1, SPRITE.stone, row, 0, up ? WHITE : [g, g, g], 0.6 + 0.4 * Math.min(1, (p[1] / s + 0.3) * 1.6), up ? 1 : 0));
    b.tri(I[0], I[1], I[2]);
  }
}

/** flat sprite lying on the ground and following it: laid grass, rosettes */
export function patch(b: Batch, r: Rnd, x: number, z: number, w: number, sprite: number, row: number, tint: V3, shade: number, height: (x: number, z: number) => number, lift = 0.03) {
  const a = r() * TAU, c = Math.cos(a) * w * 0.5, s = Math.sin(a) * w * 0.5, k = b.size, n = w > 1 ? 3 : 1;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1, X = x + u * c - v * s, Z = z + u * s + v * c;
    b.v(X, height(X, Z) + lift, Z, 0, 1, 0, 0.01 + (0.98 * i) / n, 0.01 + (0.98 * j) / n, sprite, row, 0, tint, shade);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = k + j * (n + 1) + i; b.quad(q + 1, q, q + n + 2, q + n + 1); }
}

/** upright sprite leaning away from the camera (the camera never turns): grass tuft, flower, glowing sprig */
export function card(b: Batch, r: Rnd, x: number, y: number, z: number, w: number, h: number, sprite: number, row: number, tint: V3, shade: number) {
  const a = (r() - 0.5) * 1.3, c = (Math.cos(a) * w) / 2, s = (Math.sin(a) * w) / 2, lz = -h * 0.28, ph = r();
  const q = (X_: number, Y: number, Z_: number, u: number, v: number, wind: number, k: number) => b.v(x + X_, y + Y, z + Z_, 0, 0.9, 0.35, u, v, sprite, row, wind, tint, shade * k, ph);
  const A = q(-c, -0.03, -s, 0, 0.99, 0, 0.75), B = q(c, -0.03, s, 1, 0.99, 0, 0.75), C = q(-c, h, -s + lz, 0, 0.01, 0.8, 1), D = q(c, h, s + lz, 1, 0.01, 0.8, 1);
  b.quad(C, A, D, B);
}
