import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FORMS, MOBS, ZONES, generateProps, getObstacles, type FormType, type Gender } from "@twilka/shared";

/**
 * Модели лежат в apps/client/public/assets/models (собираются tools/assets/build_assets.py):
 * Nightfall figures and weapons, KayKit rigs, animations and legacy props; env/<группа>.glb и ground/<материал>.png — наше
 * окружение из twilka-assets (build_assets.py --env).
 * VITE_ASSETS_URL позволяет отдавать их с CDN/отдельного репозитория без пересборки клиента.
 */
import { addSight } from "../world/sight";
export const ASSETS_URL = ((import.meta.env.VITE_ASSETS_URL as string | undefined) || "/assets/models").replace(/\/$/, "");
const VERSION = "ember-crown-1";
export const mantleTime = { value: 0 };

/** Группы окружения (build_assets.py → ENV_GROUPS) */
export const ENV_GROUPS = ["veg", "rock", "cliff", "cave", "bld", "prop"] as const;

export const urls = {
  character: (id: string) => `${ASSETS_URL}/characters/${id}.glb?${VERSION}`,
  anims: `${ASSETS_URL}/anims/rig_medium.glb?${VERSION}`,
  props: `${ASSETS_URL}/props/props.glb?${VERSION}`,
  env: (group: string) => `${ASSETS_URL}/env/${group}.glb?${VERSION}`,
  ground: (material: string) => `${ASSETS_URL}/ground/${material}.png?${VERSION}`,
  /** any file under assets/models (decal/<id>.png …) */
  file: (rel: string) => `${ASSETS_URL}/${rel}?${VERSION}`,
};

/** props.glb и все env/*.glb — для поиска модели декора по id */
export const modelUrls = [urls.props, ...ENV_GROUPS.map((g) => urls.env(g))];

export const CHARACTER_SCALE = 1.03;

export function playerModelId(form: FormType, gender: Gender): string {
  const f = FORMS[form];
  if (!f) return "Ranger";
  return gender === "FEMALE" && f.modelFemale ? f.modelFemale : f.model;
}

/** Все модели, которые могут понадобиться — грузим заранее, пока игрок на стартовом экране */
export function preloadAssets() {
  const ids = new Set<string>();
  for (const f of Object.values(FORMS)) {
    ids.add(f.model);
    if (f.modelFemale) ids.add(f.modelFemale);
  }
  for (const m of Object.values(MOBS)) ids.add(m.model);
  for (const id of ids) useGLTF.preload(urls.character(id));
  useGLTF.preload(urls.anims);
  useGLTF.preload(urls.props);
  for (const g of ENV_GROUPS) useGLTF.preload(urls.env(g));
}

/** Декор и коллизии всех зон считаем в простое, чтобы переход через портал не ждал генерации */
export function warmupZones() {
  const zones = Object.values(ZONES);
  const step = () => {
    const z = zones.shift();
    if (!z) return;
    generateProps(z);
    getObstacles(z);
    schedule(step);
  };
  const schedule = (fn: () => void) =>
    "requestIdleCallback" in window
      ? (window as unknown as { requestIdleCallback: (f: () => void) => void }).requestIdleCallback(fn)
      : setTimeout(fn, 50);
  schedule(step);
}

const prepared = new WeakMap<THREE.Object3D, THREE.Object3D>();

/**
 * Подготовка модели один раз на файл:
 *  - Standard → Lambert (дешевле на мобильных)
 *  - куски скинned-меша с одним материалом склеиваем в один (меньше draw calls)
 */
export function prepareCharacter(scene: THREE.Object3D): THREE.Object3D {
  const done = prepared.get(scene);
  if (done) return done;

  const lambertCache = new Map<string, THREE.Material>();
  const toLambert = (m: THREE.Material) => {
    const src = m as THREE.MeshStandardMaterial;
    let out = lambertCache.get(src.uuid);
    if (!out) {
      out = new THREE.MeshLambertMaterial({
        map: src.map ?? null,
        color: src.color?.clone() ?? new THREE.Color(0xffffff),
        emissive: src.emissive?.clone() ?? new THREE.Color(0),
        emissiveMap: src.emissiveMap ?? null,
        emissiveIntensity: src.emissiveIntensity ?? 1,
        transparent: src.transparent,
        alphaTest: src.alphaTest,
        side: src.side,
      });
      out.name = src.name;
      lambertCache.set(src.uuid, out);
    }
    return out;
  };

  const skinned: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(toLambert) : toLambert(mesh.material);
    if (!Array.isArray(mesh.material) && mesh.geometry.hasAttribute("color")) {
      mesh.material.vertexColors = true;
      // A cool contour keeps silhouettes visible beneath the tree canopy.
      mesh.material.onBeforeCompile = (shader) => {
        shader.uniforms.mantleTime = mantleTime;
        shader.vertexShader = 'uniform float mantleTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          float hem = (1.0-smoothstep(.15,1.06,position.y)) * (1.0-smoothstep(-.33,-.27,position.z));
          float wind = mantleTime * 3.2 + position.y * 4.3 + position.x * 2.0;
          transformed.z += hem * (.045*sin(wind) - .04);
          transformed.x += hem * .034*cos(wind*.73);
        `);
        shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
          float rim = 1.0 - max(dot(normalize(vViewPosition), normal), 0.0);
          vec3 edge = mix(vec3(.032,.135,.21),vec3(.64,.33,.09),smoothstep(-.7,.65,normal.x));
          float gleam = pow(max(0., dot(normal,normalize(vec3(-.45,.62,.65)))),14.);
          outgoingLight += edge * rim * rim * rim + diffuseColor.rgb * .34;
          outgoingLight += gleam * vec3(.52,.39,.22) * smoothstep(.08,.65,diffuseColor.r);
          #include <opaque_fragment>
        `);
      };
    }
    mesh.frustumCulled = false;
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh);
  });

  // Склейка: только если все куски на одном скелете, с одинаковой bindMatrix и без своих трансформов
  const groups = new Map<THREE.Material, THREE.SkinnedMesh[]>();
  for (const sm of skinned) {
    if (Array.isArray(sm.material)) continue;
    const arr = groups.get(sm.material) || [];
    arr.push(sm);
    groups.set(sm.material, arr);
  }
  for (const [material, parts] of groups) {
    if (parts.length < 2) continue;
    const first = parts[0];
    const same = parts.every(
      (p) =>
        p.skeleton === first.skeleton &&
        p.parent === first.parent &&
        p.bindMatrix.equals(first.bindMatrix) &&
        p.matrix.equals(first.matrix),
    );
    if (!same) continue;
    const merged = mergeGeometries(parts.map((p) => p.geometry));
    if (!merged) continue;
    const mesh = new THREE.SkinnedMesh(merged, material);
    mesh.name = `${first.name}_merged`;
    mesh.position.copy(first.position);
    mesh.quaternion.copy(first.quaternion);
    mesh.scale.copy(first.scale);
    mesh.frustumCulled = false;
    first.parent!.add(mesh);
    mesh.bind(first.skeleton, first.bindMatrix);
    for (const p of parts) p.removeFromParent();
  }
  prepared.set(scene, scene);
  return scene;
}

/** Части пропа из props.glb, запечённые в локальные координаты корня пропа (для InstancedMesh) */
export interface PropPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}
const partsCache = new Map<string, PropPart[]>();
// Named materials are shared by the near models and their LODs.
const finishes: Record<string, string> = {
  bld_iron: "#526180", bld_bronze: "#ce8844", bld_banner: "#b12b48", bld_cloth: "#3157a1",
  bld_timber: "#74442e", bld_planks: "#a16a43", bld_log: "#79523b", bld_slate: "#425891",
  bld_masonry: "#8491ab", bld_ruin: "#7a7793", bld_plaster: "#c6aa86", bld_thatch: "#b27b42",
  rock_stone: "#717e99", cliff_stone: "#697893", cave_cliff: "#655e81", ruin_rubble: "#756886",
  veg_bark: "#724938", bld_mush_cap: "#c8453e", bld_bone: "#d9c798", ice_chunk: "#6ec9d4",
};
const lambertByUuid = new Map<string, THREE.Material>();

/** Standard → Lambert; vertexColors — если у геометрии есть COLOR_0 (у моделей twilka-assets это запечённый
 *  AO, градиент листвы, темнота тоннелей) */
export function toLambert(m: THREE.Material, vertexColors = false): THREE.Material {
  const key = vertexColors ? m.uuid + ":vc" : m.uuid;
  let out = lambertByUuid.get(key);
  if (!out) {
    const src = m as THREE.MeshStandardMaterial;
    out = new THREE.MeshLambertMaterial({
      map: src.map ?? null,
      color: src.color?.clone() ?? new THREE.Color(0xffffff),
      emissive: src.emissive?.clone() ?? new THREE.Color(0),
      emissiveMap: src.emissiveMap ?? null,
      transparent: src.transparent,
      alphaTest: src.alphaTest,
      side: src.side,
      vertexColors,
    });
    out.userData = { ...src.userData };   // extras glTF: tintable (листва красится цветом биома)
    const surface = out as THREE.MeshLambertMaterial;
    const paint = finishes[src.name];
    if (paint) surface.color.set(paint);
    if (src.userData.preset === "foliage") {
      // Lift shaded spruce tiers without washing out the meadow grass.
      surface.emissive.set("#0b211f");
    }
    applyModelTexture(surface);
    addSight(out, true);
    lambertByUuid.set(key, out);
  }
  return out;
}

// ---------------------------------------------------------------- model textures (extras.tiling / triplanar)

const texLoader = new THREE.TextureLoader();
const modelTex = new Map<string, THREE.Texture>();
/** Detail map from twilka-assets `world_export.py -- modeltex`: mean 0.5 per channel, applied as albedo × 2 × texel,
 *  so baseColorFactor stays the average colour. */
function getModelTex(id: string) {
  let t = modelTex.get(id);
  if (!t) {
    t = texLoader.load(urls.file(`modeltex/${id}.png`));
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.flipY = false; // glTF UV convention
    t.anisotropy = 4;
    modelTex.set(id, t);
  }
  return t;
}

/**
 * extras.tiling "<dir>/<id>": texture on the model UVs (UV in tiles).
 * extras.triplanar "<id>": world-space projection, 1 / tile_m repeats per metre (works with instancing and stretch).
 */
function applyModelTexture(m: THREE.MeshLambertMaterial) {
  const ud = m.userData as { tiling?: string; triplanar?: string; tile_m?: number };
  if (ud.tiling && !m.map) {
    m.map = getModelTex(ud.tiling.split("/").pop()!);
    m.color.multiplyScalar(2);
    return;
  }
  if (!ud.triplanar) return;
  const tex = getModelTex(ud.triplanar);
  const scale = 1 / (ud.tile_m ?? 4);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.tpMap = { value: tex };
    shader.uniforms.tpScale = { value: scale };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTpPos;\nvarying vec3 vTpN;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 tpP = vec4(transformed, 1.0);
        vec3 tpN = objectNormal;
        #ifdef USE_INSTANCING
          tpP = instanceMatrix * tpP;
          tpN = mat3(instanceMatrix) * tpN;
        #endif
        vTpPos = (modelMatrix * tpP).xyz;
        vTpN = normalize(mat3(modelMatrix) * tpN);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D tpMap;\nuniform float tpScale;\nvarying vec3 vTpPos;\nvarying vec3 vTpN;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 tpW = pow(abs(normalize(vTpN)), vec3(4.0));
        tpW /= tpW.x + tpW.y + tpW.z;
        vec3 tpC = texture2D(tpMap, vTpPos.zy * tpScale).rgb * tpW.x
                 + texture2D(tpMap, vTpPos.xz * tpScale).rgb * tpW.y
                 + texture2D(tpMap, vTpPos.xy * tpScale).rgb * tpW.z;
        diffuseColor.rgb *= tpC * 2.0;`,
      );
  };
  m.customProgramCacheKey = () => "twilka-triplanar";
}

/** Части модели декора: ищем prop_<id> (или prop_<id>__lod1) по всем файлам моделей.
 *  lod1 — если у модели нет LOD1, берётся LOD0. */
export function getModelParts(scenes: THREE.Object3D[], id: string, lod1 = false): PropPart[] {
  if (lod1) {
    const key = `${id}__lod1`;
    const cached = partsCache.get(key);
    if (cached) return cached;
    for (const sc of scenes) if (sc.getObjectByName(`prop_${key}`)) return getPropParts(sc, key);
    partsCache.set(key, getModelParts(scenes, id));
    return partsCache.get(key)!;
  }
  const cached = partsCache.get(id);
  if (cached) return cached;
  for (const sc of scenes) if (sc.getObjectByName(`prop_${id}`)) return getPropParts(sc, id);
  return [];
}

export function getPropParts(propsScene: THREE.Object3D, id: string): PropPart[] {
  const cached = partsCache.get(id);
  if (cached) return cached;
  const root = propsScene.getObjectByName(`prop_${id}`);
  const parts: PropPart[] = [];
  if (root) {
    root.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const rel = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
      const g = mesh.geometry.clone().applyMatrix4(rel);
      if (id.startsWith("veg_spruce") && mesh.material.userData.preset === "foliage") {
        // Paint each tier once in model space, shared by all instances and both LODs.
        const pos = g.getAttribute("position");
        const col = g.getAttribute("color");
        if (col) {
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
            const tips = 0.5 + 0.5 * Math.cos(5 * y + 2.8 * Math.hypot(x, z));
            const light = 0.86 + 0.52 * tips;
            col.setXYZ(i, Math.min(1, col.getX(i) * light + 0.09),
              Math.min(1, col.getY(i) * light + 0.13), Math.min(1, col.getZ(i) * light + 0.12));
          }
        }
      }
      g.computeBoundingSphere();
      parts.push({ geometry: g, material: toLambert(mesh.material, !!g.getAttribute("color")) });
    });
  }
  partsCache.set(id, parts);
  return parts;
}

/** Клон пропа как обычного объекта (лут на земле, сундук и т.п.) */
export function cloneProp(propsScene: THREE.Object3D, id: string): THREE.Object3D | null {
  const parts = getPropParts(propsScene, id);
  if (!parts.length) return null;
  const g = new THREE.Group();
  for (const p of parts) g.add(new THREE.Mesh(p.geometry, p.material));
  return g;
}
