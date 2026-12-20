import * as THREE from "three";
import { shapeSdf } from "@twilka/shared";
import { worldClient } from "./worldClient";

/**
 * Hero sight, two effects shared by the world materials (docs/SIGHT.md):
 *
 * - **See-through**: environment meshes between the camera and the hero dissolve (screen-door dither) inside a
 *   soft circle around the hero, so the hero is never lost behind a roof, a crown or a cliff.
 * - **Line of sight**: rays from the hero over the nav grid; ground and environment behind an obstacle (or past
 *   the sight range) are darkened, so obstacles cast "sight shadows" away from the hero.
 *
 * One set of uniforms (objects shared by every patched program) is updated once per frame by updateSight().
 */

export const SIGHT_RANGE = 26; // m, sight radius; beyond it the world is in sight shadow
const RAYS = 360;
const STEP = 0.5; // m along a ray
const START = 0.7; // m: the hero's own cell never blocks
const DROP = 2.0; // m: a blocked cell this far below the eye (cliff edge seen from above) doesn't block
const SHADOW = 0.42; // brightness in sight shadow
const XRAY_RADIUS = 2.4; // m, see-through circle around the hero (world units at the hero's depth)
const XRAY_KEEP = 0.12; // share of pixels kept at the circle centre

const losData = new Uint8Array(RAYS * 4);
const losTex = new THREE.DataTexture(losData, RAYS, 1, THREE.RGBAFormat);
losTex.wrapS = THREE.RepeatWrapping;
losTex.magFilter = THREE.LinearFilter;
losTex.minFilter = THREE.LinearFilter;
losTex.needsUpdate = true;

const U = {
  uSightHero: { value: new THREE.Vector3() }, // world position (feet)
  uSightCam: { value: new THREE.Vector3() },
  uSightFwd: { value: new THREE.Vector3(0, 0, -1) },
  uSightLos: { value: losTex },
  uSightRange: { value: SIGHT_RANGE },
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
uniform float uSightRange;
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
      float keep = mix(${XRAY_KEEP.toFixed(2)}, 1.0, smoothstep(0.55, 1.0, r));
      if (sightNoise(gl_FragCoord.xy) > keep) discard;
    }
  }`;
const FRAG_LOS = `
  if (uSightOn > 0.5) {
    vec2 sd = vSightW.xz - uSightHero.xz;
    float sl = length(sd);
    float sa = atan(sd.y, sd.x) / 6.2831853 + 0.5;
    float reach = texture2D(uSightLos, vec2(sa, 0.5)).r * uSightRange;
    float shade = max(smoothstep(reach + 0.6, reach + 2.2, sl), smoothstep(uSightRange - 3.0, uSightRange, sl));
    gl_FragColor.rgb *= mix(1.0, ${SHADOW.toFixed(2)}, shade);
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

  // re-cast at most 10×/s while walking, 4×/s standing (mobs don't block, the world is static)
  const moved = Math.hypot(x - lastX, z - lastZ) > 0.2;
  if (now - lastAt < (moved ? 100 : 250)) return;
  if (castRays(x, y, z)) {
    lastX = x;
    lastZ = z;
    lastAt = now;
    U.uSightOn.value = 1;
  }
}

/** Fill the ray texture: R = free distance / range per angle (angle 0 → atan2 = −π, as the shader reads it). */
function castRays(x: number, y: number, z: number): boolean {
  const field = worldClient.field;
  const index = worldClient.index;
  if (!field || !index || !field.chunkAt(x, z)) return false;
  const waters = index.waters ?? [];
  const blocks = (px: number, pz: number) => {
    if (field.navAt(px, pz) !== 0) return false;
    const h = field.heightAt(px, pz);
    if (h < y - DROP) return false; // looking down over an edge
    for (const w of waters) if (h < w.level && shapeSdf(w.shape, px, pz) < 0) return false; // open water
    return true;
  };
  for (let i = 0; i < RAYS; i++) {
    const a = ((i + 0.5) / RAYS - 0.5) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let d = START;
    for (; d < SIGHT_RANGE; d += STEP) if (blocks(x + dx * d, z + dz * d)) break;
    losData[i * 4] = Math.min(255, Math.round((Math.min(d, SIGHT_RANGE) / SIGHT_RANGE) * 255));
  }
  losTex.needsUpdate = true;
  return true;
}
