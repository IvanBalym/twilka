import { visibility } from "./sight";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { WorldIndex } from "@twilka/shared";
import { ASSETS_URL } from "../scene/assets";
import { groundY } from "../scene/ground";
import { world } from "../state/world";
import { FALLS } from "./flora/fall";
import { worldClient } from "./worldClient";

/**
 * Частицы биомов (particles[] в biomes.jsonc): светлячки, бабочки, стрекозы, туман, угольки, дым из труб.
 * Эффекты — assets/models/fx/biome_<type>.json из twilka-assets (формат lib/fx.py, docs/VFX.md там же).
 *  - рой (swarm): особи не рождаются и не умирают, позиция — функция времени (как Effect.swarm_pos);
 *    тучи живут в квадрате shape.box вокруг героя и переносятся по кругу (тор), когда герой уходит;
 *  - остальные — простой эмиттер: rate, life, скорость, покачивание, кривые размера и альфы, флипбук.
 * Один InstancedMesh на слой; шейдеры: add (светлячки, угольки), lit (насекомые), alpha (туман), smoke (дым).
 * density из biomes.jsonc — множитель числа туч и частоты рождения. Слои включаются и гаснут плавно.
 */

type Vec3 = [number, number, number];

interface Emitter {
  name: string;
  type?: "billboard" | "ground";
  texture: string;
  shader: "add" | "lit" | "alpha" | "smoke";
  grid?: [number, number];
  frames?: number;
  flipbook?: "life" | "random" | "fps" | "flap";
  frame_range?: [number, number];
  fps?: number;
  flap_hz?: number;
  face?: "velocity";
  alpha_mode?: "blend";
  soft_edge?: boolean;
  swarm?: {
    density: number; count: [number, number]; radius: number; roam?: number; wander?: number;
    height: [number, number]; motion: "drift" | "flutter" | "dart"; time: string;
  };
  spawn?: { rate?: number; burst?: [number, number][] };
  shape?: { box?: Vec3; sphere?: number };
  offset_y?: number;
  dir?: "up" | "down" | "random" | Vec3;
  spread?: number;
  speed?: [number, number];
  buoyancy?: number;
  gravity?: number;
  drag?: number;
  sway?: [number, number];
  life?: [number, number];
  size?: [number, number];
  size_curve?: [number, number][];
  rotation?: [number, number];
  spin?: [number, number];
  alpha_curve?: [number, number][];
  blink?: [number, number];
  flicker?: number;
  intensity?: number;
  stretch?: number;
  color?: string;
  rgb?: Vec3 | null;
  colors_rgb?: Vec3[];
  smoke_rgb?: [Vec3, Vec3];
}

interface Effect {
  id: string;
  ambient: { type: string; time: string; follow: "camera" | "water" | "anchor"; anchor?: string; biomes: string[] };
  emitters: Emitter[];
  budget?: { peak_particles: number };
}

interface P {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number; size: number; rot: number; spin: number; seed: number; frame0: number;
  rgb: Vec3;
  // рой
  c?: { x: number; z: number; y: number; ph: number[] };
  w?: number[]; ph?: number[]; seg?: number; period?: number;
}

// ---------------------------------------------------------------- утилиты

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const uni = (r: () => number, [a, b]: [number, number]) => a + (b - a) * r();

function curve(pts: [number, number][] | undefined, t: number, def = 1) {
  if (!pts || !pts.length) return def;
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++)
    if (t <= pts[i][0]) {
      const [a, va] = pts[i - 1], [b, vb] = pts[i];
      return va + ((vb - va) * (t - a)) / Math.max(b - a, 1e-6);
    }
  return pts[pts.length - 1][1];
}

const hexLin = (h: string): Vec3 => {
  const c = new THREE.Color(h); // sRGB → linear (ColorManagement)
  return [c.r, c.g, c.b];
};

const cache = new Map<string, Promise<Effect>>();
function loadEffect(type: string) {
  let p = cache.get(type);
  if (!p) {
    p = fetch(`${ASSETS_URL}/fx/biome_${type}.json`).then((r) => {
      if (!r.ok) throw new Error(`нет эффекта biome_${type}`);
      return r.json() as Promise<Effect>;
    });
    cache.set(type, p);
  }
  return p;
}

const texLoader = new THREE.TextureLoader();
const textures = new Map<string, THREE.Texture>();
function fxTexture(name: string, srgb: boolean) {
  let t = textures.get(name);
  if (!t) {
    t = texLoader.load(`${ASSETS_URL}/fx/${name}.png`);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    textures.set(name, t);
  }
  return t;
}

// ---------------------------------------------------------------- материал

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iData;   // size, rot, frame, flat
attribute vec4 iColor;  // rgb, alpha
uniform vec2 uGrid;
uniform float uAspect;
varying vec2 vUv;
varying vec2 vLocal;
varying vec4 vColor;
void main() {
  vec2 c = position.xy * vec2(1.0, uAspect);
  float cr = cos(iData.y), sr = sin(iData.y);
  c = vec2(c.x * cr - c.y * sr, c.x * sr + c.y * cr) * iData.x;
  vec3 wp;
  if (iData.w > 0.5) {
    wp = iPos + vec3(c.x, 0.0, c.y);
  } else {
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    wp = iPos + right * c.x + up * c.y;
  }
  float f = floor(iData.z + 0.5);
  float col = mod(f, uGrid.x), row = floor(f / uGrid.x);
  vUv = (uv + vec2(col, uGrid.y - 1.0 - row)) / uGrid;
  vLocal = uv;
  vColor = iColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform int uMode;      // 0 add, 1 lit-вырез, 2 lit-мягкий, 3 alpha, 4 smoke
uniform float uSoft;
uniform vec3 uShadow;
uniform vec3 uLight;
uniform vec3 uSun;
varying vec2 vUv;
varying vec2 vLocal;
varying vec4 vColor;
void main() {
  vec4 t = texture2D(uTex, vUv);
  float edge = 1.0;
  if (uSoft > 0.5) {
    float k = 1.0 - clamp((length(vLocal - 0.5) - 0.3) * 5.0, 0.0, 1.0);
    edge = k * k;
  }
  if (uMode == 0) {
    gl_FragColor = vec4(vColor.rgb * t.r * vColor.a, 1.0);
  } else if (uMode == 1 || uMode == 2) {
    float a = uMode == 1 ? step(0.5, t.a) : t.a;
    a *= vColor.a;
    if (a < 0.02) discard;
    gl_FragColor = vec4(t.rgb * vColor.rgb * uSun, a);
  } else if (uMode == 3) {
    float a = t.a * vColor.a * edge;
    gl_FragColor = vec4(vColor.rgb * t.r, a);
  } else {
    float a = t.a * vColor.a * edge;
    gl_FragColor = vec4(mix(uShadow, uLight, t.r) * uSun, a);
  }
  #include <colorspace_fragment>
}`;

function makeMaterial(e: Emitter) {
  const mode = e.shader === "add" ? 0 : e.shader === "lit" ? (e.alpha_mode === "blend" ? 2 : 1) : e.shader === "alpha" ? 3 : 4;
  const grid = e.grid ?? [1, 1];
  const smoke = e.smoke_rgb ?? [[0.1, 0.1, 0.1], [0.6, 0.6, 0.6]];
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTex: { value: fxTexture(e.texture, false) },
      uGrid: { value: new THREE.Vector2(grid[0], grid[1]) },
      uAspect: { value: e.texture === "fx_ember" ? 4 : 1 },
      uMode: { value: mode },
      uSoft: { value: e.soft_edge ? 1 : 0 },
      uShadow: { value: new THREE.Color(...smoke[0]) },
      uLight: { value: new THREE.Color(...smoke[1]) },
      uSun: { value: new THREE.Color(1, 1, 1) },
    },
    transparent: true,
    depthWrite: mode === 1,
    blending: mode === 0 ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------- слой

const UP = new THREE.Vector3(), RIGHT = new THREE.Vector3(), V = new THREE.Vector3();

class Layer {
  parts: P[] = [];
  acc = 0;
  t = 0;
  rng: () => number;
  centers: { x: number; z: number; y: number; ph: number[] }[] = [];
  max: number;
  mesh: THREE.InstancedMesh;
  iPos: THREE.InstancedBufferAttribute;
  iData: THREE.InstancedBufferAttribute;
  iColor: THREE.InstancedBufferAttribute;
  weight = 0;
  anchors: Vec3[] = [];
  bursted = false;

  constructor(public eff: Effect, public e: Emitter, public density: number, origin: { x: number; z: number }) {
    this.rng = mulberry(hashStr(eff.id + e.name));
    this.max = Math.max(16, Math.ceil((eff.budget?.peak_particles ?? 64) * Math.max(1, density) * 1.6));
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute("position", quad.getAttribute("position"));
    geo.setAttribute("uv", quad.getAttribute("uv"));
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iData = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("iPos", this.iPos);
    geo.setAttribute("iData", this.iData);
    geo.setAttribute("iColor", this.iColor);
    this.mesh = new THREE.InstancedMesh(geo, makeMaterial(e), this.max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.count = 0;
    if (e.swarm) this.spawnSwarm(origin);
  }

  baseRgb(): Vec3 {
    if (this.e.rgb) return this.e.rgb;
    return [1, 1, 1];
  }

  spawnSwarm(o: { x: number; z: number }) {
    const { e, rng } = this;
    const sw = e.swarm!;
    const box = e.shape?.box ?? [20, 0, 20];
    const nc = Math.max(1, Math.round(sw.density * this.density * box[0] * box[2] / 1000));
    for (let ci = 0; ci < nc; ci++) {
      const c = { x: o.x + (rng() - 0.5) * box[0], z: o.z + (rng() - 0.5) * box[2], y: uni(rng, sw.height), ph: [0, 1, 2, 3].map(() => rng() * 6.283) };
      this.centers.push(c);
      const n = Math.floor(uni(rng, [sw.count[0], sw.count[1] + 0.999]));
      for (let k = 0; k < n && this.parts.length < this.max; k++) {
        const sp = uni(rng, e.speed ?? [0.5, 1]);
        const cols = e.colors_rgb;
        this.parts.push({
          x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1e9, size: uni(rng, e.size ?? [0.1, 0.1]), rot: 0, spin: 0,
          seed: rng(), frame0: rng(), rgb: cols?.length ? cols[Math.floor(rng() * cols.length)] : this.baseRgb(),
          c, w: [0, 1, 2].map(() => (sp / sw.radius) * uni(rng, [0.6, 1.25])), ph: [0, 1, 2].map(() => rng() * 6.283),
          seg: uni(rng, [0.7, 1.8]), period: uni(rng, [0.75, 1.3]),
        });
      }
    }
  }

  /** Effect.swarm_pos из lib/fx.py (высота — над землёй) */
  swarmPos(p: P, t: number): Vec3 {
    const sw = this.e.swarm!;
    const c = p.c!;
    const roam = sw.roam ?? 3;
    const wc = (sw.wander ?? 0.3) / Math.max(roam, 1e-3);
    const [lo, hi] = sw.height;
    const cx = c.x + roam * Math.sin(wc * t + c.ph[0]);
    const cz = c.z + roam * Math.sin(wc * 0.77 * t + c.ph[1]);
    const cy = c.y + 0.25 * (hi - lo) * Math.sin(wc * 0.5 * t + c.ph[2]);
    const r = sw.radius;
    const w = p.w!, ph = p.ph!;
    let ox: number, oy: number, oz: number;
    if (sw.motion === "dart") {
      const kt = t / p.seg! + p.seed * 7;
      const k = Math.floor(kt);
      const u = kt - k;
      const target = (i: number): Vec3 => {
        const h = mulberry(hashStr(`${p.seed.toFixed(6)}:${i}`));
        return [(h() * 2 - 1) * r, (h() * 0.6 - 0.3) * r, (h() * 2 - 1) * r];
      };
      const a = target(k - 1), b = target(k);
      let s = Math.min(1, u / 0.18);
      s = s * s * (3 - 2 * s);
      ox = a[0] + (b[0] - a[0]) * s;
      oy = a[1] + (b[1] - a[1]) * s + 0.03 * Math.sin(25 * t + ph[0]);
      oz = a[2] + (b[2] - a[2]) * s;
    } else {
      ox = r * Math.sin(w[0] * t + ph[0]);
      oy = 0.4 * r * Math.sin(w[1] * t + ph[1]);
      oz = r * Math.cos(w[2] * t + ph[2]);
      if (sw.motion === "flutter") {
        oy += 0.12 * Math.abs(Math.sin(4.5 * t + ph[1])) - 0.06;
        ox += 0.06 * Math.sin(11 * t + ph[2]);
      }
    }
    const x = cx + ox, z = cz + oz;
    return [x, groundY(x, z) + Math.max(0.15, cy + oy), z];
  }

  spawn(n: number, hero: { x: number; z: number }) {
    const { e, rng } = this;
    const sources: Vec3[] = this.eff.ambient.follow === "anchor" ? this.anchors : [[hero.x, 0, hero.z]];
    if (!sources.length) return;
    for (let i = 0; i < n && this.parts.length < this.max; i++) {
      const src = sources[Math.floor(rng() * sources.length)];
      let ox = 0, oy = 0, oz = 0;
      if (e.shape?.box) {
        ox = (rng() - 0.5) * e.shape.box[0];
        oy = (rng() - 0.5) * e.shape.box[1];
        oz = (rng() - 0.5) * e.shape.box[2];
      } else if (e.shape?.sphere) {
        const r = e.shape.sphere * Math.cbrt(rng());
        V.randomDirection().multiplyScalar(r);
        ox = V.x; oy = V.y; oz = V.z;
      }
      const x = src[0] + ox, z = src[2] + oz;
      const base = this.eff.ambient.follow === "anchor" ? src[1] : groundY(x, z);
      // направление
      const d = e.dir ?? "random";
      if (d === "random") V.randomDirection();
      else if (d === "up") V.set(0, 1, 0);
      else if (d === "down") V.set(0, -1, 0);
      else V.set(d[0], d[1], d[2]).normalize();
      if (e.spread) {
        const a = (e.spread * Math.PI) / 180;
        V.x += (rng() - 0.5) * 2 * Math.tan(a);
        V.z += (rng() - 0.5) * 2 * Math.tan(a);
        V.normalize();
      }
      const sp = uni(rng, e.speed ?? [0, 0]);
      this.parts.push({
        // у anchor высота уже в точке (устье трубы); offset_y эффекта — высота трубы bld_house
        x, y: base + oy + (this.eff.ambient.follow === "anchor" ? 0 : e.offset_y ?? 0), z, vx: V.x * sp, vy: V.y * sp, vz: V.z * sp, age: 0,
        life: uni(rng, e.life ?? [1, 1]), size: uni(rng, e.size ?? [1, 1]), rot: uni(rng, e.rotation ?? [0, 0]),
        spin: uni(rng, e.spin ?? [0, 0]), seed: rng(), frame0: rng(), rgb: this.baseRgb(),
      });
    }
  }

  update(dt: number, hero: { x: number; z: number }, cam: THREE.Camera, fogRgb: Vec3, active: boolean) {
    const { e } = this;
    this.t += dt;
    this.weight += ((active ? 1 : 0) - this.weight) * (1 - Math.exp(-1.2 * dt));
    if (e.swarm) {
      // тучи остаются в квадрате вокруг героя: ушедшую слишком далеко переносим на другую сторону
      const box = e.shape?.box ?? [20, 0, 20];
      for (const c of this.centers) {
        if (c.x - hero.x > box[0] / 2) c.x -= box[0];
        if (hero.x - c.x > box[0] / 2) c.x += box[0];
        if (c.z - hero.z > box[2] / 2) c.z -= box[2];
        if (hero.z - c.z > box[2] / 2) c.z += box[2];
      }
      for (const p of this.parts) {
        p.age += dt;
        const q = this.swarmPos(p, this.t);
        p.vx = (q[0] - p.x) / dt; p.vy = (q[1] - p.y) / dt; p.vz = (q[2] - p.z) / dt;
        p.x = q[0]; p.y = q[1]; p.z = q[2];
      }
    } else {
      if (active) {
        const sp = e.spawn ?? {};
        if (!this.bursted) {
          this.bursted = true;
          for (const [, n] of sp.burst ?? []) this.spawn(Math.round(n * this.density), hero);
        }
        this.acc += (sp.rate ?? 0) * this.density * dt * (this.eff.ambient.follow === "anchor" ? Math.max(1, this.anchors.length) : 1);
        const n = Math.floor(this.acc);
        this.acc -= n;
        if (n) this.spawn(n, hero);
      }
      const drag = e.drag ? Math.exp(-e.drag * dt) : 1;
      const keep: P[] = [];
      for (const p of this.parts) {
        p.age += dt;
        if (p.age >= p.life) continue;
        p.vy += ((e.buoyancy ?? 0) - (e.gravity ?? 0)) * dt;
        if (e.sway) {
          const ph = p.seed * 6.283;
          p.x += e.sway[0] * Math.sin(e.sway[1] * p.age + ph) * dt;
          p.z += e.sway[0] * Math.cos(e.sway[1] * 0.8 * p.age + ph * 1.7) * dt;
        }
        p.vx *= drag; p.vy *= drag; p.vz *= drag;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.rot += p.spin * dt;
        keep.push(p);
      }
      this.parts = keep;
    }
    // в буферы
    const cols = e.grid?.[0] ?? 1, rows = e.grid?.[1] ?? 1;
    const nframes = e.frames ?? cols * rows;
    RIGHT.setFromMatrixColumn(cam.matrixWorld, 0);
    UP.setFromMatrixColumn(cam.matrixWorld, 1);
    const flat = e.type === "ground" ? 1 : 0;
    const inten = e.intensity ?? 1;
    const fogMode = e.color?.startsWith("biome:");
    let n = 0;
    for (const p of this.parts) {
      const lt = Math.min(1, p.age / p.life);
      let f = 0;
      if (e.flipbook === "life") {
        const [a, b] = e.frame_range ?? [0, nframes - 1];
        f = a + (b - a) * lt;
      } else if (e.flipbook === "random") f = Math.floor(p.frame0 * nframes);
      else if (e.flipbook === "fps") f = (p.frame0 * nframes + p.age * (e.fps ?? 30)) % nframes;
      else if (e.flipbook === "flap") {
        const seq: number[] = [];
        for (let i = 0; i < cols; i++) seq.push(i);
        for (let i = cols - 2; i > 0; i--) seq.push(i);
        const i = Math.floor((p.age * (e.flap_hz ?? 6) + p.frame0 * 3) * seq.length) % seq.length;
        f = Math.floor(p.frame0 * rows) * cols + seq[i];
      }
      let alpha = curve(e.alpha_curve, lt) * this.weight * visibility(p.x, p.z);
      if (e.blink) {
        const ph = (this.t / (e.blink[0] * (p.period ?? 1)) + p.seed) % 1;
        const on = e.blink[1];
        const k = ph < on ? Math.min(1, ph / (on * 0.3)) * Math.min(1, Math.max(0, (on - ph) / (on * 0.4))) : 0;
        alpha *= 0.06 + 0.94 * k;
      }
      let li = inten;
      if (e.flicker) li *= 1 + e.flicker * Math.sin(this.t * 31 + p.seed * 40) * Math.sin(this.t * 17 + p.seed * 9);
      const rgb = fogMode ? fogRgb : p.rgb;
      let rot = p.rot;
      if (!flat && (e.face === "velocity" || e.stretch)) {
        const sx = p.vx * RIGHT.x + p.vy * RIGHT.y + p.vz * RIGHT.z;
        const sy = p.vx * UP.x + p.vy * UP.y + p.vz * UP.z;
        if (sx * sx + sy * sy > 1e-6) rot = Math.atan2(sy, sx) - Math.PI / 2;
      }
      const size = p.size * curve(e.size_curve, lt);
      this.iPos.setXYZ(n, p.x, flat ? groundY(p.x, p.z) + 0.08 : p.y, p.z);
      this.iData.setXYZW(n, size, rot, f, flat);
      this.iColor.setXYZW(n, Math.min(rgb[0] * li, 8), Math.min(rgb[1] * li, 8), Math.min(rgb[2] * li, 8), alpha);
      n++;
    }
    this.mesh.count = n;
    this.iPos.needsUpdate = this.iData.needsUpdate = this.iColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------- компонент

export function BiomeParticles({ index }: { index: WorldIndex }) {
  const { scene, camera } = useThree();
  const layers = useRef(new Map<string, Layer>());
  const [effects, setEffects] = useState<Record<string, Effect>>({});
  const types = useMemo(() => [...new Set(index.biomes.flatMap((b) => b.particles.map((p) => p.type)).filter((t) => !(t in FALLS)))], [index]);

  useEffect(() => {
    let alive = true;
    for (const t of types)
      loadEffect(t)
        .then((e) => alive && setEffects((s) => ({ ...s, [t]: e })))
        .catch(() => console.warn(`частицы биома: нет эффекта biome_${t}`));
    return () => {
      alive = false;
    };
  }, [types]);

  useEffect(() => {
    const map = layers.current;
    return () => {
      for (const l of map.values()) {
        scene.remove(l.mesh);
        l.dispose();
      }
      map.clear();
    };
  }, [scene]);

  const fog = useRef<Vec3>([0.3, 0.35, 0.35]);
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1);
    const me = world.players.get(world.selfId);
    const hero = { x: me ? me.x : world.self.x, z: me ? me.z : world.self.z };
    const bi = worldClient.field?.biomeAt(hero.x, hero.z) ?? -1;
    const biome = index.biomes[bi];
    const wanted = new Map((biome?.particles ?? []).map((p) => [p.type, p.density]));
    if (biome?.ambience.fog) fog.current = hexLin(biome.ambience.fog.color);
    for (const [type, eff] of Object.entries(effects)) {
      const density = wanted.get(type);
      for (const e of eff.emitters) {
        const key = `${type}:${e.name}`;
        let l = layers.current.get(key);
        if (!l && density != null) {
          l = new Layer(eff, e, Math.max(0.05, density), hero);
          layers.current.set(key, l);
          scene.add(l.mesh);
        }
        if (!l) continue;
        if (eff.ambient.follow === "anchor") {
          // дым из труб: ближайшие постройки (House: стены h, пирамида крыши 2.2 м); труба — на скате ближе к краю
          l.anchors = index.buildings
            .filter((b) => Math.hypot(b.x - hero.x, b.z - hero.z) < 30)
            .slice(0, 6)
            .map((b) => {
              const r = b.rot ?? 0, lx = b.w * 0.2, lz = -b.d * 0.12;
              const x = b.x + lx * Math.cos(r) + lz * Math.sin(r), z = b.z - lx * Math.sin(r) + lz * Math.cos(r);
              return [x, b.y + b.h + 1.7, z] as Vec3;
            });
        }
        l.update(dt, hero, camera, fog.current, density != null);
        if (density == null && l.weight < 0.01 && (l.e.swarm || l.parts.length === 0)) {
          scene.remove(l.mesh);
          l.dispose();
          layers.current.delete(key);
        }
      }
    }
  });
  return null;
}
