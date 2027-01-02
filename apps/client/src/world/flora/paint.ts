import { mulberry, type GroundStruct } from "@twilka/shared";

/**
 * All ground structures and plant sprites are painted here at start-up: no image files, no downloads.
 * Ground: R = painted light, G = height (who covers whom on a border).
 * Plants: R = painted light, G = accent mask (snow, neon spots), A = cut-out.
 * Colour comes later from a palette, so one set of structures serves every biome.
 */
export const GROUND_SIZE = 256;
export const PLANT_SIZE = 256;
export const STRUCTS: GroundStruct[] = ["tall", "short", "clods", "pebbles", "snow", "rock", "litter", "slabs"];
export const SPRITE = { fir: 0, broad: 1, bark: 2, cap: 3, gills: 4, fringe: 5, tuft: 6, sprig: 7, stone: 8 } as const;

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

const P = 512; // strokes are painted at 512 and scaled down
/** repeat a drawing call around the borders: the tile has no seam */
function wrapped(s: number, x: number, y: number, m: number, f: (x: number, y: number) => void) {
  for (const ox of [0, x < m ? s : x > s - m ? -s : null])
    for (const oy of [0, y < m ? s : y > s - m ? -s : null]) if (ox !== null && oy !== null) f(x + ox, y + oy);
}
const wave = (x: number, y: number, s: number) => Math.sin((x / s) * TAU + 1.3 * Math.sin((y / s) * TAU)) * 0.5 + Math.sin((y / s) * TAU * 2 + Math.sin((x / s) * TAU)) * 0.5;

function strokes(r: () => number, n: number, o: { bg: number; a: number; flow: number; da: number; len: number; w: number; v0: number; v1: number; dv: number }) {
  const c = canvas(P);
  c.fillStyle = rg(o.bg, 0.04);
  c.fillRect(0, 0, P, P);
  for (let i = 0; i < n; i++) {
    const t = i / n, x = r() * P, y = r() * P, a = o.a + o.flow * wave(x, y, P) + (r() - 0.5) * o.da, l = o.len * (0.6 + 0.8 * r());
    const v = o.v0 + (o.v1 - o.v0) * t + (r() - 0.5) * o.dv, h = 0.15 + 0.8 * t, w = o.w * (0.7 + 0.6 * r()), b = (r() - 0.5) * l * 0.35;
    wrapped(P, x, y, o.len * 1.5, (X, Y) => blade(c, X, Y, a, l, w, b, [v * 0.35, h * 0.4], [v * 1.15, h]));
  }
  return c;
}

interface Cell { e: number; d: number; q: number[]; qx: number; qy: number; x: number; y: number; n: number }
/** tileable Worley cells; f gets distance to the border (e), to the centre (d), centre randoms (q) */
function cells(r: () => number, n: number, f: (o: Cell) => RG, squeeze = 1, jitter = 0.76) {
  const S = GROUND_SIZE, c = canvas(S), im = c.createImageData(S, S), s = S / n, pts: number[][] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push([(i + 0.5 + jitter * (r() - 0.5)) * s, (j + 0.5 + jitter * (r() - 0.5)) * s, r(), r() * TAU, r()]);
  const R = jitter > 0.5 && squeeze === 1 ? 1 : 2;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const ci = Math.floor(x / s), cj = Math.floor(y / s);
      let d1 = 1e9, d2 = 1e9, q = pts[0], qx = 0, qy = 0;
      for (let j = -R; j <= R; j++)
        for (let i = -R; i <= R; i++) {
          const p = pts[((cj + j + n) % n) * n + ((ci + i + n) % n)];
          const dx = p[0] + Math.floor((ci + i) / n) * S - x, dy = p[1] + Math.floor((cj + j) / n) * S - y, d = Math.hypot(dx * squeeze, dy);
          if (d < d1) { d2 = d1; d1 = d; q = p; qx = -dx; qy = -dy; } else if (d < d2) d2 = d;
        }
      const o = f({ e: (d2 - d1) / s, d: d1 / s, q, qx: qx / s, qy: qy / s, x, y, n: r() }), k = (y * S + x) * 4;
      im.data[k] = byte(o[0]); im.data[k + 1] = byte(o[1]); im.data[k + 3] = 255;
    }
  c.putImageData(im, 0, 0);
  return c;
}

export function paintGround(): Uint8Array {
  const r = mulberry(11), S = GROUND_SIZE;
  const layers: Record<GroundStruct, Ctx> = {
    // long strokes combed towards the viewer, black roots, bright tips
    tall: strokes(r, 2300, { bg: 0.03, a: 1.95, flow: 0.5, da: 0.55, len: 74, w: 4.1, v0: 0.18, v1: 0.78, dv: 0.4 }),
    // small quiet strokes: units must read on top of it
    short: strokes(r, 7000, { bg: 0.3, a: 1.75, flow: 0.5, da: 1.5, len: 19, w: 2.2, v0: 0.42, v1: 0.66, dv: 0.28 }),
    // trodden earth: soft worn patches, a few cracks that fade in and out, pebbles
    clods: earth(r),
    pebbles: cells(r, 12, (o) => {
      const R = 0.22 + 0.28 * o.q[2], p = step(R, R - 0.08, o.d), l = 0.5 - 0.7 * (o.qx * 0.6 + o.qy);
      return [p * (l * 0.5 + 0.28 + 0.3 * o.q[4]) + (1 - p) * (0.34 + 0.07 * wave(o.x, o.y, S) + (o.n - 0.5) * 0.08), 0.15 + p * 0.6];
    }),
    // soft drifts, a few sparks
    snow: cells(r, 4, (o) => {
      // wind ripples, bent and broken by noise
      const w = soft(o.x, o.y, 3, 3), v = 0.6 + 0.06 * w + 0.026 * Math.sin((o.y / S) * TAU * 4 + (o.x / S) * TAU * 2 + 7 * w) * step(-0.3, 0.6, soft(o.x, o.y, 4, 9)) + 0.06 * soft(o.x, o.y, 9, 4) + 0.03 * soft(o.x, o.y, 31, 6);
      return [v + (o.n > 0.9965 ? 0.3 : (o.n - 0.5) * 0.035), 0.5 + 0.2 * soft(o.x, o.y, 5, 9)];
    }),
    rock: cells(r, 6, (o) => {
      const f = 0.5 + 0.55 * (o.qx * Math.cos(o.q[3]) + o.qy * Math.sin(o.q[3]) * 0.5), cr = step(0, 0.09, o.e);
      return [(f * 0.6 + 0.32 * o.q[2] + 0.08 * Math.sin(o.y * 0.44 + o.q[3] * 4)) * (0.25 + 0.75 * cr) + (o.n - 0.5) * 0.08, 0.3 + 0.5 * o.q[2] * cr];
    }, 1.7),
    litter: litter(r),
    slabs: cells(r, 5, (o) => {
      const cr = step(0.02, 0.12, o.e), lit = 0.56 - 0.34 * (o.qx * 0.5 + o.qy);
      return [(lit * 0.7 + 0.3 * o.q[2]) * (0.22 + 0.78 * cr) + (o.n - 0.5) * 0.06, 0.15 + 0.6 * cr];
    }, 1, 0.5),
  };
  const out = new Uint8Array(S * S * 2 * STRUCTS.length);
  STRUCTS.forEach((id, l) => {
    let c = layers[id];
    if (c.canvas.width !== S) {
      const small = canvas(S);
      small.imageSmoothingQuality = "high";
      small.drawImage(c.canvas, 0, 0, S, S);
      c = small;
    }
    const d = c.getImageData(0, 0, S, S).data, hist = new Uint32Array(256);
    for (let i = 0; i < S * S; i++) hist[d[i * 4]]++;
    const q = (f: number) => { let s = 0, k = 0; while ((s += hist[k]) < f * S * S) k++; return k; };
    const lo = q(0.02), hi = Math.max(lo + 1, q(0.985));
    for (let i = 0, o = l * S * S * 2; i < S * S; i++) {
      out[o + i * 2] = Math.max(0, Math.min(255, ((d[i * 4] - lo) / (hi - lo)) * 255));
      out[o + i * 2 + 1] = d[i * 4 + 1];
    }
  });
  return out;
}

/** smooth tileable value noise, -1..1: `n` bumps per tile */
function soft(x: number, y: number, n: number, seed: number) {
  const S = GROUND_SIZE, u = (x / S) * n, v = (y / S) * n, i = Math.floor(u), j = Math.floor(v), f = step(0, 1, u - i), g = step(0, 1, v - j);
  const h = (a: number, b: number) => { const q = Math.sin((((a % n) + n) % n) * 127.1 + (((b % n) + n) % n) * 311.7 + seed * 74.7) * 43758.5453; return (q - Math.floor(q)) * 2 - 1; };
  return (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) + (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g;
}

function earth(r: () => number) {
  const S = GROUND_SIZE;
  const c = cells(r, 5, (o) => {
    const worn = soft(o.x, o.y, 3, 1) * 0.55 + soft(o.x, o.y, 7, 2) * 0.3 + soft(o.x, o.y, 17, 5) * 0.15, here = step(0.05, 0.5, soft(o.x, o.y, 4, 8));
    const crack = (1 - step(0.0, 0.055, o.e + 0.05 * soft(o.x, o.y, 23, 6))) * here, rim = step(0.0, 0.12, worn) * (1 - step(0.12, 0.3, worn));
    return [0.5 + 0.11 * worn - 0.05 * rim - 0.2 * crack + 0.08 * soft(o.x, o.y, 29, 12) + (o.n - 0.5) * 0.12, 0.34 + 0.22 * worn - 0.2 * crack];
  });
  for (let i = 0; i < 150; i++) {
    const x = r() * S, y = r() * S, s = 0.8 + 2.4 * r() * r(), v = 0.45 + 0.4 * r();
    wrapped(S, x, y, 5, (X, Y) => {
      c.fillStyle = "rgba(40,70,0,.7)"; c.beginPath(); c.ellipse(X + 0.6, Y + 1, s * 1.2, s, 0, 0, TAU); c.fill();
      c.fillStyle = rg(v, 0.6); c.beginPath(); c.ellipse(X, Y, s * 1.15, s * 0.85, 0, 0, TAU); c.fill();
    });
  }
  return c;
}

function litter(r: () => number) {
  const c = canvas(P), n = 2200;
  c.fillStyle = rg(0.16, 0.08);
  c.fillRect(0, 0, P, P);
  for (let i = 0; i < n; i++) {
    const x = r() * P, y = r() * P, a = r() * TAU, l = 12 + 11 * r(), v = 0.2 + (0.65 * i) / n + (r() - 0.5) * 0.35;
    wrapped(P, x, y, 28, (X, Y) => {
      c.save();
      c.translate(X, Y);
      c.rotate(a);
      c.fillStyle = "rgba(8,10,0,.55)";
      c.beginPath(); c.ellipse(2, 2.5, l * 0.62, l * 0.36, 0, 0, TAU); c.fill();
      c.fillStyle = rg(v, 0.2 + (0.6 * i) / n);
      c.beginPath(); c.moveTo(-l * 0.6, 0); c.quadraticCurveTo(0, -l * 0.55, l * 0.6, 0); c.quadraticCurveTo(0, l * 0.55, -l * 0.6, 0); c.fill();
      c.strokeStyle = rg(v * 0.55, 0.35);
      c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(-l * 0.6, 0); c.lineTo(l * 0.6, 0); c.stroke();
      c.restore();
    });
  }
  return c;
}

/** sprites of plants: 9 layers, RGBA */
export function paintPlants(): { data: Uint8Array; layers: number } {
  const r = mulberry(5), N = PLANT_SIZE;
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
  // hanging edge of a carpet: top = root on the carpet, bottom = tip on the lower ground
  const fringe = pair(0.3, 0);
  for (let i = 0; i < 420; i++) {
    const t = i / 420, x = r() * N, y0 = 4 + r() * 120 * (1 - t * 0.5), l = Math.min(252 - y0, 70 + 110 * r()), v = 0.3 + 0.42 * t + 0.4 * r(), a = Math.PI / 2 + 0.2 + (r() - 0.5) * 0.5, b = (r() - 0.5) * 26;
    around(x, 70, (X) => blade(fringe[0], X, y0, a, l, 4.6, b, [v * 0.42, 0], [v * 1.15, 0], fringe[1]));
  }
  const tuft = pair(0.12, 0);
  for (let i = 0; i < 34; i++) { const k = (r() - 0.5) * 2; blade(tuft[0], 128 + k * 34, 255, -Math.PI / 2 + k * 0.62 + (r() - 0.5) * 0.2, 120 + 125 * r() * (1 - 0.4 * Math.abs(k)), 6, k * 22, [0.06, 0], [0.45 + 0.6 * r(), 0], tuft[1]); }
  const sprig = pair(0.5, 0);
  blade(sprig[0], 128, 255, -Math.PI / 2, 225, 5, 14, [0.15, 0], [0.4, 0], sprig[1]);
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) blade(sprig[0], 128 + 4 * s, 212 - i * 26, -Math.PI / 2 + s * (1.05 - 0.05 * i), 84 - i * 6, 14, s * 9, [0.45, 1], [1, 1], sprig[1]);
  const stone = pair(0.5, N);
  stone[0].globalAlpha = 0.35;
  for (let i = 0; i < 900; i++) { stone[0].fillStyle = rg(0.25 + 0.6 * r(), 0); stone[0].beginPath(); stone[0].ellipse(r() * N, r() * N, 3 + 16 * r(), 2 + 6 * r(), r() * 3, 0, TAU); stone[0].fill(); }

  const all = [fir, broad, bark, cap, gills, fringe, tuft, sprig, stone]; // order = SPRITE
  const out = new Uint8Array(N * N * 4 * all.length);
  all.forEach(([c, m], l) => {
    const d = c.getImageData(0, 0, N, N).data, a = m.getImageData(0, 0, N, N).data;
    for (let i = 0, o = l * N * N * 4; i < N * N * 4; i += 4) { out[o + i] = d[i]; out[o + i + 1] = d[i + 1]; out[o + i + 3] = a[i]; }
  });
  return { data: out, layers: all.length };
}
