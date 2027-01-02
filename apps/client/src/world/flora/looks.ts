import * as THREE from "three";
import { GROUND_GUTTER, GROUND_NOISE_FREQ, GROUND_NOISE_SIZE, GROUND_WARP, groundNoise, type WorldChunk, type WorldIndex } from "@twilka/shared";
import { addSight } from "../sight";
import { GROUND_SIZE, PLANT_SIZE, STRUCTS, painted } from "./paint";

/** Palette texture: one row per ground material, then ROWS rows per biome. Columns: shadow, middle, light, accent/foam. */
export const ROW = { fir: 0, broad: 1, bark: 2, cap: 3, stone: 4, sprigA: 5, sprigB: 6, water: 7 } as const;
const ROWS = 8;
type Ramp = [string, string, string];

export interface Looks {
  index: WorldIndex;
  ground: THREE.DataArrayTexture;
  noise: THREE.DataTexture;
  palette: THREE.DataTexture;
  structOf: number[];
  /** palette row used by the ground shader, first row of the second palettes */
  rowOf: number[];
  alt: number;
  /** dry colour (rgb, a = 1 if set) and share of bald spots per material */
  wear: THREE.Vector4[];
  bald: number[];
  /** typical ground colour and main ground material of every biome, biomes each material belongs to */
  biomeColor: THREE.Color[];
  biomeGround: number[];
  homes: Set<number>[];
  /** palette row of a biome's plant colours */
  row: (biome: number, kind: number) => number;
  plants: THREE.MeshLambertMaterial;
  water: THREE.MeshLambertMaterial;
  glow: THREE.Color;
  time: { value: number };
}

let structures: { ground: THREE.DataArrayTexture; plants: THREE.DataArrayTexture; noise: THREE.DataTexture } | null = null;
function paintOnce() {
  if (structures) return structures;
  const array = (data: Uint8Array, size: number, layers: number, format: THREE.PixelFormat) => {
    const t = new THREE.DataArrayTexture(data, size, size, layers);
    t.format = format;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.unpackAlignment = 1;
    t.anisotropy = 2; // the camera looks down at 56°: more brings nothing
    t.needsUpdate = true;
    return t;
  };
  const p = painted();
  const noise = new THREE.DataTexture(groundNoise(), GROUND_NOISE_SIZE, GROUND_NOISE_SIZE, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  structures = { ground: array(p.ground, GROUND_SIZE, STRUCTS.length, THREE.RGFormat), plants: array(p.plants, PLANT_SIZE, p.plants.length / (PLANT_SIZE * PLANT_SIZE * 4), THREE.RGBAFormat), noise };
  return structures;
}

const cache = new WeakMap<WorldIndex, Looks>();
export function getLooks(index: WorldIndex): Looks {
  const hit = cache.get(index);
  if (hit) return hit;
  const s = paintOnce(), nm = index.groundOrder.length, alt = nm + index.biomes.length * ROWS, h = alt + nm, data = new Uint8Array(4 * h * 4);
  const c = new THREE.Color();
  const put = (x: number, y: number, hex: string, a = 255) => {
    const v = c.set(hex).getHex(THREE.SRGBColorSpace);
    data.set([(v >> 16) & 255, (v >> 8) & 255, v & 255, a], (y * 4 + x) * 4);
  };
  const ramp = (y: number, p: Ramp) => p.forEach((hex, i) => put(i, y, hex));
  index.groundOrder.forEach((id, i) => ramp(i, index.materials[id].pal));
  // second palette of a material: soil in bald spots or the bed of a pavement
  index.groundOrder.forEach((id, i) => ramp(alt + i, index.materials[id].bare ?? index.materials[id].pal));
  const grey: Ramp = ["#333333", "#777777", "#bbbbbb"];
  index.biomes.forEach((b, bi) => {
    const f = b.flora ?? {}, y = nm + bi * ROWS;
    ramp(y + ROW.fir, f.fir ?? grey);
    ramp(y + ROW.broad, f.broad ?? f.fir ?? grey);
    ramp(y + ROW.bark, f.bark ?? grey);
    ramp(y + ROW.cap, f.cap ?? grey);
    ramp(y + ROW.stone, f.stone ?? grey);
    ramp(y + ROW.sprigA, f.sprig?.[0] ?? grey);
    ramp(y + ROW.sprigB, f.sprig?.[1] ?? f.sprig?.[0] ?? grey);
    const w = f.water ?? ["#4f9a86", "#1f5f6a", "#0d2f45", "#dff5ea"];
    w.forEach((hex, i) => put(i, y + ROW.water, hex, i === 0 && f.ice ? 0 : 255));
    // accent colour; its alpha — share of leaves covered; alpha of column 0 — 0 when the accent shines
    for (const k of [ROW.fir, ROW.broad, ROW.cap, ROW.stone, ROW.sprigA, ROW.sprigB]) {
      put(3, y + k, f.accent?.color ?? "#ffffff", Math.round(255 * (f.accent?.cover ?? 0)));
      if (f.glow) data[((y + k) * 4) * 4 + 3] = 0;
    }
  });
  const palette = new THREE.DataTexture(data, 4, h, THREE.RGBAFormat);
  palette.colorSpace = THREE.SRGBColorSpace;
  palette.magFilter = palette.minFilter = THREE.LinearFilter;
  palette.needsUpdate = true;
  const time = { value: 0 };
  const shiny = index.biomes.find((b) => b.flora?.glow)?.flora?.accent?.color ?? "#ffffff";
  const looks: Looks = {
    index, ground: s.ground, noise: s.noise, palette, time,
    rowOf: index.groundOrder.map((id, i) => (index.materials[id].pave ? alt + i : i)),
    alt,
    wear: index.groundOrder.map((id) => { const m = index.materials[id], d = new THREE.Color(m.dry ?? "#000000"); return new THREE.Vector4(d.r, d.g, d.b, m.dry ? 1 : 0); }),
    bald: index.groundOrder.map((id) => index.materials[id].bald ?? 0),
    biomeColor: index.biomes.map((b) => {
      const main = (b.ground ?? []).filter((g) => g[1] > 0 && index.materials[g[0]]).sort((p, q) => q[1] - p[1]).slice(0, 2), sum = new THREE.Color(0, 0, 0);
      for (const [id] of main) { const [, mid, light] = index.materials[id].pal; sum.add(new THREE.Color(mid).lerp(new THREE.Color(light), 0.25)); }
      return sum.multiplyScalar(1 / Math.max(1, main.length));
    }),
    biomeGround: index.biomes.map((b) => index.groundOrder.indexOf((b.ground ?? []).filter((g) => index.groundOrder.includes(g[0]) && (index.materials[g[0]].carpet ?? 0) <= 0).sort((p, q) => q[1] - p[1])[0]?.[0] ?? index.groundOrder[0])),
    homes: index.groundOrder.map((id) => new Set(index.biomes.flatMap((b, i) => ((b.ground ?? []).some((g) => g[0] === id) ? [i] : [])))),
    structOf: index.groundOrder.map((id) => STRUCTS.indexOf(index.materials[id].struct)),
    row: (biome, kind) => nm + Math.max(0, biome) * ROWS + kind,
    plants: plantMaterial(s.plants, palette, h, time, s.noise, index.groundOrder.map((id) => { const m = index.materials[id], d = new THREE.Color(m.dry ?? "#000000"); return new THREE.Vector4(d.r, d.g, d.b, m.dry ? 1 : 0); })),
    water: waterMaterial(s.noise, palette, h, time),
    glow: new THREE.Color(shiny),
  };
  cache.set(index, looks);
  return looks;
}

const RAMP = `
uniform sampler2D uPalette;
vec3 ramp(float row, float v) { return texture(uPalette, vec2((0.5 + 2.0 * clamp(v, 0.0, 1.0)) / 4.0, (row + 0.5) / PAL_H)).rgb; }`;

type Shader = THREE.WebGLProgramParametersWithUniforms;
/** patch Lambert in one place; `key` — one program for all materials of the kind */
function patch(mat: THREE.MeshLambertMaterial, key: string, xray: boolean, f: (s: Shader) => void) {
  mat.onBeforeCompile = f;
  mat.customProgramCacheKey = () => key;
  return addSight(mat, xray, key.startsWith("plants") ? true : key.startsWith("ground") ? "terrain" : false);
}

// ---------------------------------------------------------------- ground

/**
 * Warcraft III idea: a node has one material, a cell knows its four corners and lays them over each other by priority.
 * Instead of 16 painted transition tiles per material the edge comes from painted heights plus noise.
 * Uniform ground costs 1–2 structure samples per pixel, a border up to 8.
 */
export function groundMaterial(looks: Looks, chunk: WorldChunk): THREE.MeshLambertMaterial {
  const gn = chunk.n + GROUND_GUTTER * 2, m = gn - 1, cells = new Uint8Array(m * m * 4), g = chunk.ground;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const k = j * gn + i; cells.set([g[k], g[k + 1], g[k + gn], g[k + gn + 1]], (j * m + i) * 4); }
  const tc = new THREE.DataTexture(cells, m, m, THREE.RGBAFormat);
  tc.magFilter = tc.minFilter = THREE.NearestFilter;
  tc.needsUpdate = true;
  const ts = new THREE.DataTexture(chunk.shade, chunk.n, chunk.n, THREE.RGFormat);
  ts.magFilter = ts.minFilter = THREE.LinearFilter;
  ts.unpackAlignment = 1;
  ts.needsUpdate = true;
  const nm = looks.structOf.length, palH = looks.palette.image.height;
  // ecotone: shares of up to four biomes that meet in this chunk; a material reacts only to the shares of OTHER biomes
  const meet = chunk.meet ?? [], m1 = chunk.mix?.length ? (chunk.n - 1) / 2 + 1 : 1;
  const tm = new THREE.DataTexture(m1 > 1 ? chunk.mix : new Uint8Array(4), m1, m1, THREE.RGBAFormat);
  tm.magFilter = tm.minFilter = THREE.LinearFilter;
  tm.needsUpdate = true;
  const home = looks.homes.map((own) => { const alien = !meet.some((b) => own.has(b)), v = [0, 1, 2, 3].map((s) => (alien || meet[s] === undefined || own.has(meet[s]) ? 1 : 0)); return new THREE.Vector4(v[0], v[1], v[2], v[3]); });
  // structure layer and palette row of the neighbour's main low ground
  const mixLook = [0, 1, 2, 3].map((s) => { const g = looks.biomeGround[meet[s]] ?? 0; return new THREE.Vector2(looks.structOf[g], looks.rowOf[g]); });
  const mixCol = [0, 1, 2, 3].map((s) => looks.biomeColor[meet[s]] ?? new THREE.Color(0, 0, 0));
  const uniforms = {
    uStruct: { value: looks.ground }, uNoise: { value: looks.noise }, uPalette: { value: looks.palette }, uCells: { value: tc }, uShade: { value: ts },
    uOrigin: { value: new THREE.Vector2(chunk.x, chunk.z) }, uLayer: { value: looks.structOf }, uGlow: { value: looks.glow },
    uRow: { value: looks.rowOf }, uWear: { value: looks.wear }, uBald: { value: looks.bald },
    uMix: { value: tm }, uMixCol: { value: mixCol }, uMixLook: { value: mixLook }, uHome: { value: home },
  };
  const mat = new THREE.MeshLambertMaterial();
  mat.addEventListener("dispose", () => { tc.dispose(); ts.dispose(); tm.dispose(); });
  return patch(mat, `ground-${nm}-${palH}-${chunk.n}-${looks.alt}-${m1}`, false, (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vXZ;\nvarying vec4 vSlow;\nuniform sampler2D uNoise;")
      // patches of several metres: the grid of the mesh is fine enough for them
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvXZ = position.xz;\nvSlow = vec4(textureLod(uNoise, vXZ * 0.0113, 0.0).rg, textureLod(uNoise, vXZ * 0.031 + 0.37, 0.0).rg);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
#define PAL_H ${palH.toFixed(1)}
#define MEET ${m1 > 1 ? 1 : 0}
uniform highp sampler2DArray uStruct;
uniform sampler2D uCells, uShade, uNoise;
uniform vec2 uOrigin;
uniform vec3 uGlow;
uniform int uLayer[${nm}], uRow[${nm}];
uniform vec4 uWear[${nm}];
uniform float uBald[${nm}];
uniform sampler2D uMix;
uniform vec3 uMixCol[4];
uniform vec2 uMixLook[4];
uniform vec4 uHome[${nm}];
vec4 gMix;
float gSpeck;
bool gDark = false;
varying vec2 vXZ;
varying vec4 vSlow;
${RAMP}
vec4 cover(int id, vec2 uv, vec2 dx, vec2 dy, float k, vec2 macro) {
  float n = k * 8.0, i = floor(n), f = fract(n), l = float(uLayer[id]);
  if (f > 0.92) { i += 1.0; f = 0.0; } // past the blend zone only the second variant is left
  vec2 a = textureGrad(uStruct, vec3(uv + sin(vec2(3.0, 7.0) * i), l), dx, dy).rg;
  if (gDark) return vec4(ramp(float(uRow[id]), a.r), a.g); // unknown or remembered places: no fine detail to see
  if (f > 0.4) { // hide the tile: a second sample fades in along slow noise
    vec2 b = textureGrad(uStruct, vec3(uv + sin(vec2(3.0, 7.0) * (i + 1.0)), l), dx, dy).rg;
    a = mix(a, b, smoothstep(0.58, 0.72, f + 0.5 * (b.g - a.g))); // the higher detail wins: no ghosts
  }
  vec3 c = ramp(float(uRow[id]), a.r);
  vec4 dry = uWear[id];
  c = mix(c, dry.rgb * (0.3 + 1.05 * a.r), 0.68 * dry.a * smoothstep(0.54, 0.7, macro.r + 0.22 * (a.r - 0.5)));
  float e = uBald[id] > 0.0 ? macro.g - 0.86 + 0.6 * uBald[id] + 0.3 * (0.5 - a.g) : -1.0;
  if (e > -0.05) { // bald spot: soil shows between the tussocks, a shadow under their edge
    vec2 s = textureGrad(uStruct, vec3(uv, ${STRUCTS.indexOf("clods")}.0), dx, dy).rg;
    c = mix(c * (1.0 - 0.35 * smoothstep(-0.05, 0.0, e)), ramp(float(id) + ${looks.alt}.0, s.r - 0.25 * smoothstep(0.08, 0.0, e)), smoothstep(-0.01, 0.025, e));
  }
  // Transition of biomes: whole elements (a leaf, a tussock, a clod) take the colour of the neighbour, the higher ones
  // first. At the border itself both sides are half and half, so the change of material does not show as a line.
  #if MEET
  vec4 other = gMix * (1.0 - uHome[id]);
  float amount = other.x + other.y + other.z + other.w;
  if (amount > 0.02) {
    // three biomes: every spot belongs to one neighbour, colours are never averaged into mud
    other *= 0.35 + vec4(macro.r, macro.g, 1.0 - macro.r, 1.0 - macro.g);
    vec4 w = step(vec4(max(max(other.x, other.y), max(other.z, other.w))), other);
    int slot = w.x > 0.5 ? 0 : w.y > 0.5 ? 1 : w.z > 0.5 ? 2 : 3;
    // the real ground of the neighbour: leaves lie on snow as leaves, snow lies on grass as snow
    vec2 n = textureGrad(uStruct, vec3(uv + 0.37, uMixLook[slot].x), dx, dy).rg;
    amount = min(amount, 0.56);
    float e = amount * 1.3 + 0.55 * (n.g - 0.5) + 0.3 * (a.g - 0.5) + 1.1 * (gSpeck - 0.5) - 0.64, k = smoothstep(0.0, 0.07, e);
    c = mix(c, c * 0.84 + uMixCol[slot] * 0.16 * (0.5 + a.r), min(1.0, amount * 1.6));
    c *= 1.0 - 0.3 * smoothstep(-0.07, 0.0, e) * (1.0 - k); // thin contact shadow
    c = mix(c, ramp(uMixLook[slot].y, n.r), k);
  }
  #endif
  return vec4(c, a.g);
}`)
      .replace("#include <map_fragment>", `
  gDark = uSightOn > 0.5 && max(sightSeen().x, 0.3 * sightSeen().y) < 0.02;
  vec2 bend = texture2D(uNoise, vXZ * ${GROUND_NOISE_FREQ}).rg, slow = vSlow.rg;
  vec2 macro = 0.78 * vSlow.ba + 0.22 * texture2D(uNoise, vXZ * 0.19).gr;
  float kv = 0.5 + 0.25 * (sin(vXZ.x * 0.083 + 1.7 * sin(vXZ.y * 0.041)) + sin(vXZ.y * 0.097 - 1.3 * sin(vXZ.x * 0.053)));
  #if MEET
  gMix = texture2D(uMix, ((vXZ - uOrigin + (bend - 0.5) * 2.0) + 0.5) / ${m1.toFixed(1)});
  gSpeck = texture2D(uNoise, vXZ * 0.16 + 0.21).b;
  #endif
  vec2 node = (vXZ - uOrigin) * 2.0, g = node + (bend - 0.5) * ${GROUND_WARP.toFixed(1)} + ${GROUND_GUTTER.toFixed(1)};
  ivec2 i0 = clamp(ivec2(floor(g)), ivec2(0), ivec2(${m - 1}));
  vec2 f = clamp(g - vec2(i0), 0.0, 1.0);
  ivec4 id = ivec4(texelFetch(uCells, i0, 0) * 255.0 + 0.5);
  vec4 b = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  vec2 uv = vXZ * 0.25, dx = dFdx(uv), dy = dFdy(uv);
  int cur = min(min(id.x, id.y), min(id.z, id.w));
  vec4 col = cover(cur, uv, dx, dy, kv, macro);
  for (int s = 0; s < 3; s++) {
    int nx = 999;
    for (int c = 0; c < 4; c++) if (id[c] > cur) nx = min(nx, id[c]);
    if (nx == 999) break;
    cur = nx;
    vec4 top = cover(cur, uv, dx, dy, kv, macro);
    float e = dot(b, vec4(greaterThanEqual(id, ivec4(cur)))) + (top.a - col.a) * 0.4;
    col.rgb *= mix(vec3(1.0), min(vec3(0.58, 0.6, 0.72) + 0.45 * col.g * col.b, vec3(1.0)), smoothstep(0.26, 0.45, e)); // painted shadow along the edge
    col = mix(col, top, smoothstep(0.44, 0.56, e));
  }
  vec2 sh = texture2D(uShade, (node + 0.5) / ${chunk.n.toFixed(1)}).rg;
  vec3 drift = vec3(1.0) + vec3(0.5, 0.26, -0.24) * (slow.r - 0.5) + vec3(0.34) * (slow.g - 0.5);
  diffuseColor.rgb *= col.rgb * drift * mix(vec3(0.24, 0.31, 0.5), vec3(1.0), sh.r);`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += uGlow * sh.g * (0.05 + 0.9 * diffuseColor.rgb);");
  });
}

// ---------------------------------------------------------------- plants

function plantMaterial(sprites: THREE.DataArrayTexture, palette: THREE.DataTexture, palH: number, time: { value: number }, noise: THREE.DataTexture, wear: THREE.Vector4[]) {
  const nm = wear.length;
  // alpha to coverage: soft leaf edges from MSAA, no sorting, no blending
  // custom blending = plain overwrite, but keeps the canvas opaque: otherwise the page shines through leaf edges
  const mat = new THREE.MeshLambertMaterial({
    alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  return patch(mat, `plants-${palH}`, true, (s) => {
    Object.assign(s.uniforms, { uSprite: { value: sprites }, uPalette: { value: palette }, uTime: time, uNoise: { value: noise }, uWear: { value: wear } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>
attribute vec2 aU;
attribute vec4 aM, aC, aN;
uniform float uTime;
varying vec2 vU;
varying vec4 vC;
varying float vPhase;
flat varying vec2 vKind;
uniform sampler2D uNoise;
uniform vec4 uWear[${nm}];
varying vec4 vWear;
varying vec3 vDrift;
flat varying vec2 vKin;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
  vU = vec2(aU.x * 8.0, aU.y); vC = aC; vKind = aM.xy; vPhase = aM.w / 255.0;
  // second palette row: the same part of a plant in the neighbouring biome, or its ground for grass
  vKin = vec2(aM.y < ${nm}.0 - 0.5 ? aN.z : ${nm}.0 + aN.x * ${ROWS}.0 + mod(aM.y - ${nm}.0, ${ROWS}.0), aN.y / 255.0);
  vWear = vec4(0.0); vDrift = vec3(1.0);
  if (aM.y < ${nm}.0 - 0.5 && aM.x > 4.5) { // grass of a ground material: the same patches as in the ground shader
    vec2 at = position.xz, macro = 0.78 * textureLod(uNoise, at * 0.031 + 0.37, 0.0).rg + 0.22 * textureLod(uNoise, at * 0.19, 0.0).gr, slow = textureLod(uNoise, at * 0.0113, 0.0).rg;
    vWear = uWear[int(aM.y + 0.5)];
    vWear.a *= 0.68 * smoothstep(0.54, 0.7, macro.r);
    vDrift = vec3(1.0) + vec3(0.5, 0.26, -0.24) * (slow.r - 0.5) + vec3(0.34) * (slow.g - 0.5);
  }
  float sway = aM.z / 255.0, t = uTime * 1.5 + position.x * 0.35 + position.z * 0.3;
  transformed.x += sway * (0.09 * sin(t) + 0.035 * sin(t * 2.7));
  transformed.z += sway * 0.05 * sin(t * 0.8 + 1.0);`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
#define PAL_H ${palH.toFixed(1)}
uniform highp sampler2DArray uSprite;
uniform float uTime;
varying vec2 vU;
varying vec4 vC;
varying float vPhase;
flat varying vec2 vKind;
varying vec4 vWear;
varying vec3 vDrift;
flat varying vec2 vKin;
${RAMP}`)
      .replace("#include <map_fragment>", `
  vec4 tx = texture(uSprite, vec3(vU, vKind.x));
  float cut = clamp((tx.a - 0.45) / max(fwidth(tx.a), 0.06) + 0.5, 0.0, 1.0);
  if (cut < 0.08) discard;
  int kind = int(vKind.x + 0.5), row = int(vKind.y + 0.5);
  vec3 leaf = ramp(vKind.y, tx.r);
  leaf = mix(leaf, vWear.rgb * (0.3 + 1.05 * tx.r), vWear.a) * vDrift * vC.rgb;
  vec4 accent = texelFetch(uPalette, ivec2(3, row), 0);
  float shines = 1.0 - texelFetch(uPalette, ivec2(0, row), 0).a, shine = 0.0;
  if (vKin.y > 0.01) { // between two biomes: leaves change one after another, snow and glow come gradually
    int kin = int(vKin.x + 0.5);
    vec4 accent2 = texelFetch(uPalette, ivec2(3, kin), 0);
    float leafOf = kind < 2 ? smoothstep(0.0, 0.25, vKin.y * 1.25 - tx.g) : kind == 5 || kind == 6 ? smoothstep(0.0, 0.2, vKin.y * 1.2 - 1.0 + tx.r) : vKin.y * (kind == 3 ? 0.45 : 1.0);
    leaf = mix(leaf, ramp(vKin.x, tx.r) * vC.rgb, kind < 2 ? mix(vKin.y, leafOf, 0.75) : leafOf);
    accent = accent2.a < 0.01 ? vec4(accent.rgb, accent.a * (1.0 - vKin.y)) : accent.a < 0.01 ? vec4(accent2.rgb, accent2.a * vKin.y) : mix(accent, accent2, vKin.y);
    shines = mix(shines, 1.0 - texelFetch(uPalette, ivec2(0, kin), 0).a, vKin.y);
  }
  if (kind < 2) leaf = mix(leaf, accent.rgb * (0.66 + 0.4 * tx.r), step(0.01, accent.a) * (1.0 - shines) * smoothstep(0.96 - accent.a, 1.04 - accent.a, tx.g) * smoothstep(0.14, 0.4, tx.r));
  else if (kind == 3 || kind == 4) { // spots and gills of mushrooms, two neon colours
    vec3 spot = shines > 0.5 ? (vPhase > 0.55 ? texelFetch(uPalette, ivec2(1, row + 3), 0).rgb : accent.rgb) : ramp(vKind.y, 1.0);
    leaf = mix(leaf, spot, tx.g);
    shine = tx.g * shines;
  } else if (kind == 7) shine = shines * smoothstep(0.4, 0.9, tx.g);
  else if (kind == 8 && vPhase > 0.5) leaf = accent.rgb * (0.82 + 0.18 * tx.r);
  diffuseColor.rgb *= leaf * vC.a;
  diffuseColor.a = cut;`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += leaf * shine * (0.95 + 0.25 * sin(uTime * 1.6 + vPhase * 40.0));");
  });
}

// ---------------------------------------------------------------- water

function waterMaterial(noise: THREE.DataTexture, palette: THREE.DataTexture, palH: number, time: { value: number }) {
  const mat = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false });
  return patch(mat, `water-${palH}`, false, (s) => {
    Object.assign(s.uniforms, { uNoise: { value: noise }, uPalette: { value: palette }, uTime: time });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aD;\nvarying float vDepth;\nflat varying float vRow;\nvarying vec2 vXZ;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvDepth = aD.x; vRow = aD.y; vXZ = position.xz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
#define PAL_H ${palH.toFixed(1)}
uniform sampler2D uNoise;
uniform float uTime;
varying float vDepth;
flat varying float vRow;
varying vec2 vXZ;
${RAMP}`)
      .replace("#include <map_fragment>", `
  float ice = 1.0 - texelFetch(uPalette, ivec2(0, int(vRow + 0.5)), 0).a, t = uTime * (1.0 - ice);
  float n1 = texture2D(uNoise, vXZ * 0.06 + vec2(t * 0.012, t * 0.006)).r, n2 = texture2D(uNoise, vXZ * 0.1 - vec2(t * 0.01, -t * 0.014)).g;
  float d = vDepth + (n1 - 0.5) * 0.16;
  if (d < 0.0) discard;
  // colour changes where wading ends (0.7 m, SHALLOW_DEPTH of the builder): the border of the passable water is visible
  vec3 wc = ramp(vRow, 0.5 * smoothstep(0.05, 0.6, d) + 0.5 * smoothstep(0.6, 1.3, d));
  vec3 foamC = texelFetch(uPalette, ivec2(3, int(vRow + 0.5)), 0).rgb;
  float line = d - 0.07 - 0.035 * sin(t * 1.3 + vXZ.x * 0.6) + (n2 - 0.5) * 0.12;
  float wa = mix(0.0, 0.34, smoothstep(0.0, 0.12, d)) + 0.52 * smoothstep(0.1, 0.8, d), foam = 0.75 * smoothstep(0.035, 0.0, abs(line)) * smoothstep(0.35, 0.6, n1 + 0.25 * sin(vXZ.x * 1.7 + vXZ.y * 1.1));
  float spark = smoothstep(0.035, 0.0, abs(n1 + n2 - 1.06)) * 0.5 + smoothstep(0.02, 0.0, abs(n1 + n2 - 0.88)) * 0.25;
  if (ice > 0.5) {
    float crack = smoothstep(0.02, 0.0, abs(n1 - 0.5)) + 0.6 * smoothstep(0.014, 0.0, abs(n2 - 0.46));
    wc = mix(wc, foamC, 0.35 * crack + 0.25 * n2); wa = mix(0.2, 0.92, smoothstep(0.0, 0.22, d)); spark = 0.0;
    foam = 0.7 * smoothstep(0.16, 0.03, d + (n2 - 0.5) * 0.16);
  }
  diffuseColor = vec4(mix(wc + spark * 0.35, foamC, foam * 0.85), max(wa, foam * 0.9));`);
  });
}
