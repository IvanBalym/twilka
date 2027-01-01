import { mantleTime } from "./assets";
import { visibility } from "../world/sight";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  CAMERA_DISTANCE,
  CAMERA_LOOK_AHEAD,
  CAMERA_PITCH_DEG,
  dist2,
} from "@twilka/shared";
import { groundY } from "./ground";
import type { ZoneView } from "./zoneView";
import { useUi } from "../state/ui";
import { world } from "../state/world";

const cam = { dist: CAMERA_DISTANCE, pitch: CAMERA_PITCH_DEG, x: 0, y: 0, z: 0, init: false };
let lastRegion: string | null = null;
const KITE_CAMERA_MULT = 1.12;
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
export function Controller({ view }: { view: ZoneView }) {
  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    mantleTime.value += dt;
    const k = 1 - Math.exp(-12 * dt);
    const me = world.players.get(world.selfId);
    const ch = useUi.getState().character;

    // --- свой герой: движение считается локально (сервер валидирует и при нарушении телепортирует через fs)
    if (me && world.self.ready && ch) {
      const { dx, dz } = world.input;
      const moving = Math.hypot(dx, dz) > 0.15;
      if (moving) {
        // множитель от сервера включает замедления, каст, бой и перегруз
        const speed = ch.form.stats.moveSpeed * world.self.sm;
        const len = Math.max(1, Math.hypot(dx, dz));
        const np = view.move(world.self.x, world.self.z, dx / len, dz / len, speed * view.speedMult(world.self.x, world.self.z) * dt);
        world.self.x = np.x;
        world.self.z = np.z;
        me.rot = angleLerp(me.rot, Math.atan2(dx, dz), 1 - Math.exp(-18 * dt));
      } else {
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
    const fx = me ? me.x : view.defaultPos.x;
    const fz = me ? me.z : view.defaultPos.z;
    const camWant = view.camera(fx, fz);
    const tPitch = camWant.pitch;
    // формы-«кайтеры» (Колода: Сатир, Скелет) видят больше пространства вокруг
    const tDist = camWant.distance * (ch?.form.mode === "DECK" ? KITE_CAMERA_MULT : me?.targetId ? 1 : .88);
    const fy = groundY(fx, fz);
    const ck = 1 - Math.exp(-3 * dt);
    if (!me) cam.init = false;
    if (!cam.init) {
      cam.x = fx;
      cam.y = fy;
      cam.z = fz;
      cam.init = true;
    }
    cam.dist += (tDist - cam.dist) * ck;
    cam.pitch += (tPitch - cam.pitch) * ck;
    cam.x += (fx - cam.x) * (1 - Math.exp(-8 * dt));
    cam.z += (fz - cam.z) * (1 - Math.exp(-8 * dt));
    cam.y += (fy - cam.y) * (1 - Math.exp(-5 * dt)); // по высоте — мягче, чтобы не трясло на пандусах
    const p = THREE.MathUtils.degToRad(cam.pitch);
    camera.position.set(cam.x, cam.y + Math.sin(p) * cam.dist, cam.z - CAMERA_LOOK_AHEAD + Math.cos(p) * cam.dist);
    look.set(cam.x, cam.y + 0.8, cam.z - CAMERA_LOOK_AHEAD);
    camera.lookAt(look);

    // --- ближайший интерактив (кнопка «Взаимодействие»)
    let near = null;
    if (me) {
      let best = Infinity;
      for (const it of view.interactables) {
        const d = dist2(me.x, me.z, it.x, it.z);
        if (d <= it.radius * it.radius && d < best && visibility(it.x, it.z) > .25) {
          best = d;
          near = it;
        }
      }
    }
    if (useUi.getState().nearby !== near) useUi.setState({ nearby: near });

    // --- подпись местности
    const region = view.regionName(fx, fz);
    if (region !== lastRegion) {
      lastRegion = region;
      useUi.setState({ regionName: region });
    }
  });
  return null;
}
