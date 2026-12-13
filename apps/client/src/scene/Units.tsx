import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Billboard } from "@react-three/drei";
import * as THREE from "three";
import { MOBS } from "@twilka/shared";
import { useUi } from "../state/ui";
import { world, type Ent } from "../state/world";

const SKIN = "#e0b48a";
const shadowGeo = new THREE.CircleGeometry(0.55, 16);
const shadowMat = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.32, depthWrite: false });
const ringGeo = new THREE.RingGeometry(0.75, 0.92, 28);

/** Общая анимация: позиция, поворот, бег (покачивание), удар */
function animate(ent: Ent, group: THREE.Group, body: THREE.Group, weapon: THREE.Object3D | null, legs: THREE.Object3D[], t: number) {
  group.position.set(ent.x, 0, ent.z);
  group.rotation.y = ent.rot;
  const running = ent.anim === "run";
  const swing = running ? Math.sin(t * 12) : 0;
  body.position.y = running ? Math.abs(Math.sin(t * 12)) * 0.08 : 0;
  if (legs[0]) legs[0].rotation.x = swing * 0.6;
  if (legs[1]) legs[1].rotation.x = -swing * 0.6;
  if (weapon) {
    const since = (performance.now() - ent.attackAt) / 1000;
    weapon.rotation.x = since < 0.35 ? -Math.sin((since / 0.35) * Math.PI) * 1.8 : swing * 0.4;
  }
  const hitAge = (performance.now() - ent.hitAt) / 1000;
  body.scale.setScalar(hitAge < 0.12 ? 1.06 : 1);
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

export function PlayerView({ id }: { id: string }) {
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const weapon = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Mesh>(null);
  const legR = useRef<THREE.Mesh>(null);
  const isSelf = id === world.selfId;
  const ent0 = world.players.get(id);
  const tunic = ent0?.gender === "FEMALE" ? "#a5484a" : "#4a6fa5";

  useFrame(({ clock }) => {
    const e = world.players.get(id);
    if (!e || !group.current || !body.current) return;
    animate(e, group.current, body.current, weapon.current, [legL.current!, legR.current!], clock.elapsedTime);
  });

  return (
    <group ref={group}>
      <mesh geometry={shadowGeo} material={shadowMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} />
      {isSelf && (
        <mesh geometry={ringGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <meshBasicMaterial color="#58e07a" transparent opacity={0.5} depthWrite={false} />
        </mesh>
      )}
      <group ref={body}>
        <mesh ref={legL} position={[-0.15, 0.45, 0]}>
          <boxGeometry args={[0.18, 0.7, 0.2]} />
          <meshLambertMaterial color="#3b2e25" />
        </mesh>
        <mesh ref={legR} position={[0.15, 0.45, 0]}>
          <boxGeometry args={[0.18, 0.7, 0.2]} />
          <meshLambertMaterial color="#3b2e25" />
        </mesh>
        <mesh position={[0, 1.1, 0]}>
          <boxGeometry args={[0.56, 0.7, 0.32]} />
          <meshLambertMaterial color={tunic} />
        </mesh>
        <mesh position={[0, 1.66, 0]}>
          <sphereGeometry args={[0.24, 12, 10]} />
          <meshLambertMaterial color={SKIN} />
        </mesh>
        <mesh position={[0, 1.8, -0.04]}>
          <sphereGeometry args={[0.25, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshLambertMaterial color={ent0?.gender === "FEMALE" ? "#6a3a1a" : "#3a2a1a"} />
        </mesh>
        <mesh position={[-0.36, 1.1, 0]}>
          <boxGeometry args={[0.14, 0.6, 0.16]} />
          <meshLambertMaterial color={SKIN} />
        </mesh>
        {/* правая рука с мечом (сокет hand_r) */}
        <group ref={weapon} position={[0.36, 1.35, 0]}>
          <mesh position={[0, -0.25, 0]}>
            <boxGeometry args={[0.14, 0.6, 0.16]} />
            <meshLambertMaterial color={SKIN} />
          </mesh>
          <mesh position={[0, -0.5, 0.45]} rotation={[Math.PI / 2, 0, 0]}>
            <boxGeometry args={[0.07, 0.9, 0.03]} />
            <meshLambertMaterial color="#c8ccd2" />
          </mesh>
        </group>
      </group>
      <HpBar getEnt={() => world.players.get(id)} y={2.35} width={0.9} color={isSelf ? "#3ddc5a" : "#4aa3ff"} />
    </group>
  );
}

export function MobView({ id }: { id: string }) {
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const arm = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Mesh>(null);
  const legR = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ff4040", transparent: true, opacity: 0.75, depthWrite: false }), []);
  const ent0 = world.mobs.get(id);
  const def = ent0 ? MOBS[ent0.key] : undefined;
  const color = def?.color ?? "#8b5a2b";
  const scale = def?.scale ?? 1;
  const boss = !!def?.boss;

  useFrame(({ clock }, dt) => {
    const e = world.mobs.get(id);
    if (!e || !group.current || !body.current) return;
    animate(e, group.current, body.current, arm.current, [legL.current!, legR.current!], clock.elapsedTime);
    // смерть: заваливается набок
    const dead = e.hp <= 0 || e.anim === "dead";
    body.current.rotation.z = THREE.MathUtils.lerp(body.current.rotation.z, dead ? Math.PI / 2 : 0, Math.min(1, dt * 8));
    // каст босса: подпрыгивание
    if (e.anim === "cast") body.current.position.y = 0.15 + Math.sin(clock.elapsedTime * 20) * 0.05;
    const me = world.players.get(world.selfId);
    const targeted = !!me && me.targetId === id && !dead;
    if (ring.current) {
      ring.current.visible = targeted;
      ringMat.color.set(world.autoAttack ? "#ff4040" : "#ffd23f");
    }
  });

  return (
    <group ref={group}>
      <group scale={scale}>
        <mesh geometry={shadowGeo} material={shadowMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} />
        <mesh ref={ring} geometry={ringGeo} material={ringMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} visible={false} />
        <group ref={body}>
          {/* козлиные ноги */}
          <mesh ref={legL} position={[-0.14, 0.38, 0]}>
            <boxGeometry args={[0.17, 0.62, 0.22]} />
            <meshLambertMaterial color="#3a2614" />
          </mesh>
          <mesh ref={legR} position={[0.14, 0.38, 0]}>
            <boxGeometry args={[0.17, 0.62, 0.22]} />
            <meshLambertMaterial color="#3a2614" />
          </mesh>
          <mesh position={[0, 1.0, 0]} rotation={[0.15, 0, 0]}>
            <boxGeometry args={[0.52, 0.62, 0.34]} />
            <meshLambertMaterial color={color} flatShading />
          </mesh>
          <mesh position={[0, 1.52, 0.06]}>
            <boxGeometry args={[0.34, 0.36, 0.38]} />
            <meshLambertMaterial color={color} flatShading />
          </mesh>
          {/* рога */}
          {[-1, 1].map((s) => (
            <mesh key={s} position={[0.14 * s, 1.78, 0.02]} rotation={[-0.5, 0, -0.5 * s]}>
              <coneGeometry args={[0.06, 0.42, 5]} />
              <meshLambertMaterial color="#e8dcc0" />
            </mesh>
          ))}
          {/* глаза */}
          {[-1, 1].map((s) => (
            <mesh key={s} position={[0.08 * s, 1.56, 0.26]}>
              <sphereGeometry args={[0.035, 6, 4]} />
              <meshBasicMaterial color={boss ? "#ff3020" : "#ffe08a"} />
            </mesh>
          ))}
          <mesh position={[-0.33, 1.0, 0]}>
            <boxGeometry args={[0.13, 0.55, 0.15]} />
            <meshLambertMaterial color={color} />
          </mesh>
          <group ref={arm} position={[0.33, 1.25, 0]}>
            <mesh position={[0, -0.25, 0]}>
              <boxGeometry args={[0.13, 0.55, 0.15]} />
              <meshLambertMaterial color={color} />
            </mesh>
            <mesh position={[0, -0.5, 0.25]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.04, 0.07, 0.6, 5]} />
              <meshLambertMaterial color="#5a3a1a" />
            </mesh>
          </group>
        </group>
      </group>
      <HpBar getEnt={() => world.mobs.get(id)} y={2.2 * scale + 0.15} width={boss ? 1.8 : 0.9} color={boss ? "#c03030" : "#e04848"} />
    </group>
  );
}

export function Units() {
  const playerIds = useUi((s) => s.playerIds);
  const mobIds = useUi((s) => s.mobIds);
  return (
    <>
      {playerIds.map((id) => (
        <PlayerView key={id} id={id} />
      ))}
      {mobIds.map((id) => (
        <MobView key={id} id={id} />
      ))}
    </>
  );
}
