import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  CAMERA_DISTANCE,
  CAMERA_PITCH_DEG,
  OVERWEIGHT_SPEED_MULT,
  OVERWEIGHT_THRESHOLD,
  dist2,
  moveWithCollision,
  type ZoneDef,
} from "@twilka/shared";
import { useUi } from "../state/ui";
import { world } from "../state/world";

const cam = { dist: CAMERA_DISTANCE, pitch: CAMERA_PITCH_DEG, x: 0, z: 0, init: false };
const look = new THREE.Vector3();

function angleLerp(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * Каждый кадр: предсказание своего героя, интерполяция остальных,
 * камера ~40° с динамическими зонами и поиск ближайшего интерактива.
 */
export function Controller({ zone }: { zone: ZoneDef }) {
  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const k = 1 - Math.exp(-12 * dt);
    const me = world.players.get(world.selfId);
    const ch = useUi.getState().character;

    // --- свой герой: предсказание движения + мягкая коррекция по серверу
    if (me && world.self.ready && ch) {
      const { dx, dz } = world.input;
      const moving = Math.hypot(dx, dz) > 0.15;
      const err2 = dist2(world.self.x, world.self.z, me.tx, me.tz);
      if (err2 > 2.5 * 2.5) {
        world.self.x = me.tx;
        world.self.z = me.tz;
      } else if (moving) {
        const d = ch.form.derived;
        const speed = d.moveSpeed * (ch.weight > d.maxWeight * OVERWEIGHT_THRESHOLD ? OVERWEIGHT_SPEED_MULT : 1);
        const len = Math.max(1, Math.hypot(dx, dz));
        const np = moveWithCollision(zone, world.self.x, world.self.z, dx / len, dz / len, speed * dt);
        world.self.x = np.x;
        world.self.z = np.z;
        if (err2 > 0.8 * 0.8) {
          world.self.x += (me.tx - world.self.x) * dt * 2;
          world.self.z += (me.tz - world.self.z) * dt * 2;
        }
        me.rot = angleLerp(me.rot, Math.atan2(dx, dz), k);
      } else {
        const kk = 1 - Math.exp(-10 * dt);
        world.self.x += (me.tx - world.self.x) * kk;
        world.self.z += (me.tz - world.self.z) * kk;
        me.rot = angleLerp(me.rot, me.trot, k);
      }
      me.x = world.self.x;
      me.z = world.self.z;
      if (moving) me.anim = "run";
    } else if (me) {
      me.x = me.tx;
      me.z = me.tz;
    }

    // --- остальные: интерполяция к последнему снапшоту
    for (const e of world.players.values()) {
      if (e === me) continue;
      e.x += (e.tx - e.x) * k;
      e.z += (e.tz - e.z) * k;
      e.rot = angleLerp(e.rot, e.trot, k);
    }
    for (const e of world.mobs.values()) {
      e.x += (e.tx - e.x) * k;
      e.z += (e.tz - e.z) * k;
      e.rot = angleLerp(e.rot, e.trot, k);
    }

    // --- камера
    const fx = me ? me.x : zone.spawnPoints.default.x;
    const fz = me ? me.z : zone.spawnPoints.default.z;
    let tDist = CAMERA_DISTANCE;
    let tPitch = CAMERA_PITCH_DEG;
    for (const cz of zone.cameraZones || []) {
      const d = Math.sqrt(dist2(fx, fz, cz.x, cz.z));
      if (d < cz.radius) {
        const w = 1 - d / cz.radius;
        const s = w * w * (3 - 2 * w);
        tDist = THREE.MathUtils.lerp(tDist, cz.distance, s);
        tPitch = THREE.MathUtils.lerp(tPitch, cz.pitchDeg, s);
      }
    }
    const ck = 1 - Math.exp(-3 * dt);
    if (!me) cam.init = false;
    if (!cam.init) {
      cam.x = fx;
      cam.z = fz;
      cam.init = true;
    }
    cam.dist += (tDist - cam.dist) * ck;
    cam.pitch += (tPitch - cam.pitch) * ck;
    cam.x += (fx - cam.x) * (1 - Math.exp(-8 * dt));
    cam.z += (fz - cam.z) * (1 - Math.exp(-8 * dt));
    const p = THREE.MathUtils.degToRad(cam.pitch);
    camera.position.set(cam.x, Math.sin(p) * cam.dist, cam.z + Math.cos(p) * cam.dist);
    look.set(cam.x, 0.8, cam.z);
    camera.lookAt(look);

    // --- ближайший интерактив (кнопка «Взаимодействие»)
    let near = null;
    if (me) {
      let best = Infinity;
      for (const it of zone.interactables) {
        const d = dist2(me.x, me.z, it.x, it.z);
        if (d <= it.radius * it.radius && d < best) {
          best = d;
          near = it;
        }
      }
    }
    if (useUi.getState().nearby !== near) useUi.setState({ nearby: near });
  });
  return null;
}
