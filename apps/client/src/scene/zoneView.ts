import * as THREE from "three";
import { CAMERA_DISTANCE, CAMERA_PITCH_DEG, CAMERA_ZOOM, dist2, moveWithCollision, shapeSdf, type Interactable, type ZoneDef } from "@twilka/shared";

/** Всё, что контроллеру нужно знать о зоне: движение, интерактивы, камера, подписи */
export interface ZoneView {
  move(x: number, z: number, dx: number, dz: number, dist: number): { x: number; z: number };
  speedMult(x: number, z: number): number;
  interactables: Interactable[];
  /** желаемые дистанция и наклон камеры в точке */
  camera(x: number, z: number): { distance: number; pitch: number };
  defaultPos: { x: number; z: number };
  /** название местности под героем (для HUD) */
  regionName(x: number, z: number): string | null;
}

export function legacyView(zone: ZoneDef): ZoneView {
  return {
    move: (x, z, dx, dz, dist) => moveWithCollision(zone, x, z, dx, dz, dist),
    speedMult: () => 1,
    interactables: zone.interactables,
    defaultPos: zone.spawnPoints.default,
    regionName: () => zone.name,
    camera(fx, fz) {
      let distance = CAMERA_DISTANCE;
      let pitch = CAMERA_PITCH_DEG;
      for (const cz of zone.cameraZones || []) {
        const d = Math.sqrt(dist2(fx, fz, cz.x, cz.z));
        if (d < cz.radius) {
          const w = 1 - d / cz.radius;
          const s = w * w * (3 - 2 * w);
          distance = THREE.MathUtils.lerp(distance, cz.distance * CAMERA_ZOOM, s);
          pitch = THREE.MathUtils.lerp(pitch, cz.pitchDeg, s);
        }
      }
      return { distance, pitch };
    },
  };
}

/** Мягкий вес фигуры для камеры: 1 глубже 6 м внутрь, 0 снаружи */
export function shapeWeight(shape: Parameters<typeof shapeSdf>[0], x: number, z: number, edge = 6) {
  const s = shapeSdf(shape, x, z);
  const t = Math.max(0, Math.min(1, -s / edge));
  return t * t * (3 - 2 * t);
}
