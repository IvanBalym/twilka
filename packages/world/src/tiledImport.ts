/**
 * Tiled → recipes: reads world/tiled/world.tmj (written by `world tiled`, then edited in Tiled) and patches the
 * recipe .jsonc files in place. Only the text of changed steps is rewritten, so comments and the layout of other
 * lines survive.
 *
 * Matching: object id = (group index + 1) · 1000 + step (999 = region shape). An object found in its own group is a
 * kept step (moved / reshaped / properties edited); a step whose object is gone is deleted; an object without a
 * matching id (new in Tiled, copy-pasted, or dragged into another region's group) is added to the group it is in,
 * with the step type taken from the object's class. The `notes` layer is not imported: it is printed as tasks.
 * A group whose recipe changed after the export (hash mismatch) is skipped unless `force`.
 */
import fs from "fs";
import path from "path";
import type { Shape, Vec } from "./geom";
import type { RegionRecipe, Step } from "./library";
import { fileHash, tiledGroups } from "./tiled";

// ---------------- Tiled JSON ----------------

interface TProp {
  name: string;
  type?: string;
  value: unknown;
}
interface TObj {
  id: number;
  name?: string;
  type?: string;
  class?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  rotation?: number;
  point?: boolean;
  ellipse?: boolean;
  polygon?: { x: number; y: number }[];
  polyline?: { x: number; y: number }[];
  text?: { text: string };
  properties?: TProp[];
}
interface TLayer {
  name: string;
  type: string;
  objects?: TObj[];
  layers?: TLayer[];
  properties?: TProp[];
}

const STEP_TYPES = new Set([
  "paint_biome", "cliff", "ramp", "hill", "flatten", "water", "path", "clearing", "place", "scatter", "light", "emitter", "decal", "decals",
  "interactable", "building", "spawn", "spawns_from_biome", "player_spawn", "camera_region",
]);
/** Step types whose geometry is `at` + `radius` (a Tiled ellipse) */
const CIRCLE_AT = new Set(["clearing", "hill"]);

const propsOf = (x: { properties?: TProp[] }) => Object.fromEntries((x.properties || []).map((p) => [p.name, p.value]));
const objectsOf = (l: TLayer): TObj[] => [...(l.objects || []), ...(l.layers || []).flatMap(objectsOf)];
const r2 = (v: number) => Math.round(v * 100) / 100;

// ---------------- JSONC spans ----------------

interface Node {
  start: number;
  end: number;
  obj?: Record<string, Node>;
  arr?: Node[];
}

/** Minimal JSONC parser that keeps the text span of every value */
function parseSpans(text: string): Node {
  let i = 0;
  const ws = () => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (text.startsWith("//", i)) while (i < text.length && text[i] !== "\n") i++;
      else if (text.startsWith("/*", i)) i = text.indexOf("*/", i) + 2;
      else return;
    }
  };
  const str = () => {
    const s = i;
    i++;
    while (text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    i++;
    return JSON.parse(text.slice(s, i)) as string;
  };
  const value = (): Node => {
    ws();
    const start = i;
    if (text[i] === "{") {
      i++;
      const obj: Record<string, Node> = {};
      for (;;) {
        ws();
        if (text[i] === "}") break;
        const k = str();
        ws();
        i++; // :
        obj[k] = value();
        ws();
        if (text[i] === ",") i++;
      }
      i++;
      return { start, end: i, obj };
    }
    if (text[i] === "[") {
      i++;
      const arr: Node[] = [];
      for (;;) {
        ws();
        if (text[i] === "]") break;
        arr.push(value());
        ws();
        if (text[i] === ",") i++;
      }
      i++;
      return { start, end: i, arr };
    }
    if (text[i] === '"') {
      str();
      return { start, end: i };
    }
    while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
    return { start, end: i };
  };
  return value();
}

/** Compact one-line JSON in the recipes' style: `{ "a": [1, 2], "b": "x" }` */
export function fmt(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(fmt).join(", ")}]`;
  if (v && typeof v === "object") {
    const e = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
    return e.length ? `{ ${e.map(([k, x]) => `${JSON.stringify(k)}: ${fmt(x)}`).join(", ")} }` : "{}";
  }
  return JSON.stringify(v);
}

/** rect corners in any order → [minX, minZ, maxX, maxZ] */
const normRect = (r: number[]) => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];

/** Numbers equal within 2 cm, recursively (rects compare by their corners in any order) */
function same(a: unknown, b: unknown): boolean {
  const ra = (a as { rect?: number[] })?.rect, rb = (b as { rect?: number[] })?.rect;
  if (Array.isArray(ra) && Array.isArray(rb)) return same(normRect(ra), normRect(rb));
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 0.02;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, k) => same(x, b[k]));
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a as object), kb = Object.keys(b as object);
    return ka.length === kb.length && ka.every((k) => same((a as any)[k], (b as any)[k]));
  }
  return a === b;
}

// ---------------- import ----------------

export interface ImportResult {
  changes: string[];
  warnings: string[];
  notes: string[];
  written: string[];
}

export function importTiled(worldDir: string, recipes: RegionRecipe[], worldSteps: Step[], opt: { dry?: boolean; force?: boolean } = {}): ImportResult {
  const map = JSON.parse(fs.readFileSync(path.join(worldDir, "tiled", "world.tmj"), "utf8")) as { layers: TLayer[]; properties?: TProp[] };
  const mp = propsOf(map);
  const [minX, minZ] = JSON.parse(String(mp.bounds)) as number[];
  const ppm = Number(mp.ppm);
  const res: ImportResult = { changes: [], warnings: [], notes: [], written: [] };

  const wx = (p: number) => r2(p / ppm + minX);
  const wz = (p: number) => r2(p / ppm + minZ);
  /** Tiled object vertices in world metres (Tiled rotates clockwise about the object origin) */
  const verts = (o: TObj, pts: { x: number; y: number }[]): Vec[] => {
    const a = ((o.rotation || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    return pts.map((p) => [wx(o.x + p.x * c - p.y * s), wz(o.y + p.x * s + p.y * c)] as Vec);
  };
  const objShape = (o: TObj, label: string, width?: number): Exclude<Shape, "all"> | null => {
    if (o.ellipse) {
      const w = o.width || 0, h = o.height || 0;
      if (Math.abs(w - h) > 0.5) res.warnings.push(`${label}: ellipse ${r2(w / ppm)}×${r2(h / ppm)} m → circle (mean radius)`);
      return { circle: [wx(o.x + w / 2), wz(o.y + h / 2), r2((w + h) / 4 / ppm)] };
    }
    if (o.polygon) return { polygon: verts(o, o.polygon) };
    if (o.polyline) return { spline: verts(o, o.polyline), width: width ?? 4 };
    if (o.point) return null;
    if (o.rotation) return { polygon: verts(o, [{ x: 0, y: 0 }, { x: o.width!, y: 0 }, { x: o.width!, y: o.height! }, { x: 0, y: o.height! }]) };
    return { rect: [wx(o.x), wz(o.y), wx(o.x + (o.width || 0)), wz(o.y + (o.height || 0))] };
  };

  /** Step body from a Tiled object: geometry from the object, other fields from its properties */
  const stepFromObject = (key: string, o: TObj, orig: Record<string, any> | undefined, label: string): Record<string, any> | null => {
    const props = propsOf(o);
    delete props.step;
    const body: Record<string, any> = {};
    // keep the original key order, then new keys
    const keys = [...Object.keys(orig || {}), ...Object.keys(props).filter((k) => !(orig && k in orig))];
    for (const k of keys) {
      if (k in props) {
        let v = props[k];
        const wasString = orig ? typeof orig[k] === "string" : false;
        if (typeof v === "string" && !wasString && /^[[{]/.test(v.trim())) {
          try { v = JSON.parse(v); } catch { res.warnings.push(`${label}: property ${k} is not valid JSON, kept as text`); }
        }
        body[k] = v;
      } else if (orig && k in orig) body[k] = orig[k]; // geometry fields (filled below) and fields Tiled never had
    }
    const geo = (o.point ? "point" : o.ellipse ? "ellipse" : o.polyline ? "polyline" : o.polygon ? "polygon" : "rect");
    if (CIRCLE_AT.has(key)) {
      const sh = objShape(o, label);
      if (!sh || !("circle" in sh)) return warn(`${label}: ${key} needs an ellipse, got ${geo}`);
      body.at = [sh.circle[0], sh.circle[1]];
      body.radius = sh.circle[2];
    } else if (key === "ramp") {
      if (!o.polyline || o.polyline.length !== 2) return warn(`${label}: ramp needs a 2-point polyline`);
      [body.from, body.to] = verts(o, o.polyline);
    } else if (key === "path") {
      if (!o.polyline) return warn(`${label}: path needs a polyline`);
      body.spline = verts(o, o.polyline);
    } else if (o.point) {
      body.at = [wx(o.x), wz(o.y)];
    } else {
      const field = key === "spawns_from_biome" ? "within" : "shape";
      const origShape = orig?.[field];
      const sh = objShape(o, label, origShape && typeof origShape === "object" && "spline" in origShape ? (props.width as number) ?? origShape.width : (props.width as number));
      if (!sh) return warn(`${label}: no shape`);
      if ("spline" in sh) delete body.width;
      body[field] = sh;
      delete body.at;
    }
    // unchanged geometry keeps the recipe's exact numbers
    if (orig) for (const k of Object.keys(body)) if (k in orig && same(body[k], orig[k])) body[k] = orig[k];
    return body;
  };
  const warn = (t: string) => {
    res.warnings.push(t);
    return null;
  };

  /** Was this step drawn in Tiled at export time (same rule as the exporter) */
  const exported = (step: Step) => {
    const key = Object.keys(step)[0];
    const v = (step as Record<string, any>)[key];
    const drawable = (s: Shape | undefined) => !!s && s !== "all" && !("all" in s) && !("noise" in s);
    if (CIRCLE_AT.has(key) || key === "ramp" || key === "path") return true;
    if (key === "spawns_from_biome") return drawable(v.within);
    return v.shape ? drawable(v.shape) : !!v.at;
  };

  const groups = tiledGroups(recipes, worldSteps);
  const layers = map.layers;
  const notesLayer = layers.find((l) => l.name === "notes");
  for (const o of notesLayer?.objects || []) {
    const p = propsOf(o);
    const text = o.text?.text ?? (p.text as string) ?? o.name ?? "";
    const where = o.point ? `(${wx(o.x)}, ${wz(o.y)})` : `area from (${wx(o.x)}, ${wz(o.y)}) ${r2((o.width || 0) / ppm)}×${r2((o.height || 0) / ppm)} m`;
    res.notes.push(`${where}: ${text || "(no text)"}`);
  }

  // every recipe object by id, wherever the user dragged it
  const byLayer = new Map<number, TObj[]>();
  for (const l of layers) {
    if (l.type !== "group") continue;
    const gi = Number(propsOf(l).group);
    byLayer.set(gi, objectsOf(l));
  }

  groups.forEach((g, gi) => {
    const layer = layers.find((l) => l.type === "group" && Number(propsOf(l).group) === gi);
    if (!layer) return void res.warnings.push(`${g.file}: no group in world.tmj — skipped (re-export)`);
    const file = path.join(worldDir, g.file);
    if (propsOf(layer).hash !== fileHash(file) && !opt.force) {
      return void res.warnings.push(`${g.file}: changed since the export — skipped. Re-export (world tiled) or use --force`);
    }
    const text = fs.readFileSync(file, "utf8");
    const root = parseSpans(text);
    const stepsNode = root.obj?.steps;
    const edits: { start: number; end: number; text: string }[] = [];
    const objs = byLayer.get(gi) || [];
    const own = new Map<number, TObj>();
    const added: TObj[] = [];
    for (const o of objs) {
      const src = Math.floor(o.id / 1000) - 1;
      const step = Number(propsOf(o).step);
      if (src === gi && Number.isInteger(step) && (o.id % 1000 === (step < 0 ? 999 : step))) own.set(step, o);
      else added.push(o);
    }

    // region shape and fields
    if (g.region) {
      const o = own.get(-1);
      const rn = root.obj?.region;
      if (o && rn?.obj) {
        const sh = objShape(o, `${g.name} region`);
        if (sh && rn.obj.shape && !same(sh, g.region.shape)) {
          edits.push({ start: rn.obj.shape.start, end: rn.obj.shape.end, text: fmt(sh) });
          res.changes.push(`${g.file}: region shape`);
        }
        const p = propsOf(o);
        for (const [k, node] of Object.entries(rn.obj)) {
          if (k === "shape" || !(k in p)) continue;
          const orig = (g.region as Record<string, unknown>)[k];
          let v = p[k];
          if (typeof v === "string" && typeof orig !== "string") try { v = JSON.parse(v); } catch { /* keep */ }
          if (!same(v, orig)) {
            edits.push({ start: node.start, end: node.end, text: fmt(v) });
            res.changes.push(`${g.file}: region.${k} ${fmt(orig)} → ${fmt(v)}`);
          }
        }
      }
    }

    // kept and deleted steps
    const arr = stepsNode?.arr || [];
    const deleted = new Set<number>();
    g.steps.forEach((step, i) => {
      if (!exported(step)) return;
      const key = Object.keys(step)[0];
      const orig = (step as Record<string, any>)[key];
      const label = `${g.file} #${i} ${key} ${orig.model ?? orig.id ?? orig.mob ?? orig.set ?? ""}`.trim();
      const o = own.get(i);
      if (!o) {
        deleted.add(i);
        res.changes.push(`${label}: removed`);
        return;
      }
      const cls = o.type || o.class || key;
      if (cls !== key) res.warnings.push(`${label}: class changed to "${cls}" — ignored (delete and add a new object instead)`);
      const body = stepFromObject(key, o, orig, label);
      if (!body || same(body, orig)) return;
      const what = Object.keys({ ...orig, ...body }).filter((k) => !same(body[k], orig[k]));
      edits.push({ start: arr[i].start, end: arr[i].end, text: fmt({ [key]: body }) });
      res.changes.push(`${label}: ${what.map((k) => `${k} ${fmt(orig[k])} → ${fmt(body[k])}`).join("; ")}`);
    });

    // deletions: cut the element with its separator and line
    let tail = arr.length; // first index of the deleted run at the end of `steps`
    while (tail > 0 && deleted.has(tail - 1)) tail--;
    for (const i of [...deleted].sort((a, b) => a - b)) {
      if (i >= tail) continue;
      const el = arr[i];
      const comma = text.indexOf(",", el.end);
      let end = comma + 1;
      while (end < text.length && (text[end] === " " || text[end] === "\t")) end++;
      if (text[end] === "\n") end++;
      let start = el.start;
      const ls = text.lastIndexOf("\n", start - 1) + 1;
      if (/^\s*$/.test(text.slice(ls, start))) start = ls;
      edits.push({ start, end, text: "" });
    }
    if (tail < arr.length) {
      // drop the comma after the last kept element and everything up to the end of the last element
      const from = tail > 0 ? text.indexOf(",", arr[tail - 1].end) : stepsNode!.start + 1;
      edits.push({ start: from, end: arr[arr.length - 1].end, text: "" });
    }

    // additions: appended to the end of `steps`
    const newSteps: string[] = [];
    for (const o of added) {
      const cls = o.type || o.class || "";
      const label = `${g.file} new ${cls || "object"} ${o.name || ""} (id ${o.id})`.trim();
      if (!STEP_TYPES.has(cls)) {
        res.warnings.push(`${label}: class must be a step type (place, spawn, light, …) — skipped`);
        continue;
      }
      // a copy dragged in from another group keeps that step's fields as the base
      const src = Math.floor(o.id / 1000) - 1;
      const srcStep = groups[src]?.steps[Number(propsOf(o).step)] as Record<string, any> | undefined;
      const base = srcStep && Object.keys(srcStep)[0] === cls ? srcStep[cls] : undefined;
      const body = stepFromObject(cls, o, base, label);
      if (!body) continue;
      if (cls === "place" && !body.model) body.model = o.name;
      // recipe style: identity first, then position, then the rest
      const first = ["model", "id", "type", "mob", "set", "at"].filter((k) => k in body);
      const ordered = Object.fromEntries([...first, ...Object.keys(body).filter((k) => !first.includes(k))].map((k) => [k, body[k]]));
      newSteps.push(fmt({ [cls]: ordered }));
      res.changes.push(`${label}: added`);
    }
    if (newSteps.length && stepsNode) {
      const last = arr.length ? arr[arr.length - 1] : null;
      const lineStart = last ? text.lastIndexOf("\n", last.start - 1) + 1 : stepsNode.start;
      const indent = last ? text.slice(lineStart, last.start).match(/^\s*/)![0] : "    ";
      // after the last kept element (the deleted tail is cut separately)
      const pos = tail > 0 ? arr[tail - 1].end : stepsNode.start + 1;
      const sep = tail > 0 ? ",\n" : "\n";
      edits.push({ start: pos, end: pos, text: sep + `${indent}// added in Tiled\n` + newSteps.map((s) => indent + s).join(",\n") });
    }

    if (!edits.length) return;
    edits.sort((a, b) => b.start - a.start || b.end - a.end);
    let out = text;
    for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
    if (!opt.dry) {
      fs.writeFileSync(file, out);
      res.written.push(g.file);
    }
  });
  return res;
}
