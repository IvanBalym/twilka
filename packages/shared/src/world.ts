import type { Circle, ZoneDef } from "./types";
import { UNIT_RADIUS } from "./constants";

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type PropKind = "tree" | "pine" | "rock" | "mushroom";

export interface ZoneProp {
  kind: PropKind;
  x: number;
  z: number;
  s: number;
  rot: number;
  /** блокирует движение */
  solid: boolean;
}

const propCache = new Map<string, ZoneProp[]>();
const obstacleCache = new Map<string, Circle[]>();

/** Зоны, где нельзя ставить декор: поляны + вокруг интерактивов/спавнов */
function keepouts(zone: ZoneDef): Circle[] {
  const out: Circle[] = [...(zone.props.clearings || [])];
  for (const i of zone.interactables) out.push({ x: i.x, z: i.z, r: 4 });
  for (const p of Object.values(zone.spawnPoints)) out.push({ x: p.x, z: p.z, r: 3 });
  for (const s of zone.mobSpawns) out.push({ x: s.x, z: s.z, r: s.radius + 2.5 });
  for (const b of zone.buildings || []) out.push({ x: b.x, z: b.z, r: Math.max(b.w, b.d) * 0.75 + 1 });
  return out;
}

function blocked(x: number, z: number, ko: Circle[]) {
  return ko.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < c.r * c.r);
}

/** Детерминированная генерация декора — одинаково на клиенте и сервере */
export function generateProps(zone: ZoneDef): ZoneProp[] {
  const cached = propCache.get(zone.id);
  if (cached) return cached;
  const rnd = mulberry32(zone.props.seed);
  const ko = keepouts(zone);
  const hw = zone.width / 2;
  const hd = zone.depth / 2;
  const props: ZoneProp[] = [];

  const place = (kind: PropKind, count: number, solid: boolean, sMin: number, sMax: number) => {
    let tries = 0;
    let placed = 0;
    while (placed < count && tries < count * 20) {
      tries++;
      const x = (rnd() * 2 - 1) * (hw - 1.5);
      const z = (rnd() * 2 - 1) * (hd - 1.5);
      if (blocked(x, z, ko)) continue;
      props.push({ kind, x, z, s: sMin + rnd() * (sMax - sMin), rot: rnd() * Math.PI * 2, solid });
      placed++;
    }
  };

  // Кайма по периметру (деревья или скалы)
  const border = zone.props.borderTrees || 0;
  const bKind: PropKind = zone.props.borderKind === "rock" ? "rock" : "pine";
  const perim = 2 * (zone.width + zone.depth);
  for (let i = 0; i < border; i++) {
    let t = (i / border) * perim;
    let x: number, z: number;
    if (t < zone.width) { x = -hw + t; z = -hd; }
    else if ((t -= zone.width) < zone.depth) { x = hw; z = -hd + t; }
    else if ((t -= zone.depth) < zone.width) { x = hw - t; z = hd; }
    else { t -= zone.width; x = -hw; z = hd - t; }
    const jx = (rnd() - 0.5) * 1.5;
    const jz = (rnd() - 0.5) * 1.5;
    const px = x + jx, pz = z + jz;
    // Оставляем проход у входов (порталы у края)
    if (zone.interactables.some((it) => (it.x - px) ** 2 + (it.z - pz) ** 2 < 16)) continue;
    props.push({ kind: bKind, x: px, z: pz, s: 1.2 + rnd() * 0.8, rot: rnd() * 6.28, solid: true });
  }

  place("tree", Math.floor(zone.props.trees * 0.45), true, 0.8, 1.4);
  place("pine", Math.ceil(zone.props.trees * 0.55), true, 0.8, 1.5);
  place("rock", zone.props.rocks, true, 0.5, 1.2);
  place("mushroom", zone.props.mushrooms, false, 0.5, 1.3);

  propCache.set(zone.id, props);
  return props;
}

export function getObstacles(zone: ZoneDef): Circle[] {
  const cached = obstacleCache.get(zone.id);
  if (cached) return cached;
  const list: Circle[] = [...(zone.obstacles || [])];
  for (const b of zone.buildings || []) list.push({ x: b.x, z: b.z, r: Math.max(b.w, b.d) * 0.55 });
  for (const p of generateProps(zone)) {
    if (!p.solid) continue;
    const r = p.kind === "rock" ? 0.7 * p.s : 0.45 * p.s;
    list.push({ x: p.x, z: p.z, r });
  }
  for (const i of zone.interactables) {
    if (i.type === "campfire" || i.type === "stash" || i.type === "altar") list.push({ x: i.x, z: i.z, r: 0.8 });
    if (i.type === "merchant") list.push({ x: i.x, z: i.z - 0.6, r: 1.1 });
  }
  obstacleCache.set(zone.id, list);
  return list;
}

/** Движение с коллизиями. Одна реализация для сервера и клиентского предсказания. */
export function moveWithCollision(zone: ZoneDef, x: number, z: number, dx: number, dz: number, dist: number, radius = UNIT_RADIUS): { x: number; z: number } {
  let nx = x + dx * dist;
  let nz = z + dz * dist;
  const obs = getObstacles(zone);
  for (let iter = 0; iter < 2; iter++) {
    for (const o of obs) {
      const ox = nx - o.x;
      const oz = nz - o.z;
      const min = o.r + radius;
      const d2 = ox * ox + oz * oz;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.0001;
        nx = o.x + (ox / d) * min;
        nz = o.z + (oz / d) * min;
      }
    }
  }
  const hw = zone.width / 2 - 0.6;
  const hd = zone.depth / 2 - 0.6;
  nx = Math.max(-hw, Math.min(hw, nx));
  nz = Math.max(-hd, Math.min(hd, nz));
  return { x: nx, z: nz };
}

export function dist2(ax: number, az: number, bx: number, bz: number) {
  return (ax - bx) ** 2 + (az - bz) ** 2;
}
