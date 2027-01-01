import { Suspense, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { MOBS, statusInfo, type FormType, type Gender } from "@twilka/shared";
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
  if (!inner) return;
  // Local +Z is forward. Keep authoritative feet and target rings stationary.
  const now = performance.now();
  const action = ent.action;
  const age = now - (action?.at ?? ent.attackAt);
  const t = Math.min(1, age / 490);
  const melee = !action || action.kind === "swing" || action.kind === "bash";
  const pulse = (a: number, b: number) => t > a && t < b ? Math.sin(Math.PI*(t-a)/(b-a)) : 0;
  const windup = pulse(0,.24), stroke = pulse(.24,1);
  const recoil = Math.max(0, 1 - (now - ent.hitAt) / 230);
  const kick = Math.sin(recoil * Math.PI) * recoil;
  const live = ent.hp > 0;
  inner.position.z = live ? (melee ? .27*stroke - .08*windup : -.07*stroke) - .22*kick : 0;
  inner.rotation.x = live ? (melee ? .09*stroke - .06*windup : -.055*stroke) - .19*kick : 0;
  inner.rotation.y = live && melee ? (action?.alternate ? 1 : -1)*(.19*windup-.13*stroke) : 0;
}

/**
 * Статусы на юните видны на нём самом: кольцо у ног цвета стихии (несколько статусов — цвета сменяются),
 * лёгкое свечение вокруг корпуса. Полоски HP над головой убраны — HP в HUD (свой и цели).
 */
function StatusAura({ getEnt, scale = 1 }: { getEnt: () => Ent | undefined; scale?: number }) {
  const ring = useRef<THREE.Mesh>(null);
  const glow = useRef<THREE.Mesh>(null);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#fff", transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), []);
  const glowMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#fff", transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }), []);
  useFrame(({ clock }) => {
    const e = getEnt();
    if (!ring.current || !glow.current) return;
    const colors = (e?.st ?? []).map((id) => statusInfo(id)?.color).filter((c): c is string => !!c);
    const on = !!e && e.hp > 0 && colors.length > 0;
    ring.current.visible = on;
    glow.current.visible = on;
    if (!on) return;
    const t = clock.elapsedTime;
    const c = colors[Math.floor(t / 0.7) % colors.length];
    ringMat.color.set(c);
    glowMat.color.set(c);
    const pulse = 1 + Math.sin(t * 5) * 0.06;
    ring.current.scale.setScalar(scale * pulse);
    ring.current.rotation.z = t * 0.8;
    glowMat.opacity = 0.14 + Math.sin(t * 3.3) * 0.05;
  });
  return (
    <>
      <mesh ref={ring} material={ringMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]} visible={false}>
        <ringGeometry args={[0.62, 0.78, 6]} />
      </mesh>
      <mesh ref={glow} material={glowMat} position={[0, 1.0 * scale, 0]} scale={[1, 1.6, 1]} visible={false}>
        <sphereGeometry args={[0.55 * scale, 12, 10]} />
      </mesh>
    </>
  );
}

function attackClip(weapon: string, form: string): string {
  if (form === "SLOUGHED") return "Melee_1H_Attack_Slice_Diagonal";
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
  const model = playerModelId(form, gender);
  const atk = attackClip(weapon, form);

  useFrame(() => {
    const e = world.players.get(id);
    if (e && group.current) place(e, group.current, inner.current);
  });

  const select = (): ClipChoice => {
    const e = world.players.get(id);
    if (!e) return { clip: "Idle_A", key: "idle" };
    if (e.hp <= 0) return { clip: "Death_A", key: "dead", once: true };
    const action = e.action;
    if (action && performance.now() - action.at < 530) {
      const cast = action.kind === "buff" || action.kind === "ward" || action.kind === "nova";
      const ranged = action.kind === "bolt" || action.kind === "needles" || action.kind === "smoke";
      const clip = cast ? "Ranged_Magic_Spellcasting" : ranged ? "Ranged_Magic_Shoot"
        : action.alternate && atk === "Melee_1H_Attack_Chop" ? "Melee_1H_Attack_Slice_Diagonal" : atk;
      return { clip, key: `skill${action.at}`, once: true, speed: cast ? 1.6 : 1.35,
        flourish: action.kind === "ward" || action.kind === "bash" ? "brace" : cast ? "channel" : action.kind === "swing" ? "cleave" : undefined };
    }
    if (performance.now() - e.attackAt < 650 && (!action || e.attackAt > action.at + 160)) return { clip: atk, key: `atk${e.attackAt}`, once: true, speed: 1.3 };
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
      <StatusAura getEnt={() => world.players.get(id)} />
    </group>
  );
}

export function MobView({ id }: { id: string }) {
  const group = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ff4040", transparent: true, opacity: 0.75, depthWrite: false }), []);
  const ent0 = world.mobs.get(id) ?? world.fading.get(id);
  const def = ent0 ? MOBS[ent0.key] : undefined;
  const scale = def?.scale ?? 1;
  const reveal = useMemo(() => ({ value: 0 }), []);
  const attack = def?.ranged ? "Ranged_Magic_Shoot" : "Melee_1H_Attack_Chop";
  const move = (def?.moveSpeed ?? 3) < 3 ? "Walking_A" : "Running_A";

  useFrame((_, dt) => {
    const e = world.mobs.get(id);
    if (!group.current) return;
    reveal.value = THREE.MathUtils.clamp(reveal.value + (e ? 1 : -1) * dt / .15, 0, 1);
    group.current.visible = reveal.value > 0;
    if (!e) {
      if (ring.current) ring.current.visible = false;
      return;
    }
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
            <CharacterModel reveal={reveal} model={def?.model ?? "Skeleton_Minion"} weapon={def?.weapon} offhand={def?.offhand} tint={def?.tint} scale={CHARACTER_SCALE} select={select} />
          </Suspense>
        </group>
      </group>
      <StatusAura getEnt={() => world.mobs.get(id)} scale={scale} />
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
