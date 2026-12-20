import fs from "fs";
import path from "path";
import {
  ChunkField,
  getZone,
  isFree,
  moveWithCollision,
  NavGrid,
  parseChunk,
  shapeSdf,
  sightClear,
  type Interactable,
  type MobSpawn,
  type WorldChunkJson,
  type WorldIndex,
  type ZoneDef,
} from "@twilka/shared";

/**
 * Геометрия зоны для серверной логики. Две реализации:
 *  - LegacyZone — старые «комнаты» из zones.json (подземелье);
 *  - OpenWorld — открытый мир из запечённых чанков (npm run world -- build).
 */
export interface ZoneGeometry {
  id: string;
  name: string;
  instanced: boolean;
  interactables: Interactable[];
  mobSpawns: MobSpawn[];
  expRules?: { softCapLevel: number; reducedMult: number };
  spawnPoint(key?: string): { x: number; z: number };
  defaultCheckpoint(): { x: number; z: number };
  safeAt(x: number, z: number): boolean;
  isFree(x: number, z: number, radius?: number): boolean;
  /** nearest free point (the point itself if free) — spawns, respawns and checkpoints never land inside a model */
  nearestFree(x: number, z: number): { x: number; z: number };
  move(x: number, z: number, dx: number, dz: number, dist: number, radius?: number): { x: number; z: number };
  speedMult(x: number, z: number): number;
  /** только у открытого мира: поиск пути и прямая видимость */
  findPath?(ax: number, az: number, bx: number, bz: number): [number, number][] | null;
  lineClear?(ax: number, az: number, bx: number, bz: number): boolean;
  /** только у открытого мира: прямая видимость глазами героя (docs/SIGHT.md) */
  sightClear?(ax: number, az: number, bx: number, bz: number): boolean;
}

class LegacyZone implements ZoneGeometry {
  readonly id: string;
  readonly name: string;
  readonly instanced: boolean;
  readonly interactables: Interactable[];
  readonly mobSpawns: MobSpawn[];
  readonly expRules?: ZoneDef["expRules"];
  constructor(private zone: ZoneDef) {
    this.id = zone.id;
    this.name = zone.name;
    this.instanced = !!zone.instanced;
    this.interactables = zone.interactables;
    this.mobSpawns = zone.mobSpawns;
    this.expRules = zone.expRules;
  }
  spawnPoint(key?: string) {
    return (key && this.zone.spawnPoints[key]) || this.zone.spawnPoints.default;
  }
  defaultCheckpoint() {
    return this.zone.checkpoint;
  }
  safeAt() {
    return this.zone.safe;
  }
  isFree(x: number, z: number, radius?: number) {
    return isFree(this.zone, x, z, radius);
  }
  nearestFree(x: number, z: number) {
    for (let r = 0; r <= 8; r += 0.5)
      for (let a = 0; a < 16; a++) {
        const px = x + Math.cos((a / 16) * Math.PI * 2) * r, pz = z + Math.sin((a / 16) * Math.PI * 2) * r;
        if (isFree(this.zone, px, pz)) return { x: px, z: pz };
        if (r === 0) break;
      }
    return { x, z };
  }
  move(x: number, z: number, dx: number, dz: number, dist: number, radius?: number) {
    return moveWithCollision(this.zone, x, z, dx, dz, dist, radius);
  }
  speedMult() {
    return 1;
  }
}

export class OpenWorld implements ZoneGeometry {
  readonly id: string;
  readonly name: string;
  readonly instanced: boolean;
  readonly expRules?: ZoneDef["expRules"];
  readonly interactables: Interactable[];
  readonly mobSpawns: MobSpawn[];
  readonly field: ChunkField;
  readonly nav: NavGrid;

  /** zone: a zones.json entry with `world` (dungeon instance); without it — the open world "world" */
  constructor(readonly index: WorldIndex, chunks: ReturnType<typeof parseChunk>[], zone?: ZoneDef) {
    this.id = zone?.id ?? "world";
    this.name = zone?.name ?? index.name;
    this.instanced = !!zone?.instanced;
    this.expRules = zone?.expRules;
    this.field = new ChunkField(index);
    for (const c of chunks) this.field.add(c);
    this.nav = new NavGrid((x, z) => this.field.navAt(x, z), index.res);
    this.interactables = index.interactables.map((i) => ({
      id: i.id,
      type: i.type as Interactable["type"],
      name: i.name,
      action: i.action,
      x: i.x,
      z: i.z,
      radius: i.radius ?? 2.5,
      targetZone: i.targetZone,
      targetSpawn: i.targetSpawn,
      shop: i.shop,
    }));
    this.mobSpawns = index.spawns.map((s) => ({ mobId: s.mob, x: s.x, z: s.z, count: s.count, radius: s.radius, level: s.level, respawnMs: s.respawnMs }));
  }

  static load(dir: string, zone?: ZoneDef): OpenWorld {
    const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")) as WorldIndex;
    const chunks: ReturnType<typeof parseChunk>[] = [];
    for (let cj = 0; cj < index.chunks.z; cj++)
      for (let ci = 0; ci < index.chunks.x; ci++) {
        const id = `${ci}_${cj}`;
        const json = JSON.parse(fs.readFileSync(path.join(dir, "chunks", `${id}.json`), "utf8")) as WorldChunkJson;
        chunks.push(parseChunk(json, fs.readFileSync(path.join(dir, "chunks", `${id}.bin`))));
      }
    return new OpenWorld(index, chunks, zone);
  }

  spawnPoint(key?: string) {
    const p = this.index.playerSpawns.find((s) => s.id === (key || "village")) ?? this.index.playerSpawns.find((s) => s.id === "village") ?? this.index.playerSpawns[0];
    return { x: p.x, z: p.z };
  }
  defaultCheckpoint() {
    return this.spawnPoint();
  }
  regionAt(x: number, z: number) {
    let r: WorldIndex["regions"][number] | null = null;
    for (const reg of this.index.regions) if (shapeSdf(reg.shape, x, z) < 0) r = reg;
    return r;
  }
  safeAt(x: number, z: number) {
    return !!this.regionAt(x, z)?.safe;
  }
  isFree(x: number, z: number) {
    return this.nav.walkable(x, z);
  }
  nearestFree(x: number, z: number) {
    return this.nav.nearestWalkable(x, z) ?? { x, z };
  }
  move(x: number, z: number, dx: number, dz: number, dist: number) {
    return this.nav.move(x, z, dx, dz, dist);
  }
  speedMult(x: number, z: number) {
    return this.nav.speedMult(x, z);
  }
  findPath(ax: number, az: number, bx: number, bz: number) {
    return this.nav.findPath(ax, az, bx, bz);
  }
  lineClear(ax: number, az: number, bx: number, bz: number) {
    return this.nav.lineClear(ax, az, bx, bz);
  }
  sightClear(ax: number, az: number, bx: number, bz: number) {
    return sightClear(this.field, this.index.waters, ax, az, bx, bz);
  }
}

const cache = new Map<string, ZoneGeometry>();
export const WORLD_DIR = process.env.WORLD_DIR || path.resolve(__dirname, "../../client/public/world");
/** instances built by `npm run world -- build --world <id>` (dungeon floors) */
export const WORLDS_DIR = process.env.WORLDS_DIR || path.resolve(__dirname, "../../client/public/worlds");

export function getGeometry(zoneId: string): ZoneGeometry | undefined {
  const hit = cache.get(zoneId);
  if (hit) return hit;
  let g: ZoneGeometry | undefined;
  if (zoneId === "world") {
    if (!fs.existsSync(path.join(WORLD_DIR, "index.json"))) {
      console.error(`[world] no world data in ${WORLD_DIR} — run: npm run world -- build`);
      return undefined;
    }
    g = OpenWorld.load(WORLD_DIR);
    console.log(`[world] loaded “${g.name}”: ${(g as OpenWorld).field.chunks.size} chunks, ${g.mobSpawns.length} spawns`);
  } else {
    const z = getZone(zoneId);
    if (z?.world) {
      const dir = path.join(WORLDS_DIR, z.world);
      if (!fs.existsSync(path.join(dir, "index.json"))) {
        console.error(`[world] no data for ${z.world} in ${WORLDS_DIR} — run: npm run world -- build --world ${z.world}`);
        return undefined;
      }
      g = OpenWorld.load(dir, z);
      console.log(`[world] loaded zone “${zoneId}” from ${z.world}: ${(g as OpenWorld).field.chunks.size} chunks, ${g.mobSpawns.length} spawns`);
    } else if (z) g = new LegacyZone(z);
  }
  if (g) cache.set(zoneId, g);
  return g;
}
