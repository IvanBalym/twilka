import { SpellBatch } from "./SpellBatch";
import { visibility } from "../world/sight";
import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { cloneProp, urls } from "./assets";
import * as THREE from "three";
import { cardOf, ELEMENT_COLOR, ITEMS, SKILLS } from "@twilka/shared";
import { useUi } from "../state/ui";
import { world } from "../state/world";
import { groundY } from "./ground";

const RARITY_COLOR: Record<string, string> = {
  common: "#e8e8e8",
  uncommon: "#4fdc5a",
  rare: "#4aa3ff",
  epic: "#c070ff",
  legendary: "#ff9a2a",
};

function LootModel({ itemId }: { itemId: string }) {
  const { scene } = useGLTF(urls.props);
  const isGold = itemId === "gold";
  const def = isGold ? undefined : ITEMS[itemId];
  // карта Колоды на земле — свиток-сундучок
  const model = isGold ? "coin_stack_small" : cardOf(itemId) ? "box_small" : def?.dropModel || def?.model || "box_small";
  const obj = useMemo(() => cloneProp(scene, model), [scene, model]);
  if (!obj) return null;
  const lying = !!def?.tags?.includes("WEAPON") && !!def.model;
  const scale = isGold ? 0.6 : lying ? 0.9 : model === "box_small" ? 0.45 : model.startsWith("bottle") ? 0.7 : 0.8;
  return <primitive object={obj} scale={scale} rotation={lying ? [Math.PI / 2, 0, 0.6] : [0, 0, 0]} position={[0, lying ? 0.1 : -0.25, 0]} />;
}

function LootView({ id }: { id: string }) {
  const ref = useRef<THREE.Group>(null);
  const l = world.loot.get(id);
  const isGold = l?.i === "gold";
  const def = l && !isGold ? ITEMS[l.i] : undefined;
  const card = l ? cardOf(l.i) : null;
  const glow = isGold ? "#ffd23f" : card ? (SKILLS[card]?.negative ? "#c070ff" : "#7cff9a") : RARITY_COLOR[def?.rarity || "common"];
  useFrame(({ clock }) => {
    const cur = world.loot.get(id);
    if (!ref.current || !cur) return;
    ref.current.position.set(cur.x, groundY(cur.x, cur.z) + 0.3 + Math.sin(clock.elapsedTime * 3 + cur.x) * 0.06, cur.z);
  });
  return (
    <group ref={ref}>
      <Suspense fallback={null}>{l && <LootModel itemId={l.i} />}</Suspense>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.27, 0]}>
        <ringGeometry args={[0.3, 0.48, 18]} />
        <meshBasicMaterial color={glow} transparent opacity={0.6} depthWrite={false} />
      </mesh>
    </group>
  );
}

function TelegraphView({ id }: { id: string }) {
  const inner = useRef<THREE.Mesh>(null);
  const root = useRef<THREE.Group>(null);
  const t0 = world.telegraphs.get(id);
  const rad = t0?.rad ?? 2;
  useFrame(() => {
    const t = world.telegraphs.get(id);
    if (!t || !inner.current || !root.current) return;
    root.current.position.set(t.x, groundY(t.x, t.z) + 0.05, t.z);
    const p = 1 - Math.max(0, t.endsAt - performance.now()) / Math.max(1, t.dur);
    inner.current.scale.setScalar(Math.max(0.01, p));
    const mat = inner.current.material as THREE.MeshBasicMaterial;
    mat.color.setRGB(1, .08 + .37*p*p, .02);
    mat.opacity = .26 + p*.29 + .09*Math.sin(18*p*p);
  });
  return (
    <group ref={root} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh>
        <circleGeometry args={[rad, 36]} />
        <meshBasicMaterial color="#ff2a2a" transparent opacity={0.18} depthWrite={false} />
      </mesh>
      <mesh>
        <ringGeometry args={[rad - 0.08, rad, 36]} />
        <meshBasicMaterial color="#ff3a3a" transparent opacity={0.9} depthWrite={false} />
      </mesh>
      <mesh ref={inner} position={[0, 0, 0.001]}>
        <circleGeometry args={[rad, 36]} />
        <meshBasicMaterial color="#ff4a2a" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Поверхность стихии на земле: заливка + кромка цвета стихии.
 * Огонь мерцает, лёд блестит, жижа — тёмная глянцевая с медленной рябью; в конце жизни тает.
 */
function SurfaceView({ id }: { id: string }) {
  const root = useRef<THREE.Group>(null);
  const fill = useMemo(() => new THREE.MeshBasicMaterial({ color: "#fff", transparent: true, opacity: 0.4, depthWrite: false }), []);
  const edge = useMemo(() => new THREE.MeshBasicMaterial({ color: "#fff", transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }), []);
  const r0 = world.surfaces.get(id)?.r ?? 1.5;
  useFrame(({ clock }) => {
    const sf = world.surfaces.get(id);
    if (!sf || !root.current) return;
    const t = clock.elapsedTime;
    const left = Math.max(0, sf.endsAt - performance.now());
    const fade = Math.min(1, left / 800);
    root.current.position.set(sf.x, groundY(sf.x, sf.z) + 0.04, sf.z);
    root.current.scale.setScalar(sf.r / r0);
    const c = ELEMENT_COLOR[sf.e];
    fill.color.set(c);
    edge.color.set(sf.e === "Seep" ? "#6a5cff" : c);
    fill.blending = sf.e === "Seep" ? THREE.NormalBlending : THREE.AdditiveBlending;
    const flicker = sf.e === "Fire" ? 0.15 * Math.sin(t * 17 + sf.x) + 0.1 * Math.sin(t * 29) : sf.e === "Ice" ? 0.05 * Math.sin(t * 2) : 0.04 * Math.sin(t * 1.3 + sf.z);
    fill.opacity = ((sf.e === "Seep" ? 0.75 : 0.32) + flicker) * fade;
    edge.opacity = (0.55 + flicker) * fade;
  });
  return (
    <group ref={root} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh material={fill}>
        <circleGeometry args={[r0, 28]} />
      </mesh>
      <mesh material={edge} position={[0, 0, 0.002]}>
        <ringGeometry args={[r0 * 0.9, r0, 28]} />
      </mesh>
    </group>
  );
}

/**
 * Всплывающие цифры урона и имена игроков — DOM-оверлей поверх канваса,
 * позиции проецируются каждый кадр без участия React.
 */
function OverlayText() {
  const { camera, gl, size } = useThree();
  const container = useMemo(() => {
    const d = document.createElement("div");
    d.className = "float-layer";
    return d;
  }, []);
  const nodes = useRef(new Map<string, HTMLDivElement>());
  useEffect(() => {
    const parent = gl.domElement.parentElement;
    parent?.appendChild(container);
    return () => {
      container.remove();
    };
  }, [gl, container]);

  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const now = performance.now();
    const alive = new Set<string>();
    const place = (key: string, x: number, y: number, z: number, text: string, cls: string, color: string, opacity: number) => {
      v.set(x, y, z).project(camera);
      if (v.z > 1) return;
      let el = nodes.current.get(key);
      if (!el) {
        el = document.createElement("div");
        container.appendChild(el);
        nodes.current.set(key, el);
      }
      alive.add(key);
      if (el.textContent !== text) el.textContent = text;
      el.className = cls;
      el.style.color = color;
      el.style.opacity = String(opacity);
      const sx = (v.x * 0.5 + 0.5) * size.width;
      const sy = (-v.y * 0.5 + 0.5) * size.height;
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
    };

    world.floats = world.floats.filter((f) => now - f.born < 1000);
    for (const f of world.floats) {
      if (visibility(f.x, f.z) < .2) continue;
      const age = (now - f.born) / 1000;
      place(`f${f.id}`, f.x, groundY(f.x, f.z) + f.y + age * 1.4, f.z, f.text, f.big ? "float big" : "float", f.color, 1 - age * age);
    }
    for (const p of world.players.values()) {
      if (p.id === world.selfId) continue;
      place(`n${p.id}`, p.x, groundY(p.x, p.z) + 2.65, p.z, `${p.name} · ${p.lv}`, "name", "#cfe6ff", 1);
    }
    for (const [key, el] of nodes.current) {
      if (!alive.has(key)) {
        el.remove();
        nodes.current.delete(key);
      }
    }
  });
  return null;
}

export function Effects() {
  const lootIds = useUi((s) => s.lootIds);
  const teleIds = useUi((s) => s.teleIds);
  const surfIds = useUi((s) => s.surfIds);
  return (
    <>
      {lootIds.map((id) => (
        <LootView key={id} id={id} />
      ))}
      {teleIds.map((id) => (
        <TelegraphView key={id} id={id} />
      ))}
      {surfIds.map((id) => (
        <SurfaceView key={id} id={id} />
      ))}
      <SpellBatch />
      <OverlayText />
    </>
  );
}
