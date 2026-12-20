/**
 * Tiled bridge: recipes → world/tiled/world.tmj (a map the user opens in Tiled as a view and a guide for Claude).
 * Recipes stay the source of truth; `world tiled-import` (next step) maps edits back by the `step` property.
 *
 * Pixel space: px = (x − minX) · ppm, py = (z − minZ) · ppm (z is south, so north is up as in the game previews).
 * Grid: one tile = 3.5 m (cliff step). Object id = (layer index + 1) · 1000 + step index; the `step` property is the
 * index in the recipe's `steps` (or in world.jsonc `steps` for the "world" layer).
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { Baked } from "./bake";
import type { Shape, Vec } from "./geom";
import type { RegionRecipe, Step } from "./library";
import { renderPreview } from "./preview";

type Prop = { name: string; type: "string" | "int" | "float" | "bool"; value: string | number | boolean };
interface TObject {
  id: number;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  visible: boolean;
  point?: boolean;
  ellipse?: boolean;
  polygon?: { x: number; y: number }[];
  polyline?: { x: number; y: number }[];
  properties?: Prop[];
}

/** Layer colours by kind of step (Tiled draws objects in the layer colour) */
const LAYER_COLORS = ["#ffd166", "#06d6a0", "#ef476f", "#118ab2", "#f78c6b", "#c77dff", "#90be6d"];

/** Step fields that become the shape of the object (everything else goes to properties) */
const GEOMETRY_KEYS = new Set(["at", "shape", "spline", "from", "to", "within"]);

const r3 = (v: number) => Math.round(v * 1000) / 1000;

function prop(name: string, value: unknown): Prop {
  if (typeof value === "boolean") return { name, type: "bool", value };
  if (typeof value === "number") return { name, type: Number.isInteger(value) ? "int" : "float", value };
  if (typeof value === "string") return { name, type: "string", value };
  return { name, type: "string", value: JSON.stringify(value) };
}

export interface TiledOptions {
  ppm: number;
  tile: number;
}

/** Short hash of a recipe file: import refuses groups whose recipe changed after the export */
export function fileHash(file: string) {
  return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 12);
}

/** Recipe files in export order: group index gi ↔ object ids (gi + 1) · 1000 + step */
export function tiledGroups(recipes: RegionRecipe[], worldSteps: Step[]) {
  return [
    { name: "world", steps: worldSteps, region: undefined as RegionRecipe["region"] | undefined, file: "world.jsonc" },
    ...recipes.map((r) => ({ name: r.region.id, steps: r.steps, region: r.region as RegionRecipe["region"] | undefined, file: `regions/${r.region.id}.jsonc` })),
  ];
}

export function exportTiled(b: Baked, recipes: RegionRecipe[], worldSteps: Step[], worldDir: string, opt: TiledOptions = { ppm: 8, tile: 3.5 }) {
  const outDir = path.join(worldDir, "tiled");
  const [minX, minZ, maxX, maxZ] = b.model.def.bounds;
  const { ppm, tile } = opt;
  const px = (x: number) => r3((x - minX) * ppm);
  const py = (z: number) => r3((z - minZ) * ppm);
  const tilePx = Math.round(tile * ppm);
  const widthTiles = Math.ceil((maxX - minX) / tile);
  const heightTiles = Math.ceil((maxZ - minZ) / tile);

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "full.png"), renderPreview(b, "full", { ppm }));

  const base = (id: number, type: string, name: string): TObject => ({ id, name, type, x: 0, y: 0, width: 0, height: 0, rotation: 0, visible: true });

  /** Object with the geometry of a shape; null for shapes Tiled can't draw (all, noise) */
  const shapeObject = (o: TObject, shape: Shape): TObject | null => {
    if (shape === "all" || "all" in shape) return null;
    if ("circle" in shape) {
      const [cx, cz, r] = shape.circle;
      return { ...o, x: px(cx - r), y: py(cz - r), width: r3(2 * r * ppm), height: r3(2 * r * ppm), ellipse: true };
    }
    if ("rect" in shape) {
      const [x1, z1, x2, z2] = shape.rect;
      return { ...o, x: px(Math.min(x1, x2)), y: py(Math.min(z1, z2)), width: r3(Math.abs(x2 - x1) * ppm), height: r3(Math.abs(z2 - z1) * ppm) };
    }
    if ("polygon" in shape) return polyObject(o, shape.polygon, "polygon");
    if ("spline" in shape) {
      const p = polyObject(o, shape.spline, "polyline");
      p.properties = [...(p.properties || []), prop("width", shape.width)];
      return p;
    }
    return null;
  };

  const polyObject = (o: TObject, pts: Vec[], kind: "polygon" | "polyline"): TObject => {
    const [ox, oz] = pts[0];
    return { ...o, x: px(ox), y: py(oz), [kind]: pts.map(([x, z]) => ({ x: r3((x - ox) * ppm), y: r3((z - oz) * ppm) })) };
  };

  const pointObject = (o: TObject, at: Vec): TObject => ({ ...o, x: px(at[0]), y: py(at[1]), point: true });

  /** One recipe step → Tiled object (or null when the step has no position) */
  const stepObject = (step: Step, idx: number, id: number): TObject | null => {
    const key = Object.keys(step)[0];
    const v = (step as Record<string, any>)[key] as Record<string, any>;
    const name = String(v.model ?? v.id ?? v.mob ?? v.set ?? v.biome ?? v.material ?? (key === "cliff" ? `level ${v.level}` : ""));
    let o: TObject | null = base(id, key, name);
    switch (key) {
      case "clearing":
      case "hill":
        o = shapeObject(o, { circle: [v.at[0], v.at[1], v.radius] });
        break;
      case "ramp":
        o = polyObject(o, [v.from, v.to], "polyline");
        break;
      case "path":
        o = polyObject(o, v.spline, "polyline");
        break;
      case "spawns_from_biome":
        o = v.within ? shapeObject(o, v.within) : null;
        break;
      default:
        if (v.shape) o = shapeObject(o, v.shape);
        else if (v.at) o = pointObject(o, v.at);
        else o = null;
    }
    if (!o) return null;
    const props: Prop[] = [prop("step", idx)];
    for (const [k, val] of Object.entries(v)) {
      if (GEOMETRY_KEYS.has(k) || ((key === "clearing" || key === "hill") && k === "radius")) continue;
      props.push(prop(k, val));
    }
    // circles keep their radius readable without measuring the ellipse
    if (key === "clearing" || key === "hill") props.push(prop("radius", v.radius));
    // rot stays a property (degrees): Tiled ignores rotation on point objects
    o.properties = [...props, ...(o.properties || [])];
    return o;
  };

  const layers: Record<string, unknown>[] = [
    { id: 1, name: "preview", type: "imagelayer", image: "full.png", x: 0, y: 0, offsetx: 0, offsety: 0, opacity: 1, visible: true, locked: true, repeatx: false, repeaty: false },
  ];
  let layerId = 2;
  let nextObjectId = 1;

  let objectCount = 0;
  const objectLayer = (name: string, objects: TObject[], extra: Prop[], color: string, visible = true) => {
    for (const o of objects) nextObjectId = Math.max(nextObjectId, o.id + 1);
    objectCount += objects.length;
    return { id: layerId++, name, type: "objectgroup", draworder: "index", x: 0, y: 0, opacity: 1, visible, color, objects, properties: extra };
  };
  const addLayer = (name: string, objects: TObject[], extra: Prop[], color: string) => layers.push(objectLayer(name, objects, extra, color));

  const groups = tiledGroups(recipes, worldSteps);
  // Each recipe → group layer "<region>" with sublayers "terrain" (areas, lines) and "objects" (points)
  groups.forEach((g, gi) => {
    const terrain: TObject[] = [];
    const points: TObject[] = [];
    const idBase = (gi + 1) * 1000;
    if (g.region) {
      const { shape, ...rest } = g.region;
      const ro = shapeObject(base(idBase + 999, "region", g.region.name), shape);
      if (ro) {
        ro.properties = [prop("step", -1), ...Object.entries(rest).map(([k, val]) => prop(k, val))];
        terrain.push(ro);
      }
    }
    g.steps.forEach((s, i) => {
      const o = stepObject(s, i, idBase + i);
      if (o) (o.point ? points : terrain).push(o);
    });
    const color = LAYER_COLORS[gi % LAYER_COLORS.length];
    const groupId = layerId++;
    layers.push({
      id: groupId, name: g.name, type: "group", x: 0, y: 0, opacity: 1, visible: true, properties: [prop("file", g.file), prop("group", gi), prop("hash", fileHash(path.join(worldDir, g.file)))],
      layers: [objectLayer("terrain", terrain, [], color), objectLayer("objects", points, [], color)],
    });
  });
  // Free layer for the user: text/points/shapes here are read by Claude as tasks. Kept across re-exports.
  const file = path.join(outDir, "world.tmj");
  let notes: TObject[] = [];
  if (fs.existsSync(file)) {
    const old = JSON.parse(fs.readFileSync(file, "utf8")) as { layers?: { name: string; objects?: TObject[] }[] };
    notes = old.layers?.find((l) => l.name === "notes")?.objects ?? [];
  }
  const firstNoteId = (groups.length + 1) * 1000;
  notes = notes.map((o, i) => (o.id < firstNoteId ? { ...o, id: firstNoteId + 500 + i } : o));
  addLayer("notes", notes, [prop("file", "")], "#ffffff");

  const map = {
    type: "map",
    version: "1.10",
    tiledversion: "1.12.2",
    orientation: "orthogonal",
    renderorder: "right-down",
    infinite: false,
    width: widthTiles,
    height: heightTiles,
    tilewidth: tilePx,
    tileheight: tilePx,
    nextlayerid: layerId,
    nextobjectid: Math.max(nextObjectId, firstNoteId),
    tilesets: [],
    layers,
    properties: [
      prop("bounds", [minX, minZ, maxX, maxZ]),
      prop("ppm", ppm),
      prop("tile_m", tile),
      prop("note", "Generated by `npm run world -- tiled`. px = (x − minX)·ppm, py = (z − minZ)·ppm. Recipes are the source of truth."),
    ],
  };
  fs.writeFileSync(file, JSON.stringify(map, null, 1) + "\n");
  return { file, objects: objectCount, layers: layers.length };
}
