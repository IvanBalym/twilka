import type { Baked } from "./bake";
import { Canvas, hexToRgb } from "./png";

export type Layer = "full" | "biome" | "height" | "walk" | "ground";

export interface View {
  /** область в метрах */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** пикселей на метр */
  ppm: number;
}

type RGB = [number, number, number];
const WHITE: RGB = [255, 255, 255];
const YELLOW: RGB = [255, 214, 74];
const RED: RGB = [235, 64, 52];

/**
 * Превью сверху: север (−Z) вверху, как на экране игры.
 * Слои: full — земля+рельеф+объекты; biome; height (с горизонталями); walk (навигация); ground (только материалы).
 */
export function renderPreview(b: Baked, layer: Layer, view?: Partial<View>): Buffer {
  const { model } = b;
  const { lib } = model;
  const [bx0, bz0, bx1, bz1] = model.def.bounds;
  const v: View = { x0: view?.x0 ?? bx0, z0: view?.z0 ?? bz0, x1: view?.x1 ?? bx1, z1: view?.z1 ?? bz1, ppm: view?.ppm ?? 4 };
  const legendH = 46;
  const W = Math.round((v.x1 - v.x0) * v.ppm);
  const H = Math.round((v.z1 - v.z0) * v.ppm);
  const cv = new Canvas(W, H + legendH, [18, 18, 20]);
  const nm = model.materialIds.length;
  const nb = model.biomeIds.length;
  const matRGB = model.materialIds.map((id) => hexToRgb(lib.materials[id].procedural.base));
  const bioRGB = model.biomeIds.map((id) => hexToRgb(lib.biomes[id].color ?? "#888888"));
  const toPx = (x: number, z: number): [number, number] => [(x - v.x0) * v.ppm, (z - v.z0) * v.ppm];
  const node = (x: number, z: number) => {
    const i = Math.max(0, Math.min(b.nx - 1, Math.round((x - b.ox) / b.res)));
    const j = Math.max(0, Math.min(b.nz - 1, Math.round((z - b.oz) / b.res)));
    return j * b.nx + i;
  };
  let hmin = Infinity, hmax = -Infinity;
  for (const h of b.height) { hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); }

  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      const x = v.x0 + (px + 0.5) / v.ppm;
      const z = v.z0 + (py + 0.5) / v.ppm;
      const k = node(x, z);
      let c: RGB = [0, 0, 0];
      if (layer === "biome") {
        for (let q = 0; q < nb; q++) {
          const w = b.biome[k * nb + q];
          c = [c[0] + bioRGB[q][0] * w, c[1] + bioRGB[q][1] * w, c[2] + bioRGB[q][2] * w];
        }
      } else if (layer === "height") {
        const t = (b.height[k] - hmin) / Math.max(0.01, hmax - hmin);
        c = ramp(t);
        // горизонтали каждые 0.5 м, жирные — на уровнях утёса
        const h = b.height[k];
        const kx = node(x + 1 / v.ppm, z);
        const kz = node(x, z + 1 / v.ppm);
        const crosses = (a: number, bb: number, step: number) => Math.floor(a / step) !== Math.floor(bb / step);
        if (crosses(h, b.height[kx], 0.5) || crosses(h, b.height[kz], 0.5)) c = mix(c, [0, 0, 0], 0.35);
      } else if (layer === "walk") {
        const i = Math.max(0, Math.min(b.nx - 2, Math.floor((x - b.ox) / b.res)));
        const j = Math.max(0, Math.min(b.nz - 2, Math.floor((z - b.oz) / b.res)));
        const f = b.nav[j * (b.nx - 1) + i];
        c = f === 1 ? [70, 150, 70] : f === 2 ? [70, 120, 200] : [150, 45, 40];
      } else {
        for (let m = 0; m < nm; m++) {
          const w = b.material[k * nm + m] / 255;
          if (w > 0) c = [c[0] + matRGB[m][0] * w, c[1] + matRGB[m][1] * w, c[2] + matRGB[m][2] * w];
        }
      }
      if (layer !== "walk") {
        // отмывка рельефа: свет с северо-запада
        const kx = node(x + 0.5, z);
        const kz = node(x, z + 0.5);
        const dx = b.height[kx] - b.height[k];
        const dz = b.height[kz] - b.height[k];
        const shade = Math.max(0.35, Math.min(1.35, 1 - (dx + dz) * 0.9));
        c = [c[0] * shade, c[1] * shade, c[2] * shade];
        const depth = b.water[k];
        if (depth > 0.02) c = mix(c, depth > 0.7 ? [30, 70, 140] : [70, 140, 190], Math.min(0.85, 0.45 + depth * 0.5));
      }
      cv.set(px, py, [Math.min(255, c[0]), Math.min(255, c[1]), Math.min(255, c[2])]);
    }

  // объекты
  if (layer === "full") {
    for (const d of b.doodads) {
      if (d.x < v.x0 - 2 || d.x > v.x1 + 2 || d.z < v.z0 - 2 || d.z > v.z1 + 2) continue;
      const cat = lib.catalog[d.c];
      const [px, py] = toPx(d.x, d.z);
      const col = hexToRgb(cat?.color ?? "#2d5a27");
      if (!d.solid) {
        if (v.ppm >= 6) cv.disc(px, py, Math.max(0.8, d.r * v.ppm * 0.6), col, 0.55);
        continue;
      }
      const r = Math.max(1.2, d.r * v.ppm);
      cv.disc(px + 1, py + 1, r, [0, 0, 0], 0.35);
      cv.disc(px, py, r, col, 0.92);
      if (d.src === "edit") cv.ring(px, py, r + 1.5, [255, 120, 255]);
    }
    for (const bl of b.objects.buildings) {
      const [px, py] = toPx(bl.x - bl.w / 2, bl.z - bl.d / 2);
      cv.rect(Math.round(px), Math.round(py), Math.round(bl.w * v.ppm), Math.round(bl.d * v.ppm), hexToRgb(bl.roof ?? "#7a3b2e"));
    }
  }
  if (layer !== "walk") {
    // регионы
    for (const reg of model.regions) {
      for (let py = 0; py < H; py += 1)
        for (let px = 0; px < W; px += 1) {
          if ((px + py) % 6 > 2) continue;
          const x = v.x0 + px / v.ppm, z = v.z0 + py / v.ppm;
          const s = reg.shape.sdf(x, z);
          if (Math.abs(s) < 0.6 / v.ppm * 2) cv.set(px, py, WHITE, 0.6);
        }
    }
  }
  // спавны, интерактивы, игроки
  for (const s of b.spawns) {
    const [px, py] = toPx(s.x, s.z);
    cv.disc(px, py, 4, [0, 0, 0]);
    cv.disc(px, py, 3, RED);
    cv.text(px + 5, py - 2, `${s.level[0]}`, [255, 180, 170]);
  }
  for (const it of b.objects.interactables) {
    const [px, py] = toPx(it.x, it.z);
    cv.rect(Math.round(px) - 4, Math.round(py) - 4, 9, 9, [0, 0, 0]);
    cv.rect(Math.round(px) - 3, Math.round(py) - 3, 7, 7, YELLOW);
    cv.text(px + 7, py - 2, it.id, YELLOW);
  }
  for (const p of b.objects.playerSpawns) {
    const [px, py] = toPx(p.x, p.z);
    cv.ring(px, py, 5, WHITE);
    cv.ring(px, py, 4, WHITE);
    cv.text(px + 7, py - 2, p.id, WHITE);
  }
  for (const l of b.objects.lights) {
    const [px, py] = toPx(l.x, l.z);
    cv.ring(px, py, Math.min(30, l.radius * v.ppm * 0.4), hexToRgb(l.color), 0.6);
  }
  // сетка: чанки и подписи координат
  const cs = model.def.chunkSize;
  const step = v.x1 - v.x0 > 120 ? cs : cs / 4;
  for (let x = Math.ceil(v.x0 / step) * step; x <= v.x1; x += step) {
    const [px] = toPx(x, 0);
    for (let y = 0; y < H; y += 2) cv.set(px, y, WHITE, x % cs === 0 ? 0.35 : 0.15);
    cv.text(px + 2, 2, `${x}`, WHITE);
  }
  for (let z = Math.ceil(v.z0 / step) * step; z <= v.z1; z += step) {
    const [, py] = toPx(0, z);
    for (let x = 0; x < W; x += 2) cv.set(x, py, WHITE, z % cs === 0 ? 0.35 : 0.15);
    cv.text(2, py + 2, `${z}`, WHITE);
  }
  // легенда
  const ly = H + 6;
  cv.text(4, ly, `${model.def.name} ${layer} ${v.ppm}PX/M  X ${v.x0}..${v.x1}  Z ${v.z0}..${v.z1}  N=UP`, WHITE);
  let lx = 4;
  const items: [string, RGB][] =
    layer === "biome" ? model.biomeIds.map((id, i) => [id, bioRGB[i]])
    : layer === "walk" ? [["walk", [70, 150, 70]], ["shallow", [70, 120, 200]], ["blocked", [150, 45, 40]]]
    : model.materialIds.map((id, i) => [id, matRGB[i]]);
  let row = 0;
  for (const [name, col] of items) {
    const w = name.length * 4 + 14;
    if (lx + w > W) { lx = 4; row++; }
    cv.rect(lx, ly + 10 + row * 10, 7, 7, col);
    cv.text(lx + 10, ly + 11 + row * 10, name, [220, 220, 220], 1, false);
    lx += w;
  }
  return cv.toPNG();
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function ramp(t: number): RGB {
  const stops: [number, RGB][] = [[0, [40, 70, 120]], [0.25, [70, 130, 70]], [0.5, [150, 160, 80]], [0.75, [150, 110, 70]], [1, [235, 230, 225]]];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      return mix(c0, c1, (t - t0) / (t1 - t0));
    }
  }
  return stops[stops.length - 1][1];
}
