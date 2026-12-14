import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { ITEMS } from "@twilka/shared";
import { useUi } from "../state/ui";
import { world } from "../state/world";

const RARITY_COLOR: Record<string, string> = {
  common: "#e8e8e8",
  uncommon: "#4fdc5a",
  rare: "#4aa3ff",
  epic: "#c070ff",
};

function LootView({ id }: { id: string }) {
  const ref = useRef<THREE.Group>(null);
  const l = world.loot.get(id);
  const isGold = l?.i === "gold";
  const def = l && !isGold ? ITEMS[l.i] : undefined;
  const color = isGold ? "#ffd23f" : def?.color || "#ddd";
  const glow = isGold ? "#ffd23f" : RARITY_COLOR[def?.rarity || "common"];
  useFrame(({ clock }) => {
    const cur = world.loot.get(id);
    if (!ref.current || !cur) return;
    ref.current.position.set(cur.x, 0.3 + Math.sin(clock.elapsedTime * 3 + cur.x) * 0.08, cur.z);
    ref.current.rotation.y = clock.elapsedTime * 1.5;
  });
  return (
    <group ref={ref}>
      {isGold ? (
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.18, 0.18, 0.06, 10]} />
          <meshBasicMaterial color={color} />
        </mesh>
      ) : (
        <mesh>
          <boxGeometry args={[0.32, 0.32, 0.32]} />
          <meshLambertMaterial color={color} emissive={glow} emissiveIntensity={0.35} />
        </mesh>
      )}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.27, 0]}>
        <ringGeometry args={[0.25, 0.42, 18]} />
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
    root.current.position.set(t.x, 0.05, t.z);
    const p = 1 - Math.max(0, t.endsAt - performance.now()) / Math.max(1, t.dur);
    inner.current.scale.setScalar(Math.max(0.01, p));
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
      const age = (now - f.born) / 1000;
      place(`f${f.id}`, f.x, f.y + age * 1.4, f.z, f.text, f.big ? "float big" : "float", f.color, 1 - age * age);
    }
    for (const p of world.players.values()) {
      if (p.id === world.selfId) continue;
      place(`n${p.id}`, p.x, 2.65, p.z, `${p.name} · ${p.lv}`, "name", "#cfe6ff", 1);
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

/** Снаряды дальнего боя: пул из 16 светящихся сфер */
function Bolts() {
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const geo = useMemo(() => new THREE.SphereGeometry(0.14, 8, 6), []);
  const mats = useMemo(() => Array.from({ length: 16 }, () => new THREE.MeshBasicMaterial({ color: "#fff" })), []);
  useFrame(() => {
    const now = performance.now();
    world.bolts = world.bolts.filter((b) => now - b.born < 260);
    meshes.current.forEach((m, i) => {
      if (!m) return;
      const b = world.bolts[i];
      m.visible = !!b;
      if (!b) return;
      const t = (now - b.born) / 260;
      m.position.set(b.fx + (b.tx - b.fx) * t, 1.3 + Math.sin(t * Math.PI) * 0.4, b.fz + (b.tz - b.fz) * t);
      mats[i].color.set(b.color);
    });
  });
  return (
    <>
      {mats.map((mat, i) => (
        <mesh key={i} ref={(m) => (meshes.current[i] = m)} geometry={geo} material={mat} visible={false} />
      ))}
    </>
  );
}

export function Effects() {
  const lootIds = useUi((s) => s.lootIds);
  const teleIds = useUi((s) => s.teleIds);
  return (
    <>
      {lootIds.map((id) => (
        <LootView key={id} id={id} />
      ))}
      {teleIds.map((id) => (
        <TelegraphView key={id} id={id} />
      ))}
      <Bolts />
      <OverlayText />
    </>
  );
}
