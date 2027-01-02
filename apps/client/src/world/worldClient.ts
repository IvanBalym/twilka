import { create } from "zustand";
import { ChunkField, NavGrid, parseChunk, shapeSdf, type WorldChunkJson, type WorldIndex } from "@twilka/shared";
import { CAMERA_DISTANCE, CAMERA_PITCH_DEG, CAMERA_ZOOM } from "@twilka/shared";
import { prepare } from "./flora/paint";
import type { ZoneView } from "../scene/zoneView";
import { shapeWeight } from "../scene/zoneView";

/**
 * Клиент открытого мира: индекс, подгрузка чанков вокруг героя, высота и навигация.
 * Данные лежат в /world (собирает `npm run world -- build`).
 */

const BASE = ((import.meta.env.VITE_WORLD_URL as string | undefined) || "/world").replace(/\/$/, "");
/** instances (dungeon floors): /worlds/<id> */
const WORLDS_BASE = ((import.meta.env.VITE_WORLDS_URL as string | undefined) || "/worlds").replace(/\/$/, "");
/** the open world's id; instances use their own (zones.json → world) */
export const OPEN_WORLD_ID = "world";
/** чанки в этом радиусе (в чанках) держим загруженными */
export const LOAD_RADIUS = 2;
/** в этом радиусе — полная детализация ландшафта */
export const FULL_LOD_RADIUS = 1;

interface WorldStore {
  ready: boolean;
  /** which world is loaded: "world" or an instance id */
  id: string | null;
  /** загруженные чанки и их LOD (1 — полный шаг, 2 — через узел) */
  chunks: { id: string; lod: 1 | 2 }[];
}

export const useWorld = create<WorldStore>(() => ({ ready: false, id: null, chunks: [] }));

class WorldClient {
  index: WorldIndex | null = null;
  field: ChunkField | null = null;
  nav: NavGrid | null = null;
  private loading = new Map<string, Promise<void>>();
  private center = "";
  private id: string | null = null;
  private base = BASE;

  /** Load a world (index only; chunks stream in around the hero). Switching worlds drops the old one. */
  async init(id: string = OPEN_WORLD_ID) {
    if (this.index && this.id === id) return;
    const base = id === OPEN_WORLD_ID ? BASE : `${WORLDS_BASE}/${id}`;
    const paint = prepare(); // textures of the ground and plants, while the index is loading
    const res = await fetch(`${base}/index.json`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`No world data for ${id} (${res.status}). Run npm run world -- build${id === OPEN_WORLD_ID ? "" : ` --world ${id}`}`);
    const index = (await res.json()) as WorldIndex;
    await paint;
    this.id = id;
    this.base = base;
    this.index = index;
    this.field = new ChunkField(index);
    this.nav = new NavGrid((x, z) => this.field!.navAt(x, z), index.res);
    this.loading = new Map();
    this.center = "";
    useWorld.setState({ ready: true, id, chunks: [] });
  }

  private chunkCoords(x: number, z: number) {
    const ix = this.index!;
    return [Math.floor((x - ix.bounds[0]) / ix.chunkSize), Math.floor((z - ix.bounds[1]) / ix.chunkSize)] as const;
  }

  private load(ci: number, cj: number) {
    const ix = this.index!;
    if (ci < 0 || cj < 0 || ci >= ix.chunks.x || cj >= ix.chunks.z) return Promise.resolve();
    const id = `${ci}_${cj}`;
    if (this.field!.chunks.has(id)) return Promise.resolve();
    const pending = this.loading.get(id);
    if (pending) return pending;
    const field = this.field!;
    const base = this.base;
    const p = (async () => {
      const [j, b] = await Promise.all([
        fetch(`${base}/chunks/${id}.json`).then((r) => r.json() as Promise<WorldChunkJson>),
        fetch(`${base}/chunks/${id}.bin`).then((r) => r.arrayBuffer()),
      ]);
      // the world may have been switched while this chunk was loading
      if (field === this.field) field.add(parseChunk(j, b));
    })()
      .catch((e) => console.error("chunk", id, e))
      .finally(() => this.loading.delete(id));
    this.loading.set(id, p);
    return p;
  }

  /**
   * Подгрузить чанки вокруг точки, выгрузить дальние. Сначала ближайшие —
   * героя можно двигать, как только загружен его чанк.
   */
  async ensureAround(x: number, z: number, force = false) {
    if (!this.index || !this.field) return;
    const [ci, cj] = this.chunkCoords(x, z);
    const key = `${ci}_${cj}`;
    if (!force && key === this.center) return;
    this.center = key;
    const want: [number, number, number][] = [];
    for (let dj = -LOAD_RADIUS; dj <= LOAD_RADIUS; dj++)
      for (let di = -LOAD_RADIUS; di <= LOAD_RADIUS; di++) want.push([ci + di, cj + dj, Math.max(Math.abs(di), Math.abs(dj))]);
    want.sort((a, b) => a[2] - b[2]);
    // выгружаем то, что дальше радиуса + 1 (с запасом, чтобы не дёргать на границе)
    for (const [id, c] of this.field.chunks) if (Math.max(Math.abs(c.ci - ci), Math.abs(c.cj - cj)) > LOAD_RADIUS + 1) this.field.chunks.delete(id);
    await this.load(want[0][0], want[0][1]);
    this.publish(ci, cj);
    await Promise.all(want.slice(1).map(([a, b]) => this.load(a, b)));
    if (this.center === key) this.publish(ci, cj);
  }

  private publish(ci: number, cj: number) {
    const list: WorldStore["chunks"] = [];
    for (const c of this.field!.chunks.values()) {
      const d = Math.max(Math.abs(c.ci - ci), Math.abs(c.cj - cj));
      if (d <= LOAD_RADIUS) list.push({ id: c.id, lod: d <= FULL_LOD_RADIUS ? 1 : 2 });
    }
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    const prev = useWorld.getState().chunks;
    if (prev.length !== list.length || prev.some((p, i) => p.id !== list[i].id || p.lod !== list[i].lod)) useWorld.setState({ chunks: list });
  }

  heightAt = (x: number, z: number) => (this.field ? this.field.heightAt(x, z) : 0);

  regionName(x: number, z: number): string | null {
    if (!this.index) return null;
    let name: string | null = null;
    for (const r of this.index.regions) if (shapeSdf(r.shape, x, z) < 0) name = r.name;
    return name;
  }

  view(): ZoneView {
    const ix = this.index!;
    const spawn = ix.playerSpawns.find((s) => s.id === "village" || s.id === "default") ?? ix.playerSpawns[0];
    return {
      move: (x, z, dx, dz, dist) => this.nav!.move(x, z, dx, dz, dist),
      speedMult: (x, z) => this.nav!.speedMult(x, z),
      interactables: ix.interactables.map((i) => ({ ...i, type: i.type as never, radius: i.radius ?? 2.5 })),
      defaultPos: { x: spawn.x, z: spawn.z },
      regionName: (x, z) => this.regionName(x, z),
      camera(x, z) {
        let distance = CAMERA_DISTANCE;
        let pitch = CAMERA_PITCH_DEG;
        for (const c of ix.cameraRegions) {
          const w = shapeWeight(c.shape, x, z);
          if (w > 0) {
            distance += (c.distance * CAMERA_ZOOM - distance) * w;
            pitch += (c.pitch - pitch) * w;
          }
        }
        return { distance, pitch };
      },
    };
  }
}

export const worldClient = new WorldClient();
