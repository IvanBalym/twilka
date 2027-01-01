import * as THREE from "three";
import { worldClient, useWorld } from "./worldClient";
import { CELL, Veil, rayBlocker } from "./veil";

/** ?nosight: both effects off (art checks: tools/shots --no-sight measures lighting without the gameplay overlay) */
const ENABLED = typeof location === "undefined" || !new URLSearchParams(location.search).has("nosight");
const XRAY_RADIUS = 2.85; // m, see-through circle around the hero (world units at the hero's depth)
const XRAY_KEEP = 0.025; // share of pixels kept at the circle centre

const maps = new Map<string, Veil>();
let veil: Veil | undefined;
let fieldRef: typeof worldClient.field = null;
let lastCount = 0;
let instant = false;
const interval = 100;
function texture(v: Veil) {
  const t = new THREE.DataTexture(v.data, v.width, v.height, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
export function visibility(x: number, z: number) {
  if (!ENABLED || !worldClient.index) return 1;
  if (!veil || worldClient.field !== fieldRef) return 0;
  const k = veil.offset(x, z);
  return k < 0 ? 0 : (veil.data[k] + (veil.data[k + 1] - veil.data[k]) * U.uSightMix.value) / 255;
}

const U = {
  uSightHero: { value: new THREE.Vector3() }, // world position (feet)
  uSightCam: { value: new THREE.Vector3() },
  uSightFwd: { value: new THREE.Vector3(0, 0, -1) },
  uSightLos: { value: null as THREE.DataTexture | null },
  uSightBounds: { value: new THREE.Vector4() },
  uSightMix: { value: 0 },
  uSightOn: { value: 0 }, // 0 until the first ray pass (no darkening while loading)
  uXrayPx: { value: new THREE.Vector2() }, // hero chest in drawing-buffer pixels
  uXrayR: { value: 0 }, // circle radius, px
};

const VERT_HEAD = "varying vec3 vSightW;";
const VERT_BODY = `
  {
    vec4 sightP = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      sightP = instanceMatrix * sightP;
    #endif
    vSightW = (modelMatrix * sightP).xyz;
  }`;
const FRAG_HEAD = `
varying vec3 vSightW;
uniform vec3 uSightHero;
uniform vec3 uSightCam;
uniform vec3 uSightFwd;
uniform sampler2D uSightLos;
uniform vec4 uSightBounds;
uniform float uSightMix;
uniform float uSightOn;
uniform vec2 uXrayPx;
uniform float uXrayR;
float sightNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;
const FRAG_XRAY = `
  if (uXrayR > 0.0) {
    float dh = dot(uSightHero + vec3(0.0, 1.0, 0.0) - uSightCam, uSightFwd);
    float df = dot(vSightW - uSightCam, uSightFwd);
    if (df < dh - 0.6) {
      float r = length(gl_FragCoord.xy - uXrayPx) / uXrayR;
      float keep = mix(${XRAY_KEEP.toFixed(2)}, 1.0, smoothstep(0.47, 1.0, r));
      keep = mix(1.0, keep, smoothstep(0.6, 1.35, dh - df));
      if (sightNoise(gl_FragCoord.xy) > keep) discard;
    }
  }`;
const FRAG_LOS = `
  if (uSightOn > 0.5) {
    vec2 uv = (vSightW.xz - uSightBounds.xy) * uSightBounds.zw;
    vec4 fogState = texture2D(uSightLos, uv);
    float visibleNow = smoothstep(0.0, 1.0, mix(fogState.r, fogState.g, uSightMix));
    float explored = mix(fogState.b, fogState.a, uSightMix);
    float value = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
    vec3 memory = mix(gl_FragColor.rgb, vec3(value), .75) * vec3(.19,.26,.39) + vec3(.012,.019,.035);
    vec3 veilColor = mix(vec3(.004,.006,.014), memory, explored);
    gl_FragColor.rgb = mix(veilColor, gl_FragColor.rgb, visibleNow);
  }`;

/**
 * Add the sight effects to a material (chains an existing onBeforeCompile).
 * xray: dissolves in the see-through circle (environment meshes, not the ground).
 */
export function addSight<M extends THREE.Material>(mat: M, xray: boolean): M {
  if (mat.userData.sight) return mat;
  mat.userData.sight = true;
  const prev = mat.onBeforeCompile;
  // three's default key is onBeforeCompile.toString(): every wrapper has the same source, so keep the old key
  const baseKey = mat.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey ? prev.toString() : mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_HEAD}`)
      .replace("#include <project_vertex>", `#include <project_vertex>${VERT_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAG_HEAD}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>${xray ? FRAG_XRAY : ""}`)
      .replace("#include <tonemapping_fragment>", `${FRAG_LOS}\n#include <tonemapping_fragment>`);
  };
  mat.customProgramCacheKey = () => `${baseKey}|sight${xray ? "x" : ""}`;
  mat.needsUpdate = true;
  return mat;
}

// ---------------------------------------------------------------- per frame

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const buf = new THREE.Vector2();
let lastX = Infinity;
let lastZ = Infinity;
let lastAt = 0;

/** Called every frame with the hero position (feet). Uniforms every frame; rays at most every 0.1 s. */
export function updateSight(camera: THREE.Camera, gl: THREE.WebGLRenderer, x: number, y: number, z: number, now: number) {
  if (!ENABLED) return; // uSightOn and uXrayR stay 0
  U.uSightHero.value.set(x, y, z);
  camera.getWorldPosition(U.uSightCam.value);
  camera.getWorldDirection(U.uSightFwd.value);

  // see-through circle: hero chest projected to drawing-buffer pixels, radius from a point XRAY_RADIUS to the right
  gl.getDrawingBufferSize(buf);
  tmp.set(x, y + 1, z).project(camera);
  const cx = (tmp.x * 0.5 + 0.5) * buf.x;
  const cy = (tmp.y * 0.5 + 0.5) * buf.y;
  U.uXrayPx.value.set(cx, cy);
  tmp2.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(XRAY_RADIUS).add(tmp.set(x, y + 1, z));
  tmp2.project(camera);
  U.uXrayR.value = Math.abs((tmp2.x * 0.5 + 0.5) * buf.x - cx);

  const field = worldClient.field, index = worldClient.index;
  if (!field || !index || !field.chunkAt(x, z)) {
    U.uSightOn.value = 0;
    return;
  }
  const changed = field !== fieldRef || !U.uSightOn.value;
  if (changed) {
    fieldRef = field;
    const id = useWorld.getState().id ?? index.name;
    veil = maps.get(id) ?? new Veil(index.bounds);
    maps.set(id, veil);
    U.uSightLos.value?.dispose();
    U.uSightLos.value = texture(veil);
    U.uSightBounds.value.set(index.bounds[0], index.bounds[1], 1 / (veil.width * CELL), 1 / (veil.height * CELL));
  }
  const elapsed = now - lastAt;
  const moved = Math.hypot(x - lastX, z - lastZ);
  const jump = changed || moved > 4 || elapsed < 0;
  U.uSightMix.value = instant ? 1 : THREE.MathUtils.smoothstep(elapsed, 0, interval);
  if (!jump && (elapsed < interval || (moved < .08 && field.chunks.size === lastCount))) return;
  veil!.cast(x, z, rayBlocker(field, y), jump);
  instant = jump;
  lastX = x;
  lastZ = z;
  lastCount = field.chunks.size;
  lastAt = now;
  U.uSightMix.value = jump ? 1 : 0;
  U.uSightOn.value = 1;
  U.uSightLos.value!.needsUpdate = true;
}
