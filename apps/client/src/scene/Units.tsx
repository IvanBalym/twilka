import { Suspense, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Billboard } from "@react-three/drei";
import * as THREE from "three";
import { MOBS, type FormType, type Gender } from "@twilka/shared";
import { useUi } from "../state/ui";
import { world, type Ent } from "../state/world";
import { CharacterModel, type ClipChoice } from "./CharacterModel";
import { CHARACTER_SCALE, playerModelId } from "./assets";
import { groundY } from "./ground";

const shadowGeo = new THREE.CircleGeometry(0.55, 16);
const shadowMat = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.32, depthWrite: false });
const ringGeo = new THREE.RingGeometry(0.75, 0.92, 28);

/** Позиция/поворот группы из мутабельного состояния + лёгкий «пульс» при попадании */
function place(ent: Ent, group: THREE.Group, inner: THREE.Group | null) {
  group.position.set(ent.x, groundY(ent.x, ent.z), ent.z);
  group.rotation.y = ent.rot;
  if (inner) inner.scale.setScalar(performance.now() - ent.hitAt < 120 ? 1.06 : 1);
}

function HpBar({ getEnt, y, width = 1, color }: { getEnt: () => Ent | undefined; y: number; width?: number; color: string }) {
  const fill = useRef<THREE.Mesh>(null);
  const root = useRef<THREE.Group>(null);
  useFrame(() => {
    const e = getEnt();
    if (!e || !fill.current || !root.current) return;
    const pct = Math.max(0, Math.min(1, e.hp / Math.max(1, e.mhp)));
    fill.current.scale.x = Math.max(0.001, pct);
    fill.current.position.x = (-width * (1 - pct)) / 2;
    root.current.visible = e.hp > 0 && (e.hp < e.mhp || e.kind === "player");
  });
  return (
    <Billboard position={[0, y, 0]}>
      <group ref={root}>
        <mesh>
          <planeGeometry args={[width + 0.06, 0.14]} />
          <meshBasicMaterial color="#111" transparent opacity={0.8} depthWrite={false} />
        </mesh>
        <mesh ref={fill} position={[0, 0, 0.001]}>
          <planeGeometry args={[width, 0.09]} />
          <meshBasicMaterial color={color} depthWrite={false} />
        </mesh>
      </group>
    </Billboard>
  );
}

function attackClip(weapon: string, form: string): string {
  if (form === "FORSAKEN") return "Melee_1H_Attack_Slice_Diagonal";
  if (!weapon) return "Melee_Unarmed_Attack_Punch_A";
  if (weapon.includes("staff")) return "Ranged_Magic_Shoot";
  if (weapon.includes("2handed")) return "Melee_2H_Attack_Chop";
  return "Melee_1H_Attack_Chop";
}

/** Ауры редких предметов: красное свечение клинка, тёмная дымка с рогами за спиной */
function Auras({ auras }: { auras: string[] }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.elapsedTime;
    ref.current.children.forEach((c, i) => {
      const m = c as THREE.Mesh;
      m.scale.setScalar(1 + Math.sin(t * 3 + i) * 0.08);
      ((m.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(t * 2.3 + i) * 0.1);
    });
  });
  return (
    <group ref={ref}>
      {auras.includes("red_blade_glow") && (
        <mesh position={[0.35, 1.0, 0.25]}>
          <sphereGeometry args={[0.32, 12, 8]} />
          <meshBasicMaterial color="#ff2a2a" transparent opacity={0.35} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      )}
      {auras.includes("shadow_horns_aura") && (
        <>
          <mesh position={[0, 1.15, -0.35]}>
            <sphereGeometry args={[0.6, 14, 10]} />
            <meshBasicMaterial color="#3a1a5a" transparent opacity={0.35} depthWrite={false} />
          </mesh>
          {[-1, 1].map((sx) => (
            <mesh key={sx} position={[0.22 * sx, 2.05, -0.05]} rotation={[0.3, 0, -0.5 * sx]}>
              <coneGeometry args={[0.07, 0.45, 6]} />
              <meshBasicMaterial color="#b070ff" transparent opacity={0.45} depthWrite={false} blending={THREE.AdditiveBlending} />
            </mesh>
          ))}
        </>
      )}
    </group>
  );
}

export function PlayerView({ id, form, gender, weapon, offhand, auras = [] }: { id: string; form: FormType; gender: Gender; weapon: string; offhand: string; auras?: string[] }) {
  const group = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const isSelf = id === world.selfId;
  const model = playerModelId(form, gender);
  const atk = attackClip(weapon, form);

  useFrame(() => {
    const e = world.players.get(id);
    if (e && group.current) place(e, group.current, inner.current);
  });

  const select = (): ClipChoice => {
    const e = world.players.get(id);
    if (!e) return { clip: "Idle_A", key: "idle" };
    if (performance.now() - e.attackAt < 650) return { clip: atk, key: `atk${e.attackAt}`, once: true, speed: 1.3 };
    if (e.anim === "cast") return { clip: "Ranged_Magic_Shoot", key: "cast", once: true };
    if (e.anim === "run") return { clip: "Running_A", key: "run" };
    return { clip: "Idle_A", key: "idle" };
  };

  return (
    <group ref={group}>
      <mesh geometry={shadowGeo} material={shadowMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} />
      <group ref={inner}>
        <Suspense fallback={null}>
          <CharacterModel model={model} weapon={weapon} offhand={offhand} scale={CHARACTER_SCALE} select={select} />
        </Suspense>
        {auras.length > 0 && <Auras auras={auras} />}
      </group>
      <HpBar getEnt={() => world.players.get(id)} y={2.3} width={0.9} color={isSelf ? "#3ddc5a" : "#4aa3ff"} />
    </group>
  );
}

export function MobView({ id }: { id: string }) {
  const group = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ff4040", transparent: true, opacity: 0.75, depthWrite: false }), []);
  const ent0 = world.mobs.get(id);
  const def = ent0 ? MOBS[ent0.key] : undefined;
  const scale = def?.scale ?? 1;
  const boss = !!def?.boss;
  // появился после загрузки зоны → восстаёт из земли
  const spawnedAt = useMemo(() => (performance.now() - world.zoneLoadedAt > 1500 ? performance.now() : 0), []);
  const attack = def?.ranged ? "Ranged_Magic_Shoot" : "Melee_1H_Attack_Chop";
  const move = (def?.moveSpeed ?? 3) < 3 ? "Walking_A" : "Running_A";

  useFrame(() => {
    const e = world.mobs.get(id);
    if (!e || !group.current) return;
    place(e, group.current, inner.current);
    const me = world.players.get(world.selfId);
    const targeted = !!me && me.targetId === id && e.hp > 0;
    if (ring.current) {
      ring.current.visible = targeted;
      ringMat.color.set(world.autoAttack ? "#ff4040" : "#ffd23f");
    }
  });

  const select = (): ClipChoice => {
    const e = world.mobs.get(id);
    if (!e) return { clip: "Skeletons_Idle", key: "idle" };
    if (e.hp <= 0 || e.anim === "dead") return { clip: "Skeletons_Death", key: "dead", once: true };
    if (spawnedAt && performance.now() - spawnedAt < 1600) return { clip: "Skeletons_Awaken_Standing", key: "spawn", once: true, speed: 1.4 };
    if (performance.now() - e.attackAt < 700) return { clip: attack, key: `atk${e.attackAt}`, once: true, speed: 1.2 };
    if (e.anim === "cast") return { clip: "Skeletons_Taunt", key: "cast" };
    if (e.anim === "run") return { clip: move, key: "run" };
    return { clip: "Skeletons_Idle", key: "idle" };
  };

  return (
    <group ref={group}>
      <group scale={scale}>
        <mesh geometry={shadowGeo} material={shadowMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} />
        <mesh ref={ring} geometry={ringGeo} material={ringMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} visible={false} />
        <group ref={inner}>
          <Suspense fallback={null}>
            <CharacterModel model={def?.model ?? "Skeleton_Minion"} weapon={def?.weapon} offhand={def?.offhand} tint={def?.tint} scale={CHARACTER_SCALE} select={select} />
          </Suspense>
        </group>
      </group>
      <HpBar getEnt={() => world.mobs.get(id)} y={2.15 * scale + 0.1} width={boss ? 1.8 : 0.9} color={boss ? "#c03030" : "#e04848"} />
    </group>
  );
}

export function Units() {
  const playerIds = useUi((s) => s.playerIds);
  const mobIds = useUi((s) => s.mobIds);
  return (
    <>
      {playerIds.map((k) => {
        const [id, form, gender, w, o, au] = k.split("|");
        return <PlayerView key={k} id={id} form={form as FormType} gender={gender as Gender} weapon={w} offhand={o} auras={au ? au.split(",") : []} />;
      })}
      {mobIds.map((id) => (
        <MobView key={id} id={id} />
      ))}
    </>
  );
}
