import * as THREE from "three";
import { addSight } from "./sight";
import type { WorldIndex } from "@twilka/shared";
import { urls } from "../scene/assets";

/**
 * Текстуры земли → один DataArrayTexture 256², слой на материал. Сначала слой рисуется процедурно
 * (128², растянут), затем, если у материала есть texture, подгружается настоящий albedo
 * assets/models/ground/<id>.png (twilka-assets, build_assets.py --env) и заменяет слой.
 */
const SIZE = 128;
const LAYER = 256;

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.replace("#", ""), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Рисуем с «заворотом» краёв, чтобы текстура тайлилась без швов */
function wrapDraw(ctx: CanvasRenderingContext2D, draw: (ox: number, oy: number) => void) {
  for (const ox of [-SIZE, 0, SIZE]) for (const oy of [-SIZE, 0, SIZE]) draw(ox, oy);
}

/** Процедурный слой, растянутый до LAYER */
function paintLayer(def: WorldIndex["materials"][string], seed: number): Uint8ClampedArray {
  const src = document.createElement("canvas");
  src.width = src.height = SIZE;
  src.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(paint(def, seed)), SIZE, SIZE), 0, 0);
  const cv = document.createElement("canvas");
  cv.width = cv.height = LAYER;
  const ctx = cv.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(src, 0, 0, LAYER, LAYER);
  return ctx.getImageData(0, 0, LAYER, LAYER).data;
}

function loadPixels(url: string): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const cv = document.createElement("canvas");
      cv.width = cv.height = LAYER;
      const ctx = cv.getContext("2d")!;
      ctx.drawImage(img, 0, 0, LAYER, LAYER);
      resolve(ctx.getImageData(0, 0, LAYER, LAYER).data);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Настоящая текстура материала → слой массива (асинхронно; до загрузки виден процедурный слой).
 *  RGB — albedo <id>.png, A — высота <id>_h.png (ORM.B) для смешивания по высоте; без неё A = 0.5.
 *  Height comes as its own opaque PNG: alpha in one PNG would be premultiplied by the canvas. */
function loadLayer(id: string, layer: number, data: Uint8Array, tex: THREE.DataArrayTexture) {
  void Promise.all([loadPixels(urls.ground(id)), loadPixels(urls.ground(`${id}_h`))]).then(([alb, hgt]) => {
    if (!alb) return;
    const off = layer * LAYER * LAYER * 4;
    for (let p = 0; p < LAYER * LAYER; p++) {
      data[off + p * 4] = alb[p * 4];
      data[off + p * 4 + 1] = alb[p * 4 + 1];
      data[off + p * 4 + 2] = alb[p * 4 + 2];
      data[off + p * 4 + 3] = hgt ? hgt[p * 4] : 128;
    }
    tex.needsUpdate = true;
  });
}

function paint(def: WorldIndex["materials"][string], seed: number): Uint8ClampedArray {
  const cv = document.createElement("canvas");
  cv.width = cv.height = SIZE;
  const ctx = cv.getContext("2d")!;
  const { base, accent, dark, pattern } = def.procedural;
  const r = rng(seed * 7919 + 13);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const blot = (color: string, count: number, rMin: number, rMax: number, alpha: number) => {
    ctx.fillStyle = color;
    for (let i = 0; i < count; i++) {
      const x = r() * SIZE, y = r() * SIZE, rad = rMin + r() * (rMax - rMin);
      ctx.globalAlpha = alpha * (0.5 + r() * 0.5);
      wrapDraw(ctx, (ox, oy) => {
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, rad, rad * (0.6 + r() * 0.6), r() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  };
  const strokes = (color: string, count: number, len: number, width: number, alpha: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    for (let i = 0; i < count; i++) {
      const x = r() * SIZE, y = r() * SIZE;
      const a = -Math.PI / 2 + (r() - 0.5) * 1.2;
      const l = len * (0.5 + r());
      ctx.globalAlpha = alpha * (0.5 + r() * 0.5);
      wrapDraw(ctx, (ox, oy) => {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
        ctx.stroke();
      });
    }
  };
  // общая «пятнистость»
  blot(dark, 14, 10, 26, 0.18);
  blot(accent, 14, 8, 22, 0.15);
  switch (pattern) {
    case "grass":
    case "moss":
      strokes(accent, 260, 4, 1.4, 0.55);
      strokes(dark, 180, 3, 1.2, 0.45);
      break;
    case "litter":
      strokes(accent, 220, 3, 1, 0.6);
      strokes(dark, 160, 3, 1, 0.5);
      blot("#3d5a2a", 20, 2, 4, 0.3);
      break;
    case "dirt":
    case "road":
    case "mud":
      blot(dark, 90, 1, 3, 0.45);
      blot(accent, 70, 1, 2.5, 0.4);
      if (pattern === "road") blot("#a59478", 40, 1, 2, 0.5);
      break;
    case "sand":
      blot(accent, 200, 0.6, 1.4, 0.45);
      blot(dark, 120, 0.6, 1.2, 0.3);
      break;
    case "gravel":
      blot(accent, 160, 1.2, 3, 0.7);
      blot(dark, 140, 1, 2.5, 0.6);
      break;
    case "rock":
      blot(dark, 30, 6, 14, 0.35);
      blot(accent, 30, 5, 12, 0.3);
      strokes(dark, 25, 14, 1.2, 0.5);
      break;
    case "tiles": {
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2;
      for (let i = 0; i <= 4; i++) {
        ctx.beginPath();
        ctx.moveTo(0, (i * SIZE) / 4);
        ctx.lineTo(SIZE, (i * SIZE) / 4);
        ctx.stroke();
        for (let j = 0; j < 4; j++) {
          const x = ((j + (i % 2) * 0.5) * SIZE) / 4;
          ctx.beginPath();
          ctx.moveTo(x, (i * SIZE) / 4);
          ctx.lineTo(x, ((i + 1) * SIZE) / 4);
          ctx.stroke();
        }
      }
      blot(accent, 40, 2, 5, 0.25);
      break;
    }
    default:
      blot(accent, 80, 1, 3, 0.4);
  }
  ctx.globalAlpha = 1;
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

export interface GroundTextures {
  texture: THREE.DataArrayTexture;
  layer: Record<string, number>;
  scale: Record<string, number>;
}

let cached: { key: string; value: GroundTextures } | null = null;

export function getGroundTextures(index: WorldIndex): GroundTextures {
  const ids = Object.keys(index.materials);
  const key = ids.join(",");
  if (cached?.key === key) return cached.value;
  const data = new Uint8Array(LAYER * LAYER * 4 * ids.length);
  ids.forEach((id, i) => data.set(paintLayer(index.materials[id], i + 1), i * LAYER * LAYER * 4));
  for (let p = 3; p < data.length; p += 4) data[p] = 128; // procedural layers: neutral height 0.5
  const tex = new THREE.DataArrayTexture(data, LAYER, LAYER, ids.length);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  const value: GroundTextures = {
    texture: tex,
    layer: Object.fromEntries(ids.map((id, i) => [id, i])),
    scale: Object.fromEntries(ids.map((id) => [id, index.materials[id].procedural.scale ?? 0.4])),
  };
  cached = { key, value };
  ids.forEach((id, i) => {
    if (index.materials[id].texture) loadLayer(id, i, data, tex);
  });
  return value;
}

/** Lambert с подменой цвета на смесь до 8 материалов (веса — атрибуты вершин) */
export function createTerrainMaterial(tex: GroundTextures, palette: string[]): THREE.MeshLambertMaterial {
  const layers = new Array(8).fill(0);
  const scales = new Array(8).fill(0.4);
  palette.forEach((id, i) => {
    layers[i] = tex.layer[id] ?? 0;
    scales[i] = tex.scale[id] ?? 0.4;
  });
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMats = { value: tex.texture };
    shader.uniforms.uLayer = { value: layers };
    shader.uniforms.uScale = { value: scales };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 aW0;\nattribute vec4 aW1;\nvarying vec4 vW0;\nvarying vec4 vW1;\nvarying vec2 vXZ;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvW0 = aW0;\nvW1 = aW1;\nvXZ = (modelMatrix * vec4(position, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform highp sampler2DArray uMats;\nuniform float uLayer[8];\nuniform float uScale[8];\nvarying vec4 vW0;\nvarying vec4 vW1;\nvarying vec2 vXZ;",
      )
      .replace(
        "#include <map_fragment>",
        `
        float ws[8];
        ws[0] = vW0.x; ws[1] = vW0.y; ws[2] = vW0.z; ws[3] = vW0.w;
        ws[4] = vW1.x; ws[5] = vW1.y; ws[6] = vW1.z; ws[7] = vW1.w;
        // height blend (twilka-assets preview_world_ground.py): a = w + HB·h, w' = max(a − max(a) + DEPTH, 0)
        // — stones and clods stick out of the neighbour material instead of fading through it
        // Low-frequency variation in world coordinates stays continuous at chunk boundaries.
        vec2 brush = vXZ + 0.32 * sin(vXZ.yx * 0.87 + vXZ * 0.31);
        vec4 smp[8];
        float a[8];
        float amax = -1.0;
        for (int i = 0; i < 8; i++) {
          a[i] = -1.0;
          if (ws[i] > 0.004) {
            smp[i] = texture(uMats, vec3(brush * uScale[i], uLayer[i]));
            a[i] = ws[i] + 0.6 * smp[i].a;
            amax = max(amax, a[i]);
          }
        }
        vec3 splat = vec3(0.0);
        float wsum = 0.0;
        for (int i = 0; i < 8; i++) {
          if (a[i] > -0.5) {
            float w = max(a[i] - amax + 0.25, 0.0);
            splat += w * smp[i].rgb;
            wsum += w;
          }
        }
        float patchLight = sin(vXZ.x * .73 + vXZ.y * .18) * sin(vXZ.y * .58 - vXZ.x * .12);
        vec3 earth = splat / max(wsum, .001);
        float brokenLight = sin(brush.x * 1.63 + sin(brush.y*1.8)) * cos(brush.y * 1.37 + sin(brush.x));
        vec3 shade = mix(vec3(.56,.72,.96),vec3(1.24,1.06,.86),smoothstep(-.78,.84,patchLight+.31*brokenLight));
        float leaf = smoothstep(.0,.14,earth.g - earth.r);
        earth = mix(earth,earth * vec3(.77,.85,1.14) + vec3(.001,.006,.012),leaf);
        diffuseColor.rgb *= shade * earth;
        `,
      );
  };
  mat.customProgramCacheKey = () => "twilka-terrain-splat";
  // у каждого чанка свои слои — uniform-ы надо обновлять при смене материала
  (mat as unknown as { userData: { layers: number[]; scales: number[] } }).userData = { layers, scales };
  return addSight(mat, false);
}
