import { visibility } from "../world/sight";
import { Suspense, useMemo, useRef, useEffect, type ReactElement } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { FOG_OFFSET, generateProps, giverMark, type Building, type Interactable, type ZoneDef, type ZoneProp } from "@twilka/shared";
import { useUi } from "../state/ui";
import { CharacterModel } from "./CharacterModel";
import { CHARACTER_SCALE } from "./assets";
import { getSpruceGeometry } from "./models";
import { worldClient } from "../world/worldClient";
import { cloneProp, getPropParts, urls } from "./assets";

/** Общие геометрии/материалы — переиспользуются, чтобы не плодить draw calls и память */
const geo = {
  trunk: new THREE.CylinderGeometry(0.12, 0.18, 1, 6),
  crown: new THREE.IcosahedronGeometry(0.9, 0),
  pine: new THREE.ConeGeometry(0.8, 2.2, 7),
  rock: new THREE.DodecahedronGeometry(0.7, 0),
  stem: new THREE.CylinderGeometry(0.05, 0.07, 0.35, 5),
  cap: new THREE.SphereGeometry(0.2, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2),
};

interface InstItem {
  x: number;
  y: number;
  z: number;
  s: number;
  sy?: number;
  rot: number;
}

function Instanced({ geometry, material, items, cull = false }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: InstItem[]; cull?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    items.forEach((it, i) => {
      e.set(0, it.rot, 0);
      q.setFromEuler(e);
      p.set(it.x, it.y, it.z);
      s.set(it.s, it.sy ?? it.s, it.s);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} frustumCulled={cull} />;
}

/** Делим инстансы на чанки по сетке, чтобы камера отсекала невидимые куски леса */
function ChunkedInstances({ geometry, material, items, chunk = 12 }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: InstItem[]; chunk?: number }) {
  const chunks = useMemo(() => {
    const map = new Map<string, InstItem[]>();
    for (const it of items) {
      const k = `${Math.floor(it.x / chunk)}:${Math.floor(it.z / chunk)}`;
      let arr = map.get(k);
      if (!arr) map.set(k, (arr = []));
      arr.push(it);
    }
    return [...map.entries()];
  }, [items, chunk]);
  return (
    <>
      {chunks.map(([k, arr]) => (
        <Instanced key={k} geometry={geometry} material={material} items={arr} cull />
      ))}
    </>
  );
}

function Props({ zone }: { zone: ZoneDef }) {
  const dark = zone.id === "dungeon";
  const mats = useMemo(
    () => ({
      trunk: new THREE.MeshLambertMaterial({ color: "#5a3d24" }),
      crown: new THREE.MeshLambertMaterial({ color: dark ? "#2a3a2a" : "#4f9a34", flatShading: true }),
      pine: new THREE.MeshLambertMaterial({ color: dark ? "#1e2a22" : "#2f6b2a", flatShading: true }),
      rock: new THREE.MeshLambertMaterial({ color: dark ? "#4a4452" : "#7d7a72", flatShading: true }),
      stem: new THREE.MeshLambertMaterial({ color: "#d8d0c0" }),
      cap: new THREE.MeshLambertMaterial({ color: "#3fd6c8", emissive: "#1fa89c", emissiveIntensity: 1.2 }),
      spruce: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    }),
    [dark],
  );
  const groups = useMemo(() => {
    const props: ZoneProp[] = generateProps(zone);
    const g = { models: new Map<string, InstItem[]>(), spruce: [] as InstItem[], trunk: [] as InstItem[], crown: [] as InstItem[], pine: [] as InstItem[], rock: [] as InstItem[], stem: [] as InstItem[], cap: [] as InstItem[] };
    for (const p of props) {
      if (p.kind === "model" && p.model) {
        const arr = g.models.get(p.model) || [];
        arr.push({ x: p.x, y: p.y ?? 0, z: p.z, s: p.s, rot: p.rot });
        g.models.set(p.model, arr);
      } else if (p.kind === "spruce") {
        g.spruce.push({ x: p.x, y: 0, z: p.z, s: p.s, rot: p.rot });
      } else if (p.kind === "tree") {
        g.trunk.push({ x: p.x, y: 0.6 * p.s, z: p.z, s: p.s, sy: 1.2 * p.s, rot: p.rot });
        g.crown.push({ x: p.x, y: 1.9 * p.s, z: p.z, s: p.s, rot: p.rot });
      } else if (p.kind === "pine") {
        g.trunk.push({ x: p.x, y: 0.4 * p.s, z: p.z, s: p.s, sy: 0.8 * p.s, rot: p.rot });
        g.pine.push({ x: p.x, y: 1.8 * p.s, z: p.z, s: p.s, rot: p.rot });
      } else if (p.kind === "rock") {
        g.rock.push({ x: p.x, y: 0.25 * p.s, z: p.z, s: p.s, sy: 0.75 * p.s, rot: p.rot });
      } else {
        g.stem.push({ x: p.x, y: 0.17 * p.s, z: p.z, s: p.s, rot: p.rot });
        g.cap.push({ x: p.x, y: 0.34 * p.s, z: p.z, s: p.s, rot: p.rot });
      }
    }
    return g;
  }, [zone]);
  return (
    <>
      <ChunkedInstances geometry={getSpruceGeometry()} material={mats.spruce} items={groups.spruce} />
      <Suspense fallback={null}>
        <PropModels groups={groups.models} />
      </Suspense>
      <Instanced geometry={geo.trunk} material={mats.trunk} items={groups.trunk} />
      <Instanced geometry={geo.crown} material={mats.crown} items={groups.crown} />
      <Instanced geometry={geo.pine} material={mats.pine} items={groups.pine} />
      <Instanced geometry={geo.rock} material={mats.rock} items={groups.rock} />
      <Instanced geometry={geo.stem} material={mats.stem} items={groups.stem} />
      <Instanced geometry={geo.cap} material={mats.cap} items={groups.cap} />
    </>
  );
}

/** Декор из props.glb: каждая часть пропа — свой InstancedMesh, разбитый на чанки */
function PropModels({ groups }: { groups: Map<string, InstItem[]> }) {
  const { scene } = useGLTF(urls.props);
  return (
    <>
      {[...groups.entries()].map(([id, items]) =>
        getPropParts(scene, id).map((part, i) => (
          <ChunkedInstances key={`${id}:${i}`} geometry={part.geometry} material={part.material} items={items} chunk={16} />
        )),
      )}
    </>
  );
}

function PropObject({ id, position, rotation = 0, scale = 1 }: { id: string; position: [number, number, number]; rotation?: number; scale?: number }) {
  const { scene } = useGLTF(urls.props);
  const obj = useMemo(() => cloneProp(scene, id), [scene, id]);
  if (!obj) return null;
  return <primitive object={obj} position={position} rotation={[0, rotation, 0]} scale={scale} />;
}

export function House({ b }: { b: Building }) {
  return (
    <group position={[b.x, 0, b.z]} rotation={[0, b.rot || 0, 0]}>
      <mesh position={[0, b.h / 2, 0]}>
        <boxGeometry args={[b.w, b.h, b.d]} />
        <meshLambertMaterial color={b.color} />
      </mesh>
      <mesh position={[0, b.h + 1.1, 0]} rotation={[0, Math.PI / 4, 0]} scale={[b.w * 0.78, 1, b.d * 0.78]}>
        <coneGeometry args={[1, 2.2, 4]} />
        <meshLambertMaterial color={b.roof || "#6b3a2a"} flatShading />
      </mesh>
      <mesh position={[0, 0.8, b.d / 2 + 0.01]}>
        <planeGeometry args={[0.9, 1.6]} />
        <meshLambertMaterial color="#3a2614" />
      </mesh>
    </group>
  );
}

function Campfire({ it }: { it: Interactable }) {
  const flame = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const f = 1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.06;
    if (flame.current) flame.current.scale.set(f, f * 1.1, f);
    if (light.current) light.current.intensity = 6 * f;
  });
  return (
    <group position={[it.x, 0, it.z]}>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} position={[0, 0.12, 0]} rotation={[0, (i * Math.PI) / 2, Math.PI / 2.4]}>
          <cylinderGeometry args={[0.08, 0.1, 1, 5]} />
          <meshLambertMaterial color="#4a2e18" />
        </mesh>
      ))}
      <mesh ref={flame} position={[0, 0.45, 0]}>
        <coneGeometry args={[0.32, 0.8, 6]} />
        <meshBasicMaterial color="#ffa733" />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[2.2, 20]} />
        <meshBasicMaterial color="#ff9a3a" transparent opacity={0.12} depthWrite={false} />
      </mesh>
      {/* open world: the fire's light comes from the LightPool (WorldScene) */}
      {!worldClient.index && <pointLight ref={light} position={[0, 1.2, 0]} color="#ff9a4a" distance={9} decay={1.6} />}
    </group>
  );
}

function Portal({ it, color }: { it: Interactable; color: string }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (ring.current) ring.current.rotation.z += dt * 0.8;
  });
  return (
    <group position={[it.x, 0, it.z]}>
      <mesh ref={ring} position={[0, 1.6, 0]}>
        <torusGeometry args={[1.3, 0.12, 6, 24]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={[0, 1.6, 0]}>
        <circleGeometry args={[1.2, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.25} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.8, 20]} />
        <meshBasicMaterial color={color} transparent opacity={0.15} depthWrite={false} />
      </mesh>
    </group>
  );
}

function CaveEntrance({ it }: { it: Interactable }) {
  return (
    <group position={[it.x, 0, it.z]}>
      {[-1.8, 1.8].map((x) => (
        <mesh key={x} position={[x, 1.3, -0.4]} scale={[1, 2, 1]}>
          <dodecahedronGeometry args={[1, 0]} />
          <meshLambertMaterial color="#5c564e" flatShading />
        </mesh>
      ))}
      <mesh position={[0, 2.9, -0.4]} scale={[2.6, 0.8, 1]}>
        <dodecahedronGeometry args={[1, 0]} />
        <meshLambertMaterial color="#544e47" flatShading />
      </mesh>
      <mesh position={[0, 1.2, -0.3]}>
        <planeGeometry args={[2.4, 2.4]} />
        <meshBasicMaterial color="#050307" />
      </mesh>
    </group>
  );
}

function Merchant({ it }: { it: Interactable }) {
  return (
    <group position={[it.x, 0, it.z]}>
      <mesh position={[0, 0.5, -0.6]}>
        <boxGeometry args={[2.2, 1, 0.9]} />
        <meshLambertMaterial color="#7a5432" />
      </mesh>
      <mesh position={[0, 2.1, -0.6]} rotation={[0.25, 0, 0]}>
        <boxGeometry args={[2.6, 0.08, 1.6]} />
        <meshLambertMaterial color="#b8433a" />
      </mesh>
      <mesh position={[0, 0.85, -1.4]}>
        <capsuleGeometry args={[0.3, 0.7, 4, 8]} />
        <meshLambertMaterial color="#3f6a4a" />
      </mesh>
      <mesh position={[0, 1.55, -1.4]}>
        <sphereGeometry args={[0.24, 10, 8]} />
        <meshLambertMaterial color="#e0b48a" />
      </mesh>
      <Suspense fallback={null}>
        <PropObject id="barrel_large" position={[-1.9, 0, -0.6]} scale={0.55} />
        <PropObject id="crates_stacked" position={[1.9, 0, -0.9]} rotation={0.4} scale={0.6} />
      </Suspense>
    </group>
  );
}

function Stash({ it }: { it: Interactable }) {
  return (
    <Suspense fallback={null}>
      <PropObject id="chest_gold" position={[it.x, 0, it.z]} scale={0.8} />
    </Suspense>
  );
}

function Altar({ it }: { it: Interactable }) {
  const orb = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (orb.current) orb.current.position.y = 1.7 + Math.sin(clock.elapsedTime * 2) * 0.12;
  });
  return (
    <group position={[it.x, 0, it.z]}>
      <mesh position={[0, 0.45, 0]}>
        <cylinderGeometry args={[0.8, 1, 0.9, 8]} />
        <meshLambertMaterial color="#6d6878" flatShading />
      </mesh>
      <mesh ref={orb} position={[0, 1.7, 0]}>
        <octahedronGeometry args={[0.35, 0]} />
        <meshBasicMaterial color="#b07aff" />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.3, 1.6, 24]} />
        <meshBasicMaterial color="#b07aff" transparent opacity={0.4} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** NPC с квестами: модель персонажа и значок «!» / «?» над головой */
function Npc({ it }: { it: Interactable }) {
  const ch = useUi((s) => s.character);
  const mark = ch ? giverMark(it.id, ch.quests, { level: ch.form.level, form: ch.form.type }) : null;
  const sign = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (sign.current) sign.current.position.y = 2.9 + Math.sin(clock.elapsedTime * 2.5) * 0.08;
  });
  return (
    <group position={[it.x, 0, it.z]} rotation={[0, Math.PI, 0]}>
      <Suspense fallback={null}>
        <CharacterModel model={it.model || "Ranger"} scale={CHARACTER_SCALE} select={() => ({ clip: "Idle_A", key: "idle" })} />
      </Suspense>
      {mark && (
        <group ref={sign} position={[0, 2.9, 0]}>
          <Html center zIndexRange={[6, 0]} style={{ pointerEvents: "none" }}>
            <div className={`npc-mark${mark === "?" ? " npc-mark--ready" : ""}`}>{mark}</div>
          </Html>
        </group>
      )}
    </group>
  );
}

/** bare: the world recipe placed a real model here (`"body": false`) — keep the label, skip the placeholder body */
export function InteractableView({ it, bare = false }: { it: Interactable; bare?: boolean }) {
  const root = useRef<THREE.Group>(null);
  const label = useRef<HTMLDivElement>(null);
  useFrame(() => {
    const light = visibility(it.x, it.z);
    if (root.current) root.current.visible = light > .25;
    if (label.current) label.current.style.opacity = String(THREE.MathUtils.smoothstep(light, .32, .8));
  });
  let body: ReactElement | null = null;
  if (!bare) switch (it.type) {
    case "campfire":
      body = <Campfire it={it} />;
      break;
    case "portal":
      body = <Portal it={it} color="#58c6ff" />;
      break;
    case "dungeon_entrance":
      body = <CaveEntrance it={it} />;
      break;
    case "merchant":
      body = <Merchant it={it} />;
      break;
    case "stash":
      body = <Stash it={it} />;
      break;
    case "altar":
      body = <Altar it={it} />;
      break;
    case "npc":
      body = <Npc it={it} />;
      break;
  }
  return (
    <>
      <group ref={root}>{body}</group>
      <Html position={[it.x, it.type === "portal" ? 3.3 : it.type === "npc" ? 2.35 : 2.6, it.z]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
        <div ref={label} className="world-label">{it.name}</div>
      </Html>
    </>
  );
}

export function Environment({ zone }: { zone: ZoneDef }) {
  const fog = zone.fog;
  return (
    <>
      <color attach="background" args={[zone.sky]} />
      {fog && <fog attach="fog" args={[fog.color, fog.near + FOG_OFFSET, fog.far + FOG_OFFSET]} />}
      <ambientLight intensity={zone.ambient} />
      <hemisphereLight args={["#ffffff", zone.ground, zone.ambient * 0.5]} />
      <directionalLight position={[12, 20, 8]} intensity={zone.sun} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[zone.width + 30, zone.depth + 30]} />
        <meshLambertMaterial color={zone.ground} />
      </mesh>
      {(zone.props.clearings || []).map((c, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[c.x, 0.01, c.z]}>
          <circleGeometry args={[c.r * 0.75, 18]} />
          <meshLambertMaterial color={zone.groundAlt || zone.ground} transparent opacity={0.55} depthWrite={false} />
        </mesh>
      ))}

      <Props zone={zone} />
      {(zone.buildings || []).map((b, i) => (
        <House key={i} b={b} />
      ))}
      {zone.interactables.map((it) => (
        <InteractableView key={it.id} it={it} />
      ))}
    </>
  );
}
