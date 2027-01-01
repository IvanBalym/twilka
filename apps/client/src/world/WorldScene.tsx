import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { FOG_OFFSET, shapeSdf, type Interactable, type WorldChunk, type WorldIndex, type WorldShape } from "@twilka/shared";
import { world } from "../state/world";
import { getModelParts, modelUrls } from "../scene/assets";
import { getSpruceGeometry } from "../scene/models";
import { House, InteractableView } from "../scene/Environment";
import { setGroundProvider } from "../scene/ground";
import { createTerrainMaterial, getGroundTextures } from "./groundMaterials";
import { addSight, updateSight } from "./sight";
import { useWorld, worldClient } from "./worldClient";
import { Decals } from "./Decals";
import { BiomeParticles } from "./BiomeParticles";

/**
 * Открытый мир: ландшафт чанками (LOD по расстоянию), вода, декор инстансами,
 * постройки и интерактивы из index.json, атмосфера по биому под героем.
 */
export function WorldScene() {
  const ready = useWorld((s) => s.ready);
  const chunks = useWorld((s) => s.chunks);
  const index = worldClient.index;

  useEffect(() => {
    setGroundProvider(worldClient.heightAt);
    return () => setGroundProvider(null);
  }, []);

  // подгрузка чанков вокруг героя (дешёвая проверка: работа только при смене чанка) + sight (see-through, line of sight)
  useFrame(({ camera, gl, clock }) => {
    if (!ready) return;
    const me = world.players.get(world.selfId);
    const x = me ? me.x : world.self.x;
    const z = me ? me.z : world.self.z;
    void worldClient.ensureAround(x, z);
    updateCull(camera);
    updateSight(camera, gl, x, worldClient.heightAt(x, z), z, clock.elapsedTime * 1000);
  });

  if (!ready || !index) return null;
  return (
    <>
      <Atmosphere index={index} />
      <BiomeParticles index={index} />
      {chunks.map((c) => {
        const chunk = worldClient.field!.chunks.get(c.id);
        return chunk ? <TerrainChunk key={c.id} chunk={chunk} lod={c.lod} index={index} /> : null;
      })}
      <Decals index={index} chunks={chunks} />
      <Water index={index} />
      <Suspense fallback={null}>
        {chunks.map((c) => {
          const chunk = worldClient.field!.chunks.get(c.id);
          return chunk ? <ChunkDoodads key={c.id} chunk={chunk} index={index} lod={c.lod} /> : null;
        })}
      </Suspense>
      <Placed index={index} />
    </>
  );
}

// ---------------------------------------------------------------- ландшафт

const SKIRT = 2.5;

function buildTerrainGeometry(c: WorldChunk, lod: 1 | 2, res: number, palette: number): THREE.BufferGeometry {
  const n = c.n;
  const step = lod;
  const m = Math.floor((n - 1) / step) + 1; // вершин по стороне
  const P = palette;
  const vcount = m * m + 4 * m; // + юбки
  const pos = new Float32Array(vcount * 3);
  const w0 = new Float32Array(vcount * 4);
  const w1 = new Float32Array(vcount * 4);
  const setW = (v: number, gi: number, gj: number) => {
    const base = (gj * n + gi) * P;
    let sum = 0;
    for (let k = 0; k < P; k++) sum += c.weights[base + k];
    const inv = sum > 0 ? 1 / sum : 0;
    for (let k = 0; k < Math.min(P, 8); k++) {
      const val = c.weights[base + k] * inv;
      if (k < 4) w0[v * 4 + k] = val;
      else w1[v * 4 + (k - 4)] = val;
    }
    if (sum === 0) w0[v * 4] = 1;
  };
  let v = 0;
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++) {
      const gi = i * step, gj = j * step;
      pos[v * 3] = c.x + gi * res;
      pos[v * 3 + 1] = c.heights[gj * n + gi] / 100;
      pos[v * 3 + 2] = c.z + gj * res;
      setW(v, gi, gj);
      v++;
    }
  const idx: number[] = [];
  for (let j = 0; j < m - 1; j++)
    for (let i = 0; i < m - 1; i++) {
      const a = j * m + i, b = a + 1, d = a + m, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  // юбки по четырём краям: копия края, опущенная вниз — закрывает щели между LOD
  const edges: number[][] = [
    Array.from({ length: m }, (_, i) => i), // z = min
    Array.from({ length: m }, (_, i) => (m - 1) * m + i), // z = max
    Array.from({ length: m }, (_, j) => j * m), // x = min
    Array.from({ length: m }, (_, j) => j * m + m - 1), // x = max
  ];
  for (const edge of edges) {
    const start = v;
    for (const src of edge) {
      pos[v * 3] = pos[src * 3];
      pos[v * 3 + 1] = pos[src * 3 + 1] - SKIRT;
      pos[v * 3 + 2] = pos[src * 3 + 2];
      for (let k = 0; k < 4; k++) {
        w0[v * 4 + k] = w0[src * 4 + k];
        w1[v * 4 + k] = w1[src * 4 + k];
      }
      v++;
    }
    for (let k = 0; k < edge.length - 1; k++) {
      const a = edge[k], b = edge[k + 1], sa = start + k, sb = start + k + 1;
      idx.push(a, b, sa, b, sb, sa, a, sa, b, b, sa, sb); // обе стороны — проще, чем следить за ориентацией
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aW0", new THREE.BufferAttribute(w0, 4));
  g.setAttribute("aW1", new THREE.BufferAttribute(w1, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  // нормали юбок = нормали края, чтобы не было тёмной полосы
  const nrm = g.getAttribute("normal") as THREE.BufferAttribute;
  let s = m * m;
  for (const edge of edges) for (const src of edge) nrm.setXYZ(s++, nrm.getX(src), nrm.getY(src), nrm.getZ(src));
  g.computeBoundingSphere();
  return g;
}

function TerrainChunk({ chunk, lod, index }: { chunk: WorldChunk; lod: 1 | 2; index: WorldIndex }) {
  const geometry = useMemo(() => buildTerrainGeometry(chunk, lod, index.res, chunk.palette.length), [chunk, lod, index.res]);
  const material = useMemo(() => createTerrainMaterial(getGroundTextures(index), chunk.palette), [chunk, index]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  return <mesh geometry={geometry} material={material} />;
}

// ---------------------------------------------------------------- вода

function shapeBox(shape: WorldShape, index: WorldIndex): [number, number, number, number] {
  if (typeof shape === "object") {
    if ("circle" in shape) {
      const [x, z, r] = shape.circle;
      return [x - r, z - r, x + r, z + r];
    }
    if ("rect" in shape) return shape.rect;
    const pts = "polygon" in shape ? shape.polygon : "spline" in shape ? shape.spline : null;
    if (pts) {
      const pad = "width" in shape ? shape.width : 0;
      const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
      return [Math.min(...xs) - pad, Math.min(...zs) - pad, Math.max(...xs) + pad, Math.max(...zs) + pad];
    }
  }
  return index.bounds;
}

function buildWaterGeometry(shape: WorldShape, level: number, index: WorldIndex) {
  const PAD = 3, STEP = 1;
  const [x0, z0, x1, z1] = shapeBox(shape, index);
  const pos: number[] = [];
  for (let z = z0 - PAD; z < z1 + PAD; z += STEP)
    for (let x = x0 - PAD; x < x1 + PAD; x += STEP) {
      // чуть шире фигуры: берег перекроет край, щелей не будет
      if (shapeSdf(shape, x + STEP / 2, z + STEP / 2) > 2) continue;
      pos.push(x, level, z, x, level, z + STEP, x + STEP, level, z, x + STEP, level, z, x, level, z + STEP, x + STEP, level, z + STEP);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function Water({ index }: { index: WorldIndex }) {
  const geos = useMemo(() => index.waters.map((w) => buildWaterGeometry(w.shape, w.level, index)), [index]);
  const mat = useMemo(
    () => addSight(new THREE.MeshLambertMaterial({ color: "#188598", emissive: "#08304a", transparent: true, opacity: 0.72, depthWrite: false }), false),
    [],
  );
  useFrame(({ clock }) => {
    mat.opacity = 0.6 + Math.sin(clock.elapsedTime * 0.8) * 0.03;
  });
  return (
    <>
      {geos.map((g, i) => (
        <mesh key={i} geometry={g} material={mat} renderOrder={1} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- декор

interface Inst {
  x: number;
  y: number;
  z: number;
  s: number;
  /** stretch along local X (modular cliff walls) */
  sx?: number;
  rot: number;
  /** vegetationTint биома в точке посадки (для tintable-материалов) */
  tint: string | null;
}

const spruceMat = addSight(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), true);

// ---------------------------------------------------------------- per-instance frustum culling
// One instanced mesh per (chunk, model part) is culled by three as a whole, so a chunk with a single tree on screen
// drew all its trees. Instead every part packs the instances inside the view frustum to the front of its buffer
// (count = visible) whenever the camera moved; a part with none visible is hidden (no draw call).
const cull = { frustum: new THREE.Frustum(), version: 0 };
const cullM = new THREE.Matrix4();
const lastCam = new THREE.Vector3(Infinity, 0, 0);
const lastQ = new THREE.Quaternion();
/** WorldScene calls this each frame; the frustum version changes only when the camera moved or turned */
function updateCull(camera: THREE.Camera) {
  if (camera.position.distanceToSquared(lastCam) < 0.04 && camera.quaternion.angleTo(lastQ) < 0.003) return;
  lastCam.copy(camera.position);
  lastQ.copy(camera.quaternion);
  camera.updateMatrixWorld();
  cullM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  cull.frustum.setFromProjectionMatrix(cullM);
  cull.version++;
}

function InstancedPart({ geometry, material, items }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: Inst[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const seen = useRef(-1);
  // per instance: matrix, bounding sphere (world), colour
  const data = useMemo(() => {
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const bs = geometry.boundingSphere!;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
    const tinted = !!(material.userData?.tintable && material.userData?.preset === "foliage");
    const c = new THREE.Color();
    return items.map((it) => {
      q.setFromEuler(e.set(0, it.rot, 0));
      const sc = it.s * Math.max(it.sx ?? 1, 1);
      m.compose(p.set(it.x, it.y, it.z), q, s.set(it.s * (it.sx ?? 1), it.s, it.s));
      const sphere = bs.clone().applyMatrix4(m);
      sphere.radius = Math.max(sphere.radius, bs.radius * sc);
      return { matrix: m.clone(), sphere, color: tinted ? (it.tint ? c.set(it.tint).clone() : new THREE.Color(0xffffff)) : null };
    });
  }, [items, material, geometry]);
  useEffect(() => {
    seen.current = -1; // re-pack on the next frame
  }, [data]);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh || seen.current === cull.version) return;
    seen.current = cull.version;
    let n = 0;
    for (const d of data) {
      if (!cull.frustum.intersectsSphere(d.sphere)) continue;
      mesh.setMatrixAt(n, d.matrix);
      if (d.color) mesh.setColorAt(n, d.color);
      n++;
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });
  if (!items.length) return null;
  // own culling above: three's whole-mesh test would use a stale bounding sphere
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} frustumCulled={false} />;
}

/** Декор чанка: модели из props.glb и env/*.glb; на дальних чанках (lod 2) — LOD1 моделей */
function ChunkDoodads({ chunk, index, lod }: { chunk: WorldChunk; index: WorldIndex; lod: 1 | 2 }) {
  const gltfs = useGLTF(modelUrls);
  const scenes = useMemo(() => gltfs.map((g) => g.scene), [gltfs]);
  const groups = useMemo(() => {
    const map = new Map<string, Inst[]>();
    for (const d of chunk.doodads) {
      const model = index.catalog[d.c]?.model ?? d.c;
      let arr = map.get(model);
      if (!arr) map.set(model, (arr = []));
      const bi = worldClient.field?.biomeAt(d.x, d.z) ?? -1;
      arr.push({ x: d.x, y: d.y, z: d.z, s: d.s, sx: d.sx, rot: d.r, tint: index.biomes[bi]?.vegetationTint ?? null });
    }
    return [...map.entries()];
  }, [chunk, index]);
  return (
    <>
      {groups.map(([model, items]) =>
        model === "spruce" ? (
          <InstancedPart key={model} geometry={getSpruceGeometry()} material={spruceMat} items={items} />
        ) : (
          getModelParts(scenes, model, lod === 2).map((part, i) => (
            <InstancedPart key={`${model}:${lod}:${i}`} geometry={part.geometry} material={part.material} items={items} />
          ))
        ),
      )}
    </>
  );
}

// ---------------------------------------------------------------- постройки, интерактивы, свет

function Placed({ index }: { index: WorldIndex }) {
  return (
    <>
      {index.buildings.map((b, i) => (
        <group key={i} position={[0, b.y, 0]}>
          <House b={b} />
        </group>
      ))}
      <Suspense fallback={null}>
        {index.interactables.map((it) => (
          <group key={it.id} position={[0, it.y, 0]}>
            <InteractableView it={it as unknown as Interactable} bare={(it as { body?: boolean }).body === false} />
          </group>
        ))}
      </Suspense>
      <LightPool index={index} />
    </>
  );
}

const POOL = 4; // budget: ≤ 4 point lights (docs/ROADMAP performance); every Lambert pixel loops over all of them

/**
 * A fixed pool of point lights follows the lights nearest the hero (world lights + campfires, which flicker).
 * The light count never changes, so shaders don't recompile; far lights simply aren't lit.
 */
function LightPool({ index }: { index: WorldIndex }) {
  const all = useMemo(() => {
    const fires = index.interactables.filter((i) => i.type === "campfire");
    const out = index.lights
      .filter((l) => !fires.some((f) => Math.hypot(f.x - l.x, f.z - l.z) < 1.5))
      .map((l) => ({ x: l.x, y: l.y, z: l.z, color: new THREE.Color(l.color), intensity: l.intensity, radius: l.radius, fire: !!l.flicker }));
    for (const f of fires) out.push({ x: f.x, y: ((f as { y?: number }).y ?? 0) + 1.2, z: f.z, color: new THREE.Color("#ff9a4a"), intensity: 6, radius: 9, fire: true });
    return out;
  }, [index]);
  const refs = useRef<(THREE.PointLight | null)[]>([]);
  useFrame(({ clock }) => {
    const me = world.players.get(world.selfId);
    const x = me ? me.x : world.self.x;
    const z = me ? me.z : world.self.z;
    // nearest by distance to the light's reach edge (a big lamp further away can matter more than a small one)
    const best = all
      .map((l) => ({ l, d: Math.hypot(l.x - x, l.z - z) - l.radius }))
      .sort((a, b) => a.d - b.d)
      .slice(0, POOL);
    const t = clock.elapsedTime;
    const f = 1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.06;
    for (let i = 0; i < POOL; i++) {
      const p = refs.current[i];
      if (!p) continue;
      const e = best[i];
      if (!e || e.d > 30) {
        p.intensity = 0;
        continue;
      }
      p.position.set(e.l.x, e.l.y, e.l.z);
      p.color.copy(e.l.color);
      p.distance = e.l.radius;
      p.intensity = e.l.intensity * (e.l.fire ? f : 1);
    }
  });
  return (
    <>
      {Array.from({ length: POOL }, (_, i) => (
        <pointLight key={i} ref={(el) => (refs.current[i] = el)} intensity={0} decay={1.6} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- атмосфера

const DEFAULT_SUN = "#ffffff";
const DEFAULT_HEMI = { sky: "#cfe3ff", ground: "#3a4a2a", intensity: 0.35 };

function Atmosphere({ index }: { index: WorldIndex }) {
  const { scene } = useThree();
  const amb = useRef<THREE.AmbientLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const state = useMemo(() => {
    const b = (index.biomes.find((x) => x.id === index.defaultBiome) ?? index.biomes[0])?.ambience ?? {};
    return {
      sky: new THREE.Color(b.sky ?? "#9fc5e8"),
      fog: new THREE.Fog(b.fog?.color ?? "#a9c7d8", (b.fog?.near ?? 40) + FOG_OFFSET, (b.fog?.far ?? 110) + FOG_OFFSET),
      ambient: b.ambient ?? 0.7,
      sun: b.sun ?? 1.1,
      sunColor: new THREE.Color(b.sunColor ?? DEFAULT_SUN),
      hemiSky: new THREE.Color(b.hemi?.sky ?? DEFAULT_HEMI.sky),
      hemiGround: new THREE.Color(b.hemi?.ground ?? DEFAULT_HEMI.ground),
      hemi: b.hemi?.intensity ?? DEFAULT_HEMI.intensity,
      tmp: new THREE.Color(),
    };
  }, [index]);
  useEffect(() => {
    scene.background = state.sky;
    scene.fog = state.fog;
    return () => {
      scene.background = null;
      scene.fog = null;
    };
  }, [scene, state]);
  useFrame((_, dt) => {
    const me = world.players.get(world.selfId);
    const x = me ? me.x : world.self.x, z = me ? me.z : world.self.z;
    const bi = worldClient.field?.biomeAt(x, z) ?? -1;
    const a = index.biomes[bi]?.ambience;
    if (!a) return;
    const k = 1 - Math.exp(-1.2 * dt); // плавный переход ~2 с
    if (a.sky) state.sky.lerp(state.tmp.set(a.sky), k);
    if (a.fog) {
      state.fog.color.lerp(state.tmp.set(a.fog.color), k);
      state.fog.near += (a.fog.near + FOG_OFFSET - state.fog.near) * k;
      state.fog.far += (a.fog.far + FOG_OFFSET - state.fog.far) * k;
    }
    if (a.ambient != null) state.ambient += (a.ambient - state.ambient) * k;
    if (a.sun != null) state.sun += (a.sun - state.sun) * k;
    // sun colour and sky/ground bounce: biome values or the daylight defaults (interiors set them dark)
    state.sunColor.lerp(state.tmp.set(a.sunColor ?? DEFAULT_SUN), k);
    state.hemiSky.lerp(state.tmp.set(a.hemi?.sky ?? DEFAULT_HEMI.sky), k);
    state.hemiGround.lerp(state.tmp.set(a.hemi?.ground ?? DEFAULT_HEMI.ground), k);
    state.hemi += ((a.hemi?.intensity ?? DEFAULT_HEMI.intensity) - state.hemi) * k;
    if (hemi.current) {
      hemi.current.color.copy(state.hemiSky);
      hemi.current.groundColor.copy(state.hemiGround);
      hemi.current.intensity = state.hemi;
    }
    if (amb.current) amb.current.intensity = state.ambient * 1.3;
    if (sun.current) {
      sun.current.intensity = state.sun * 1.6;
      sun.current.color.copy(state.sunColor);
      sun.current.position.set(x + 20, 40, z + 12);
      sun.current.target.position.set(x, 0, z);
      sun.current.target.updateMatrixWorld();
    }
  });
  return (
    <>
      <ambientLight ref={amb} intensity={0.9} />
      <hemisphereLight ref={hemi} args={[DEFAULT_HEMI.sky, DEFAULT_HEMI.ground, DEFAULT_HEMI.intensity]} />
      <directionalLight ref={sun} intensity={1.6} />
    </>
  );
}
