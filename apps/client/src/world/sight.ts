import * as THREE from "three";
import { worldClient, useWorld } from "./worldClient";
import { CELL, NUDGE, WINDOW, Veil, rayFading, sightObjects } from "./veil";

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
function texture(data: Uint8Array<ArrayBuffer>, filter: THREE.MagnificationTextureFilter) {
  // a window of the world around the hero, addressed cyclically: the upload does not grow with the world
  const t = new THREE.DataTexture(data, WINDOW, WINDOW, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = filter;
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
  uSightObj: { value: null as THREE.DataTexture | null },
  uSightBounds: { value: new THREE.Vector4() },
  uSightMix: { value: 0 },
  uSightOn: { value: 0 }, // 0 until the first ray pass (no darkening while loading)
  uXrayPx: { value: new THREE.Vector2() }, // hero chest in drawing-buffer pixels
  uXrayR: { value: 0 }, // circle radius, px
};

const SAMPLERS = `
uniform sampler2D uSightLos;
uniform vec4 uSightBounds;
uniform float uSightMix;`;
/** vSightV: visibility and exploration of the whole object; z = 1 when they are valid */
const VERT_HEAD = `varying vec3 vSightW;
varying vec3 vSightV;
uniform highp sampler2D uSightObj;
uniform vec3 uSightHeroV;${SAMPLERS}
void sightAt(vec2 foot, bool always) {
  vec2 at = foot + ${NUDGE} - uSightBounds.xy;
  vec4 o = texelFetch(uSightObj, ivec2(floor(at / ${CELL.toFixed(1)})) & ${WINDOW - 1}, 0), g = textureLod(uSightLos, at * uSightBounds.zw, 0.0);
  vec2 thing = vec2(mix(o.r, o.g, uSightMix), mix(o.b, o.a, uSightMix)), ground = vec2(mix(g.r, g.g, uSightMix), mix(g.b, g.a, uSightMix));
  vSightV = vec3(max(thing, ground), always || o.a > 0.0 ? 1.0 : 0.0);
}`;
const VERT_BODY = `
  {
    vec4 sightP = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      sightP = instanceMatrix * sightP;
    #endif
    vSightW = (modelMatrix * sightP).xyz;
    vSightV = vec3(0.0);
    #ifdef USE_INSTANCING
      sightAt((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz, false);
    #endif
  }`;
/** grown plants: many objects in one mesh, each vertex knows its foot */
/** terrain: its mesh is as fine as the sight grid, so the four soft samples are taken per vertex instead of per pixel */
const VERT_GROUND = `
  {
    vec2 to = uSightHeroV.xz - vSightW.xz, p = vSightW.xz - uSightBounds.xy, a = (0.35 + 0.035 * length(to)) * vec2(0.38, 0.92), b = vec2(a.y, -a.x);
    vec4 s = 0.25 * (textureLod(uSightLos, (p + a) * uSightBounds.zw, 0.0) + textureLod(uSightLos, (p - a) * uSightBounds.zw, 0.0) + textureLod(uSightLos, (p + b) * uSightBounds.zw, 0.0) + textureLod(uSightLos, (p - b) * uSightBounds.zw, 0.0));
    vSightV = vec3(mix(s.r, s.g, uSightMix), mix(s.b, s.a, uSightMix), 1.0);
  }`;
const VERT_FOOT = "\n  sightAt(position.xz + aB * 0.001, true);";
const FRAG_HEAD = `
varying vec3 vSightW;
varying vec3 vSightV;
uniform vec3 uSightHero;
uniform vec3 uSightCam;
uniform vec3 uSightFwd;${SAMPLERS}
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
/**
 * ground: the edge of a shadow softens with the distance from the hero (penumbra, four samples).
 * walls: sampled a metre closer to the hero, so the face he looks at is lit.
 */
const FRAG_SEEN = (standing: boolean) => `
vec2 gSeen = vec2(-1.0);
/** visibility and exploration of this fragment; taken once, a material may ask for it early to skip work in the dark */
vec2 sightSeen() {
  if (gSeen.x >= 0.0) return gSeen;
  if (vSightV.z > 0.5) return gSeen = vSightV.xy;
  vec2 to = uSightHero.xz - vSightW.xz;
  float far = length(to), soft = 0.35 + 0.035 * far;
  vec2 at = vSightW.xz${standing ? " + to / max(far, 0.01) * min(far, 1.0)" : ""};
  vec2 a = soft * vec2(0.38, 0.92), b = vec2(a.y, -a.x);
  #define SIGHT_TAP(o) texture2D(uSightLos, (at + (o) - uSightBounds.xy) * uSightBounds.zw)
  vec4 s = 0.25 * (SIGHT_TAP(a) + SIGHT_TAP(-a) + SIGHT_TAP(b) + SIGHT_TAP(-b));
  return gSeen = vec2(mix(s.r, s.g, uSightMix), mix(s.b, s.a, uSightMix));
}`;
const FRAG_LOS = `
  if (uSightOn > 0.5) {
    vec2 seen = sightSeen();
    float light = smoothstep(0.02, 0.85, seen.x), value = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
    // remembered places: cold dusk with shapes still readable; unknown ones: silhouettes
    vec3 dusk = mix(gl_FragColor.rgb, vec3(value), .5) * vec3(.27,.34,.47) + vec3(.006,.010,.020);
    gl_FragColor.rgb = mix(dusk * mix(.3, 1.0, smoothstep(0.0, 0.5, seen.y)), gl_FragColor.rgb, light);
  }`;

/**
 * Add the sight effects to a material (chains an existing onBeforeCompile).
 * xray: dissolves in the see-through circle (environment meshes, not the ground).
 * feet: the geometry has aB, the offset from a vertex to the foot of its object (mm); "terrain": sight per vertex.
 */
export function addSight<M extends THREE.Material>(mat: M, xray: boolean, feet: boolean | "terrain" = false): M {
  if (mat.userData.sight) return mat;
  mat.userData.sight = true;
  const prev = mat.onBeforeCompile;
  // three's default key is onBeforeCompile.toString(): every wrapper has the same source, so keep the old key
  const baseKey = mat.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey ? prev.toString() : mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, U, { uSightHeroV: U.uSightHero });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${feet === true ? "attribute vec2 aB;\n" : ""}${VERT_HEAD}`)
      .replace("#include <project_vertex>", `#include <project_vertex>${VERT_BODY}${feet === "terrain" ? VERT_GROUND : feet ? VERT_FOOT : ""}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAG_HEAD}${FRAG_SEEN(xray)}`)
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
    U.uSightObj.value?.dispose();
    U.uSightLos.value = texture(veil.groundWindow, THREE.LinearFilter);
    U.uSightObj.value = texture(veil.objectWindow, THREE.NearestFilter);
    U.uSightBounds.value.set(index.bounds[0], index.bounds[1], 1 / (WINDOW * CELL), 1 / (WINDOW * CELL));
  }
  const elapsed = now - lastAt;
  const moved = Math.hypot(x - lastX, z - lastZ);
  const jump = changed || moved > 4 || elapsed < 0;
  U.uSightMix.value = instant ? 1 : THREE.MathUtils.smoothstep(elapsed, 0, interval);
  if (!jump && (elapsed < interval || (moved < .08 && field.chunks.size === lastCount))) return;
  const objects = [...field.chunks.values()].filter((c) => c.x < x + 32 && c.z < z + 32 && c.x + index.chunkSize > x - 32 && c.z + index.chunkSize > z - 32).map((c) => sightObjects(field, c));
  veil!.cast(x, z, rayFading(field, y), jump, objects);
  instant = jump;
  lastX = x;
  lastZ = z;
  lastCount = field.chunks.size;
  lastAt = now;
  U.uSightMix.value = jump ? 1 : 0;
  U.uSightOn.value = 1;
  veil!.fillWindows(x, z);
  U.uSightLos.value!.needsUpdate = true;
  U.uSightObj.value!.needsUpdate = true;
}
