import { GROUND_GUTTER, groundCoverage, smoothstep } from "@twilka/shared";
import type { Baked } from "./bake";

/**
 * Last pass of the bake: what the ground looks like.
 *  - one material per node (the strongest one), stray nodes removed, no carpet under buildings and on paths;
 *  - carpets (tall grass, deep snow) lift the ground, objects standing on them are lifted too;
 *  - light per node: painted shadows of plants, buildings and the carpet edge, glow of luminous plants.
 */
export interface Dressing {
  /** material ids sorted by priority, `ground` stores indexes into it */
  order: string[];
  ground: Uint8Array;
  light: Uint8Array;
  glow: Uint8Array;
}

/** same direction as the client key light (WorldScene Atmosphere) */
const SUN = { x: 20 / 40, z: 12 / 40 };

export function dress(b: Omit<Baked, "dressing">): Dressing {
  const { model, nx, nz, res, ox, oz } = b;
  const { lib } = model;
  const nm = model.materialIds.length, N = nx * nz;
  const order = [...model.materialIds].sort((p, q) => lib.materials[p].priority - lib.materials[q].priority);
  const rank = model.materialIds.map((id) => order.indexOf(id));
  const lift = order.map((id) => lib.materials[id].carpet ?? 0);
  const under = order.map((id) => (lib.materials[id].under ? order.indexOf(lib.materials[id].under!) : -1));

  const ground = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    let best = 0, w = -1;
    for (let m = 0; m < nm; m++) if (b.material[k * nm + m] > w) { w = b.material[k * nm + m]; best = m; }
    ground[k] = rank[best];
  }
  // stray nodes: fewer than 3 of 8 neighbours agree → take the left neighbour's material
  const src = ground.slice();
  for (let j = 1; j < nz - 1; j++)
    for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      let same = 0;
      for (const d of [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1]) if (src[k + d] === src[k]) same++;
      if (same < 3) ground[k] = src[k - 1];
    }
  const trim = (k: number) => { if (lift[ground[k]] > 0 && under[ground[k]] >= 0) ground[k] = under[ground[k]]; };
  for (let k = 0; k < N; k++) if (b.roadDist[k] < 0.7 || b.water[k] > 0.02 || b.slope[k] > 40) trim(k);
  const disc = (x: number, z: number, r: number, f: (k: number, d: number) => void) => {
    const i0 = Math.max(0, Math.floor((x - r - ox) / res)), i1 = Math.min(nx - 1, Math.ceil((x + r - ox) / res));
    const j0 = Math.max(0, Math.floor((z - r - oz) / res)), j1 = Math.min(nz - 1, Math.ceil((z + r - oz) / res));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(ox + i * res - x, oz + j * res - z); if (d <= r) f(j * nx + i, d); }
  };
  for (const o of b.objects.buildings) disc(o.x, o.z, Math.max(o.w, o.d) * 0.7 + 1, trim);
  for (const o of b.objects.interactables) disc(o.x, o.z, 2.2, trim);
  for (const d of b.doodads) if (d.solid && !/^(veg|rock|cliff|gen)_/.test(d.c)) disc(d.x, d.z, d.r + 0.9, trim);

  // carpets
  const at = (i: number, j: number) => ground[Math.max(0, Math.min(nz - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))];
  const raise = new Float32Array(N);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      let top = 0;
      for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) top = Math.max(top, lift[at(i + p, j + q)]);
      if (top) raise[j * nx + i] = top * smoothstep(0.2, 0.8, groundCoverage(ox + i * res, oz + j * res, ox, oz, res, (p, q) => lift[at(p, q)] > 0));
    }
  // roads are trodden into the ground: a negative carpet (no fringe, soft banks)
  if (lift.some((v) => v < 0)) for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      let sum = 0, w = 0;
      for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) { const g = 1 / (1 + p * p + q * q); sum += g * Math.min(0, lift[at(i + p, j + q)]); w += g; }
      raise[j * nx + i] += b.water[j * nx + i] > 0.02 ? 0 : sum / w;
    }
  for (let k = 0; k < N; k++) b.height[k] += raise[k];
  const node = (x: number, z: number) => Math.max(0, Math.min(nz - 1, Math.round((z - oz) / res))) * nx + Math.max(0, Math.min(nx - 1, Math.round((x - ox) / res)));
  for (const d of b.doodads) if (!d.c.startsWith("cliff_")) d.y += raise[node(d.x, d.z)];

  // light
  const shadow = new Float32Array(N), glow = new Float32Array(N);
  const blob = (x: number, z: number, r: number, a: number) => disc(x, z, r, (k, d) => { const v = a * (1 - smoothstep(0.35, 1, d / r)); shadow[k] = 1 - (1 - shadow[k]) * (1 - v); });
  for (const d of b.doodads) {
    const c = lib.catalog[d.c], h = (c.height ?? 1) * d.s;
    if (c.glow) disc(d.x, d.z, c.glow * d.s, (k, q) => (glow[k] = Math.min(1, glow[k] + 0.75 * (1 - q / (c.glow! * d.s)) ** 2)));
    if (d.c.startsWith("cliff_") || h < 0.5) continue;
    const tree = c.tags?.includes("tree") && !/dead/.test(d.c);
    const r = tree ? h * 0.26 : d.r + 0.25;
    blob(d.x, d.z, r * 1.2, tree ? 0.42 : 0.4);
    const len = tree ? Math.min(h * 1.7, 13) * 0.62 : Math.min(h, 9) * 0.5; // trees are grown twice as tall as their catalog height
    for (let q = 1; q <= 3; q++) blob(d.x - SUN.x * len * (q / 3), d.z - SUN.z * len * (q / 3), r * (1.15 - 0.24 * q), 0.3);
  }
  for (const o of b.objects.buildings) blob(o.x - 1, o.z - 0.6, Math.max(o.w, o.d) * 0.8, 0.5);
  const light = new Uint8Array(N), glowOut = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    // hollows are darker than bumps
    const i = k % nx, j = (k / nx) | 0, R = 4, hh = (p: number, q: number) => b.height[Math.max(0, Math.min(nz - 1, q)) * nx + Math.max(0, Math.min(nx - 1, p))];
    const around = (hh(i - R, j) + hh(i + R, j) + hh(i, j - R) + hh(i, j + R)) / 4 - b.height[k];
    light[k] = Math.round(255 * Math.max(0.12, (1 - shadow[k]) * (1 - Math.min(0.35, Math.max(0, around) * 0.3))));
    glowOut[k] = Math.round(255 * glow[k]);
  }
  return { order, ground, light, glow: glowOut };
}

/** chunk slices: material nodes with a gutter, interleaved light and glow */
export function sliceDressing(b: Baked, i0: number, j0: number, n: number) {
  const { ground, light, glow } = b.dressing, G = GROUND_GUTTER, gn = n + 2 * G;
  const g = new Uint8Array(gn * gn), s = new Uint8Array(n * n * 2);
  for (let j = 0; j < gn; j++)
    for (let i = 0; i < gn; i++) g[j * gn + i] = ground[Math.max(0, Math.min(b.nz - 1, j0 + j - G)) * b.nx + Math.max(0, Math.min(b.nx - 1, i0 + i - G))];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j0 + j) * b.nx + i0 + i; s[(j * n + i) * 2] = light[k]; s[(j * n + i) * 2 + 1] = glow[k]; }
  return { ground: g, shade: s };
}
