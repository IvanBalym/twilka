import { mulberry, type GroundStruct } from "@twilka/shared";

/**
 * All ground structures and plant sprites are painted here at start-up: no image files, no downloads.
 * Ground: R = painted light, G = height (who covers whom on a border).
 * Plants: R = painted light, G = accent mask (snow, neon spots), A = cut-out.
 * Colour comes later from a palette, so one set of structures serves every biome.
 */
export const GROUND_SIZE = 512; // 4 m of ground: 128 px per metre
export const PLANT_SIZE = 256;
export const STRUCTS: GroundStruct[] = ["tall", "short", "clods", "pebbles", "snow", "rock", "litter", "slabs"];
export const SPRITE = { fir: 0, broad: 1, bark: 2, cap: 3, gills: 4, fringe: 5, tuft: 6, sprig: 7, stone: 8, matted: 9, rosette: 10 } as const;

type Ctx = CanvasRenderingContext2D;
type RG = [number, number];
const TAU = Math.PI * 2;
const canvas = (s: number): Ctx => {
  const c = document.createElement("canvas");
  c.width = c.height = s;
  return c.getContext("2d", { willReadFrequently: true })!;
};
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
const step = (a: number, z: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (z - a)));
  return t * t * (3 - 2 * t);
};
const rg = (r: number, g: number) => `rgb(${byte(r)},${byte(g)},0)`;

/** one tapered blade from root to tip, drawn into the colour canvas and (white) into the mask */
function blade(c: Ctx, x: number, y: number, a: number, len: number, w: number, bend: number, root: RG, tip: RG, mask?: Ctx) {
  const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len, nx = -Math.sin(a), ny = Math.cos(a);
  const mx = (x + ex) / 2 + nx * bend, my = (y + ey) / 2 + ny * bend;
  const path = (k: Ctx) => {
    k.beginPath();
    k.moveTo(x - nx * w, y - ny * w);
    k.quadraticCurveTo(mx - nx * w, my - ny * w, ex, ey);
    k.quadraticCurveTo(mx + nx * w, my + ny * w, x + nx * w, y + ny * w);
    k.fill();
  };
  const g = c.createLinearGradient(x, y, ex, ey);
  g.addColorStop(0, rg(...root));
  g.addColorStop(1, rg(...tip));
  c.fillStyle = g;
  path(c);
  if (mask) path(mask);
}

const P = 1024; // strokes are painted twice as large and scaled down
/** repeat a drawing call around the borders: the tile has no seam */
function wrapped(s: number, x: number, y: number, m: number, f: (x: number, y: number) => void) {
  for (const ox of [0, x < m ? s : x > s - m ? -s : null])
    for (const oy of [0, y < m ? s : y > s - m ? -s : null]) if (ox !== null && oy !== null) f(x + ox, y + oy);
}
const wave = (x: number, y: number, s: number) => Math.sin((x / s) * TAU + 1.3 * Math.sin((y / s) * TAU)) * 0.5 + Math.sin((y / s) * TAU * 2 + Math.sin((x / s) * TAU)) * 0.5;

/** grass as tussocks: fans of blades from one root. Big readable shapes instead of thousands of single hairs */
function tussocks(r: () => number, n: number, o: { bg: number; a: number; fan: number; len: number; w: number; blades: number; v0: number; v1: number; spread: number }) {
  const c = canvas(P);
  c.fillStyle = rg(o.bg, 0.05);
  c.fillRect(0, 0, P, P);
  // soft large spots under the grass
  for (let i = 0; i < 90; i++) {
    const x = r() * P, y = r() * P, s = 50 + 110 * r(), v = o.bg + (r() - 0.5) * 0.24;
    wrapped(P, x, y, 170, (X, Y) => { const g = c.createRadialGradient(X, Y, 0, X, Y, s); g.addColorStop(0, `rgba(${byte(v)},20,0,.5)`); g.addColorStop(1, `rgba(${byte(v)},20,0,0)`); c.fillStyle = g; c.fillRect(X - s, Y - s, s * 2, s * 2); });
  }
  for (let i = 0; i < n; i++) {
    const t = i / n, x = r() * P, y = r() * P, a0 = o.a + 0.55 * wave(x, y, P) + (r() - 0.5) * 0.9, own = (r() - 0.5) * 0.2, L = o.len * (0.65 + 0.7 * r());
    const fan = Array.from({ length: o.blades }, () => [(r() - 0.5) * 2, r(), r(), r()]).sort((p, q) => Math.abs(q[0]) - Math.abs(p[0]));
    for (const [k, l0, v0, b0] of fan) {
      const l = L * (0.7 + 0.45 * l0) * (1 - 0.3 * Math.abs(k)), v = o.v0 + (o.v1 - o.v0) * (0.25 + 0.75 * t) + own + (v0 - 0.5) * 0.16, h = 0.12 + 0.75 * t;
      wrapped(P, x, y, o.len * 1.7, (X, Y) => blade(c, X + k * o.spread, Y + b0 * 5, a0 + k * o.fan, l, o.w, k * l * 0.2, [v * 0.42, h * 0.4], [v * 1.12, h]));
    }
  }
  return c;
}

/** light from a height field: sun from the upper right, dark hollows, bright upper edges */
function relief(f: (x: number, y: number) => [height: number, tone: number], bump: number, coarse = 1): Ctx {
  const S = GROUND_SIZE / coarse, c = canvas(S), im = c.createImageData(S, S), H = new Float32Array(S * S), V = new Float32Array(S * S), W = S - 1, far = 6 / coarse, k0 = bump / coarse;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const [h, v] = f(x * coarse, y * coarse); H[y * S + x] = h; V[y * S + x] = v; }
  const at = (x: number, y: number) => H[(y & W) * S + (x & W)];
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const h = at(x, y), sx = (at(x + 1, y) - at(x - 1, y)) * k0, sy = (at(x, y + 1) - at(x, y - 1)) * k0;
      const wide = (at(x + far, y) + at(x - far, y) + at(x, y + far) + at(x, y - far)) / 4, lit = (1 - sx * 0.62 + sy * 0.55) / Math.sqrt(1 + sx * sx + sy * sy);
      const k = (y * S + x) * 4;
      im.data[k] = byte(V[y * S + x] * (0.38 + 0.62 * lit) - Math.max(0, wide - h) * 0.9 + Math.max(0, h - wide) * 0.35);
      im.data[k + 1] = byte(h); im.data[k + 3] = 255;
    }
  c.putImageData(im, 0, 0);
  return c;
}

/** tileable Worley sampler: centre offset, distance to the border, randoms of the cell */
function worley(r: () => number, n: number, jitter: number, squeeze = 1) {
  const S = GROUND_SIZE, s = S / n, px = new Float32Array(n * n), py = new Float32Array(n * n), q = new Float32Array(n * n), a = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) { px[k] = ((k % n) + 0.5 + jitter * (r() - 0.5)) * s; py[k] = (((k / n) | 0) + 0.5 + jitter * (r() - 0.5)) * s; q[k] = r(); a[k] = r() * TAU; }
  const o = { d: 0, e: 0, q: 0, a: 0, x: 0, y: 0 };
  return (x: number, y: number) => {
    const ci = Math.floor(x / s), cj = Math.floor(y / s);
    let d1 = 1e9, d2 = 1e9;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const gi = ci + i, gj = cj + j, k = ((gj + n) % n) * n + ((gi + n) % n), dx = (x - px[k] - Math.floor(gi / n) * S) * squeeze, dy = y - py[k] - Math.floor(gj / n) * S, d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; o.q = q[k]; o.a = a[k]; o.x = dx / s; o.y = dy / s; } else if (d < d2) d2 = d;
      }
    o.d = d1 / s; o.e = (d2 - d1) / s;
    return o;
  };
}
/** tileable smooth noise from a table, -1..1 */
function bumps(r: () => number, n: number) {
  const g = Float32Array.from({ length: n * n }, () => r() * 2 - 1), k = n / GROUND_SIZE;
  return (x: number, y: number) => {
    const u = (((x * k) % n) + n) % n, v = (((y * k) % n) + n) % n, i = u | 0, j = v | 0, f = u - i, h = v - j, a = f * f * (3 - 2 * f), b = h * h * (3 - 2 * h), i1 = (i + 1) % n, j1 = (j + 1) % n;
    return (g[j * n + i] * (1 - a) + g[j * n + i1] * a) * (1 - b) + (g[j1 * n + i] * (1 - a) + g[j1 * n + i1] * a) * b;
  };
}

function* paintGround(): Generator<void, Uint8Array> {
  const r = mulberry(11), S = GROUND_SIZE;
  const n3 = bumps(r, 3), n6 = bumps(r, 6), n13 = bumps(r, 13), n29 = bumps(r, 29), n61 = bumps(r, 61), n120 = bumps(r, 128);
  const rough = (x: number, y: number) => n13(x, y) * 0.5 + n29(x, y) * 0.3 + n61(x, y) * 0.2;
  const crackCells = worley(r, 5, 0.9), grit = worley(r, 15, 0.8), fine = worley(r, 34, 0.8), plates = worley(r, 6, 0.8, 1.7), pebA = worley(r, 9, 0.8), pebB = worley(r, 22, 0.8);
  /** one rounded pebble per cell where the cell's random allows it */
  const lump = (o: { d: number; q: number; x: number; y: number; a: number }, keep: number, size: number) => {
    if (o.q > keep) return 0;
    const k = o.q / keep, R = size * (0.5 + 0.5 * k), u = o.x * Math.cos(o.a) + o.y * Math.sin(o.a), v = o.y * Math.cos(o.a) - o.x * Math.sin(o.a), d = Math.hypot(u, v * 1.35) / R;
    return d < 1 ? Math.sqrt(1 - d * d) * R : 0;
  };
  const layers: Record<GroundStruct, () => Ctx> = {
    tall: () => tussocks(r, 760, { bg: 0.12, a: 1.85, fan: 0.55, len: 165, w: 8.5, blades: 9, v0: 0.14, v1: 0.72, spread: 15 }),
    short: () => tussocks(r, 420, { bg: 0.46, a: 1.75, fan: 0.95, len: 62, w: 5.5, blades: 7, v0: 0.4, v1: 0.66, spread: 9 }),
    // trodden earth: clods, hollows, half-buried pebbles, a few dry cracks
    clods: () => relief((x, y) => {
      const big = n3(x, y) * 0.5 + n6(x, y) * 0.5, rg0 = rough(x, y), o = crackCells(x + 9 * n29(x, y), y + 9 * n29(y, x)), e = o.e, here = step(0.1, 0.5, n6(y, x));
      const crack = (1 - step(0.0, 0.05, e)) * here, a = lump(grit(x, y), 0.3, 0.42), b = lump(fine(x, y), 0.34, 0.45) * 0.45, peb = Math.max(a, b);
      return [0.42 + 0.13 * big + 0.13 * rg0 + 0.02 * n120(x, y) - 0.12 * crack + peb * 0.34, 0.5 + 0.12 * big + 0.08 * rg0 + (peb ? 0.14 + 0.1 * n61(x, y) : 0) - 0.2 * crack];
    }, 9),
    // shingle of three sizes
    pebbles: () => relief((x, y) => {
      const A = pebA(x, y), a = lump(A, 0.5, 0.52), qa = A.q, B = pebB(x, y), b = lump(B, 0.8, 0.52) * 0.45, qb = B.q, c = lump(fine(x, y), 1, 0.5) * 0.28, h = Math.max(a, b, c);
      return [0.25 + h * 0.75 + 0.05 * n13(x, y), 0.42 + (h === a && a ? 0.5 * qa : h === b ? 0.3 * qb : 0) + 0.06 * n61(x, y)];
    }, 7, 2),
    // wind-packed snow: soft drifts, broken crust, sparks
    snow: () => relief((x, y) => {
      const w = n3(x, y), h = 0.5 + 0.13 * w + 0.1 * n6(x, y) + 0.05 * n13(x + 20 * w, y * 1.7) + 0.02 * n29(x, y * 2), crust = step(0.35, 0.42, n6(y + 15 * n29(x, y), x)) * 0.03;
      return [h + crust, 0.72 + 0.06 * n61(x, y) + (r() > 0.9975 ? 0.3 : 0)];
    }, 9, 2),
    rock: () => relief((x, y) => {
      const o = plates(x + 7 * n29(x, y), y + 7 * n29(y, x)), cr = step(0, 0.08, o.e), tilt = o.x * Math.cos(o.a) * 0.35 + o.y * Math.sin(o.a) * 0.35;
      return [0.3 + cr * (0.25 + 0.2 * o.q + tilt) + 0.07 * rough(x, y) + 0.05 * Math.abs(n29(x * 0.5, y * 2)), 0.5 + 0.22 * (o.q - 0.5) + 0.08 * n61(x, y)];
    }, 8, 2),
    litter: () => litter(r),
    // bed of a pavement (the stones are real geometry) and the far level of detail
    slabs: () => relief((x, y) => {
      const a = lump(grit(x, y), 0.25, 0.4), b = lump(fine(x, y), 0.6, 0.48) * 0.45;
      return [0.35 + 0.12 * rough(x, y) + Math.max(a, b) * 0.4, 0.45 + 0.1 * n6(x, y) + (a || b ? 0.12 : 0)];
    }, 8, 2),
  };
  // range of the palette a structure may use: quiet ones must stay quiet
  const range: Partial<Record<GroundStruct, [number, number]>> = { short: [0.26, 0.8], clods: [0.12, 0.95], snow: [0.3, 1], tall: [0.02, 0.95], slabs: [0, 0.85] };
  const out = new Uint8Array(S * S * 2 * STRUCTS.length);
  // painted in the order of the list above: they share one random sequence
  const painted = {} as Record<GroundStruct, Ctx>;
  for (const id of Object.keys(layers) as GroundStruct[]) { painted[id] = layers[id](); yield; }
  STRUCTS.forEach((id, l) => {
    let c = painted[id];
    if (c.canvas.width !== S) {
      const small = canvas(S);
      small.imageSmoothingQuality = "high";
      small.drawImage(c.canvas, 0, 0, S, S);
      c = small;
    }
    const d = c.getImageData(0, 0, S, S).data, hist = new Uint32Array(256);
    for (let i = 0; i < S * S; i++) hist[d[i * 4]]++;
    const q = (f: number) => { let s = 0, k = 0; while ((s += hist[k]) < f * S * S) k++; return k; };
    const lo = q(0.02), hi = Math.max(lo + 1, q(0.985)), [z0, z1] = range[id] ?? [0, 1];
    for (let i = 0, o = l * S * S * 2; i < S * S; i++) {
      out[o + i * 2] = Math.max(0, Math.min(255, (z0 + ((d[i * 4] - lo) / (hi - lo)) * (z1 - z0)) * 255));
      out[o + i * 2 + 1] = d[i * 4 + 1];
    }
  });
  return out;
}

function litter(r: () => number) {
  const c = canvas(P), n = 2000;
  c.fillStyle = rg(0.16, 0.08);
  c.fillRect(0, 0, P, P);
  for (let i = 0; i < n; i++) {
    const x = r() * P, y = r() * P, a = r() * TAU, l = 24 + 24 * r(), v = 0.2 + (0.65 * i) / n + (r() - 0.5) * 0.35;
    wrapped(P, x, y, 56, (X, Y) => {
      c.save();
      c.translate(X, Y);
      c.rotate(a);
      c.fillStyle = "rgba(8,10,0,.55)";
      c.beginPath(); c.ellipse(4, 5, l * 0.62, l * 0.36, 0, 0, TAU); c.fill();
      c.fillStyle = rg(v, 0.2 + (0.6 * i) / n);
      c.beginPath(); c.moveTo(-l * 0.6, 0); c.quadraticCurveTo(0, -l * 0.55, l * 0.6, 0); c.quadraticCurveTo(0, l * 0.55, -l * 0.6, 0); c.fill();
      c.strokeStyle = rg(v * 0.55, 0.35);
      c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(-l * 0.6, 0); c.lineTo(l * 0.6, 0); c.stroke();
      c.restore();
    });
  }
  return c;
}

/** sprites of plants: 11 layers, RGBA */
function* paintPlants(): Generator<void, Uint8Array> {
  const r = mulberry(5), N = PLANT_SIZE, s13 = bumps(r, 13), s29 = bumps(r, 29), s61 = bumps(r, 61), plates = worley(r, 5, 0.9);
  const pair = (bg: number, solidTo: number): [Ctx, Ctx] => {
    const c = canvas(N), m = canvas(N);
    c.fillStyle = rg(bg, 0); c.fillRect(0, 0, N, N);
    m.fillStyle = "#000"; m.fillRect(0, 0, N, N);
    m.fillStyle = "#fff"; if (solidTo) m.fillRect(0, 0, N, solidTo);
    return [c, m];
  };
  const around = (x: number, m: number, f: (x: number) => void) => { f(x); if (x < m) f(x + N); if (x > N - m) f(x - N); };

  // fir tier: top = trunk, bottom = tips, five pointed boughs per tile
  const fir = pair(0.1, 96);
  for (let i = 0; i < 1500; i++) {
    const t = i / 1500, x = r() * N, u = ((x / N) * 5) % 1, p = Math.abs(u - 0.5) * 2, reach = 250 - 88 * p * p - 14 * r();
    const y0 = t < 0.62 ? t * 190 * r() + 8 : 60 + r() * 110, l = Math.min(reach - y0, 34 + 46 * r());
    if (l < 12) continue;
    const lit = Math.min(1, (y0 + l) / 245), v = 0.1 + 0.85 * lit * lit + (r() - 0.5) * 0.26, a = Math.PI / 2 - (u - 0.5) * 0.55 + (r() - 0.5) * 0.35, b = (r() - 0.5) * 8, g = 0.1 + 0.62 * (1 - p) * step(0.25, 0.8, lit) + 0.28 * r();
    around(x, 60, (X) => blade(fir[0], X, y0, a, l, 2.9, b, [v * 0.25, 0], [v * 1.12, g], fir[1]));
  }
  // leafy tier: overlapping leaves, scalloped edge
  const broad = pair(0.1, 110);
  for (let i = 0; i < 900; i++) {
    const t = i / 900, x = r() * N, p = Math.abs((((x / N) * 4) % 1) - 0.5) * 2, lim = 238 - 62 * p * p, y = t < 0.7 ? r() * lim * 0.8 : lim * (0.45 + 0.55 * r());
    const l = 11 + 9 * r(), v = 0.08 + 0.8 * (y / 238) ** 1.4 + (r() - 0.5) * 0.34, a = Math.PI / 2 + (r() - 0.5) * 1.8, g = r();
    around(x, 30, (X) => {
      const leaf = (k: Ctx, dx: number) => {
        k.save(); k.translate(X, y); k.rotate(a); k.translate(dx, 0);
        k.beginPath(); k.moveTo(-l * 0.6, 0); k.quadraticCurveTo(-l * 0.1, -l * 0.75, l * 0.8, 0); k.quadraticCurveTo(-l * 0.1, l * 0.75, -l * 0.6, 0); k.fill();
        k.restore();
      };
      broad[0].fillStyle = rg(v * 0.3, 0); leaf(broad[0], -2);
      broad[0].fillStyle = rg(v, g); leaf(broad[0], 0);
      leaf(broad[1], 0);
    });
  }
  const bark = pair(0.4, N);
  for (let i = 0; i < 420; i++) {
    const x = r() * N, y = r() * N * 1.1 - 20, v = 0.15 + 0.7 * r(), a = Math.PI / 2 + (r() - 0.5) * 0.25, l = 50 + 70 * r(), w = 2 + 3 * r(), b = (r() - 0.5) * 12;
    around(x, 20, (X) => blade(bark[0], X, y, a, l, w, b, [v, 0], [v * 0.7, 0]));
  }
  // mushroom cap: top = centre, bottom = rim
  const cap = pair(0.5, N);
  const g = cap[0].createLinearGradient(0, 0, 0, N);
  for (const [o, v] of [[0, 0.92], [0.55, 0.55], [0.9, 0.24], [1, 0.75]]) g.addColorStop(o, rg(v, 0));
  cap[0].fillStyle = g; cap[0].fillRect(0, 0, N, N);
  cap[0].globalAlpha = 0.22;
  for (let i = 0; i < 260; i++) { const x = r() * N, y = r() * 150, v = 0.15 + 0.7 * r(), l = 60 + 60 * r(); around(x, 10, (X) => blade(cap[0], X, y, Math.PI / 2, l, 2, 0, [v, 0], [v, 0])); }
  cap[0].globalAlpha = 1;
  for (let i = 0; i < 26; i++) {
    const x = r() * N, y = 40 + r() * 185, s = 5 + 11 * r() * r();
    around(x, 30, (X) => {
      cap[0].fillStyle = rg(0.16, 0); cap[0].beginPath(); cap[0].ellipse(X, y + 2, s * 1.15, s * 0.95, 0, 0, TAU); cap[0].fill();
      cap[0].fillStyle = rg(0.94, 1); cap[0].beginPath(); cap[0].ellipse(X, y, s, s * 0.8, 0, 0, TAU); cap[0].fill();
    });
  }
  const gills = pair(0.2, N);
  for (let i = 0; i < 32; i++) { gills[0].fillStyle = rg(0.6 + 0.3 * r(), 0.67 + 0.22 * r()); gills[0].fillRect(i * 8, 0, 4, N); }
  // tussock for the edges of a carpet: the same blades as the painted tall grass; top = roots, bottom = tips
  const fringe = pair(0.2, 0);
  for (let i = 0; i < 62; i++) {
    const t = i / 62, k = (r() - 0.5) * 2, x = 128 + k * 62, y0 = 6 + r() * 70 * (1 - t * 0.5), l = Math.min(246 - y0, (110 + 135 * r()) * (1 - 0.35 * Math.abs(k))), v = 0.22 + 0.34 * t + 0.34 * r();
    blade(fringe[0], x, y0, Math.PI / 2 - k * 0.42 + (r() - 0.5) * 0.35, l, 7, k * 16, [v * 0.42, 0], [v * 1.12, 0], fringe[1]);
  }
  const tuft = pair(0.12, 0);
  for (let i = 0; i < 34; i++) { const k = (r() - 0.5) * 2; blade(tuft[0], 128 + k * 34, 255, -Math.PI / 2 + k * 0.62 + (r() - 0.5) * 0.2, 120 + 125 * r() * (1 - 0.4 * Math.abs(k)), 6, k * 22, [0.06, 0], [0.45 + 0.6 * r(), 0], tuft[1]); }
  const sprig = pair(0.5, 0);
  blade(sprig[0], 128, 255, -Math.PI / 2, 225, 5, 14, [0.15, 0], [0.4, 0], sprig[1]);
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) blade(sprig[0], 128 + 4 * s, 212 - i * 26, -Math.PI / 2 + s * (1.05 - 0.05 * i), 84 - i * 6, 14, s * 9, [0.45, 1], [1, 1], sprig[1]);
  // stone skin: chips, pits and streaks with light from a height field
  yield;
  const stone = pair(0.5, N), big = relief((x, y) => { const g = plates(x + 12 * s29(x, y), y); return [0.5 + 0.1 * s13(x, y) + 0.08 * s29(x, y) + 0.05 * s61(x, y) - 0.05 * (1 - step(0, 0.05, g.e)) * step(0, 0.5, s13(y, x)), 0.55 + 0.14 * s13(y, x) + 0.1 * s61(y, x)]; }, 9, 2);
  stone[0].drawImage(big.canvas, 0, 0, N, N);
  // trampled grass: blades laid one way, thin towards the rim
  const matted = pair(0.3, 0);
  for (let i = 0; i < 520; i++) {
    const t = i / 520, q = Math.sqrt(r()) * 96, a = r() * TAU, x = 128 + Math.cos(a) * q * 1.05, y = 128 + Math.sin(a) * q * 0.9, v = 0.3 + 0.5 * r() + 0.2 * t;
    blade(matted[0], x, y, 0.35 + (y - 128) * 0.007 + (r() - 0.5) * 0.7, 34 + 34 * r(), 3.2, 9, [v * 0.45, 0.2], [v * 1.1, 0.6], matted[1]);
  }
  // low rosette of broad leaves seen from above
  const rosette = pair(0.15, 0);
  for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 9 - ring * 2; i++) {
    const a = (i / (9 - ring * 2)) * TAU + ring * 0.5 + (r() - 0.5) * 0.3, v = 0.38 + 0.2 * ring + 0.18 * r();
    blade(rosette[0], 128, 128, a, (118 - ring * 30) * (0.85 + 0.15 * r()), 17 - ring * 2, 9 * (r() - 0.5), [v * 0.35, 0], [v * 1.2, 0], rosette[1]);
  }

  const all = [fir, broad, bark, cap, gills, fringe, tuft, sprig, stone, matted, rosette]; // order = SPRITE
  const out = new Uint8Array(N * N * 4 * all.length);
  all.forEach(([c, m], l) => {
    const d = c.getImageData(0, 0, N, N).data, a = m.getImageData(0, 0, N, N).data;
    for (let i = 0, o = l * N * N * 4; i < N * N * 4; i += 4) { out[o + i] = d[i]; out[o + i + 1] = d[i + 1]; out[o + i + 3] = a[i]; }
  });
  return out;
}

// ---------------------------------------------------------------- once per device

export interface Painted { ground: Uint8Array; plants: Uint8Array }
let ready: Painted | null = null;
function* paintAll(): Generator<void, Painted> {
  const ground = yield* paintGround();
  return { ground, plants: yield* paintPlants() };
}
/** what was prepared by prepare(), or painted right now (about a second) */
export function painted(): Painted {
  if (ready) return ready;
  const job = paintAll();
  for (;;) { const s = job.next(); if (s.done) return (ready = s.value); }
}

/** the key changes with the code above: an edited brush never meets an old picture */
const version = () => {
  let h = 2166136261;
  for (const f of [paintGround, paintPlants, tussocks, relief, worley, bumps, litter, blade]) for (const c of String(f)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return `paint-${GROUND_SIZE}-${PLANT_SIZE}-${h >>> 0}`;
};
const store = () => new Promise<IDBDatabase>((ok, no) => {
  const q = indexedDB.open("blackwick-paint", 1);
  q.onupgradeneeded = () => q.result.createObjectStore("paint");
  q.onsuccess = () => ok(q.result);
  q.onerror = q.onblocked = () => no(q.error);
});
const done = <T,>(q: IDBRequest<T>) => new Promise<T>((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
let preparing: Promise<void> | null = null;
/** load the pictures painted on an earlier visit; the first time paint them layer by layer, letting the loading screen live */
export function prepare(): Promise<void> {
  return (preparing ??= (async () => {
    if (ready) return;
    const key = version();
    let db: IDBDatabase | null = null;
    try {
      db = await Promise.race([store(), new Promise<never>((_, no) => setTimeout(no, 1500))]);
      const hit = (await done(db.transaction("paint").objectStore("paint").get(key))) as Painted | undefined;
      if (hit?.ground?.length && hit.plants?.length) ready = hit;
    } catch { /* private mode or an old web view: paint again */ }
    if (ready) return;
    const job = paintAll();
    for (;;) { const s = job.next(); if (s.done) { ready = s.value; break; } await new Promise((r) => setTimeout(r)); }
    try {
      const os = db?.transaction("paint", "readwrite").objectStore("paint");
      os?.clear();
      os?.put(ready, key);
    } catch { /* no room: paint next time */ }
  })());
}
