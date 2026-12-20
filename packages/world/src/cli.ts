#!/usr/bin/env node
/**
 * world — сборка открытого мира из рецептов.
 *
 *   world build                 рецепты → apps/client/public/world + превью + проверки
 *   world build --all           открытый мир и все инстансы (world/instances/<id>)
 *   … --world <id>              любая команда для инстанса: world/instances/<id> → apps/client/public/worlds/<id>
 *   world preview [--layer full|biome|height|walk|ground] [--at x,z --radius r] [--ppm 8] [--out file.png]
 *   world validate              только проверки
 *   world inspect --at x,z      что в точке
 *   world stats                 бюджеты по чанкам
 *   world tiled-import [--dry] [--force]  world/tiled/world.tmj → правки рецептов, проверки, повторный экспорт
 *   world tiled [--ppm 8]       рецепты → world/tiled/world.tmj + full.png (вид для Tiled; слой notes сохраняется)
 */
import fs from "fs";
import os from "os";
import path from "path";
import { bake, type Baked } from "./bake";
import { WorldModel } from "./fields";
import { loadEdits, loadLibrary, loadWorld } from "./library";
import { writeOutput, type ChunkStat } from "./output";
import { renderPreview, type Layer } from "./preview";
import { exportTiled } from "./tiled";
import { importTiled } from "./tiledImport";
import { inspectAt, validate } from "./validate";

function findRoot(start: string) {
  let d = start;
  for (;;) {
    if (fs.existsSync(path.join(d, "world", "world.jsonc"))) return d;
    const up = path.dirname(d);
    if (up === d) throw new Error("Не найден world/world.jsonc — запускайте из репозитория twilka");
    d = up;
  }
}

function args(argv: string[]) {
  const out: Record<string, string> = {};
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "1";
      out[k] = v;
    } else pos.push(argv[i]);
  }
  return { out, pos };
}

/**
 * Which world: the open world (`world/`, id "world") or an instance (`world/instances/<id>/`, e.g. a dungeon floor).
 * Instances have their own world.jsonc, regions/, edits.json, previews/ and tiled/; catalog, sets, biomes and
 * materials are shared from `world/`. Output: apps/client/public/world or apps/client/public/worlds/<id>.
 */
interface Target {
  id: string;
  dir: string;
  libDir: string;
  outDir: string;
  previews: string;
}

function target(root: string, id: string | undefined): Target {
  const libDir = path.join(root, "world");
  if (!id || id === "world") return { id: "world", dir: libDir, libDir, outDir: path.join(root, "apps", "client", "public", "world"), previews: path.join(libDir, "previews") };
  const dir = path.join(libDir, "instances", id);
  if (!fs.existsSync(path.join(dir, "world.jsonc"))) throw new Error(`Нет мира ${id}: ${path.relative(root, dir)}/world.jsonc`);
  return { id, dir, libDir, outDir: path.join(root, "apps", "client", "public", "worlds", id), previews: path.join(dir, "previews") };
}

function instanceIds(root: string) {
  const d = path.join(root, "world", "instances");
  return fs.existsSync(d) ? fs.readdirSync(d).filter((n) => fs.existsSync(path.join(d, n, "world.jsonc"))).sort() : [];
}

function load(t: Target, quiet = false): Baked {
  const t0 = Date.now();
  const lib = loadLibrary(t.libDir);
  const { def, recipes } = loadWorld(t.dir);
  const model = new WorldModel(def, lib, recipes);
  const b = bake(model, loadEdits(t.dir), quiet ? () => {} : (s) => console.log(s));
  if (!quiet) console.log(`  запекание: ${((Date.now() - t0) / 1000).toFixed(1)} с`);
  return b;
}

function chunkStatsOnly(b: Baked): ChunkStat[] {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "world-"));
  try {
    return writeOutput(b, tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function printIssues(issues: ReturnType<typeof validate>) {
  if (!issues.length) console.log("✔ проверки пройдены");
  for (const i of issues) console.log(`${i.level === "error" ? "✖" : "⚠"} ${i.text}`);
}

function main() {
  const [cmd = "build", ...rest] = process.argv.slice(2);
  const { out: opt } = args(rest);
  const root = findRoot(process.cwd());
  const t = target(root, opt.world);
  const previews = t.previews;
  fs.mkdirSync(previews, { recursive: true });

  if (cmd === "build" && opt.all) {
    // open world + every instance, each in its own process-free pass
    for (const id of ["world", ...instanceIds(root)]) {
      process.argv = [process.argv[0], process.argv[1], "build", "--world", id];
      main();
    }
    return;
  }

  if (cmd === "build") {
    console.log(`world build${t.id === "world" ? "" : ` --world ${t.id}`}`);
    const b = load(t);
    const outDir = t.outDir;
    const stats = writeOutput(b, outDir);
    for (const layer of ["full", "biome", "height", "walk"] as Layer[]) fs.writeFileSync(path.join(previews, `${layer}.png`), renderPreview(b, layer));
    const issues = validate(b, stats);
    const gz = stats.reduce((a, s) => a + s.gzBytes, 0);
    const summary = [
      `# Сборка мира «${b.model.def.name}»`,
      "",
      `- чанков: ${stats.length}, декораций: ${b.doodads.length} (твёрдых ${b.doodads.filter((d) => d.solid).length}), спавнов: ${b.spawns.length}, интерактивов: ${b.objects.interactables.length}`,
      `- данные: ${(gz / 1024).toFixed(0)} КБ в gzip`,
      `- превью: full.png, biome.png, height.png, walk.png`,
      "",
      "## Проверки",
      ...(issues.length ? issues.map((i) => `- ${i.level === "error" ? "✖" : "⚠"} ${i.text}`) : ["- ✔ всё в порядке"]),
    ].join("\n");
    fs.writeFileSync(path.join(previews, "REPORT.md"), summary + "\n");
    console.log(summary);
    if (issues.some((i) => i.level === "error")) process.exitCode = 1;
    return;
  }

  if (cmd === "preview") {
    const b = load(t, true);
    const layer = (opt.layer as Layer) || "full";
    let view = {};
    if (opt.at) {
      const [x, z] = opt.at.split(",").map(Number);
      const r = Number(opt.radius || 20);
      view = { x0: x - r, z0: z - r, x1: x + r, z1: z + r, ppm: Number(opt.ppm || 10) };
    } else if (opt.ppm) view = { ppm: Number(opt.ppm) };
    const file = opt.out || path.join(previews, `${layer}${opt.at ? "_" + opt.at.replace(",", "_") : ""}.png`);
    fs.writeFileSync(file, renderPreview(b, layer, view));
    console.log(file);
    return;
  }

  if (cmd === "validate" || cmd === "stats") {
    const b = load(t, true);
    const stats = chunkStatsOnly(b);
    if (cmd === "stats") {
      const top = [...stats].sort((a, c) => c.tris - a.tris).slice(0, 10);
      console.log("чанк     декор   треуг.   КБ(gz)  палитра");
      for (const s of top) console.log(`${s.id.padEnd(8)} ${String(s.doodads).padStart(5)} ${String(Math.round(s.tris / 1000) + "k").padStart(8)} ${(s.gzBytes / 1024).toFixed(0).padStart(7)}  ${s.palette.join(",")}`);
    }
    printIssues(validate(b, stats));
    return;
  }

  if (cmd === "inspect") {
    if (!opt.at) throw new Error("нужно --at x,z");
    const [x, z] = opt.at.split(",").map(Number);
    console.log(inspectAt(load(t, true), x, z));
    return;
  }

  if (cmd === "tiled") {
    const b = load(t, true);
    const { recipes, def } = loadWorld(t.dir);
    const r = exportTiled(b, recipes, def.steps || [], t.dir, { ppm: Number(opt.ppm || 8), tile: def.cliffStep });
    console.log(`${path.relative(root, r.file)}: ${r.layers} layers, ${r.objects} objects`);
    return;
  }

  if (cmd === "tiled-import") {
    const worldDir = t.dir;
    const { recipes, def } = loadWorld(worldDir);
    const r = importTiled(worldDir, recipes, def.steps || [], { dry: !!opt.dry, force: !!opt.force });
    console.log(r.changes.length ? `Changes${opt.dry ? " (dry run)" : ""}:` : "No changes in recipe objects.");
    for (const c of r.changes) console.log(`  • ${c}`);
    for (const w of r.warnings) console.log(`⚠ ${w}`);
    if (r.notes.length) {
      console.log("Notes (tasks):");
      for (const n of r.notes) console.log(`  ✎ ${n}`);
    }
    if (r.written.length) {
      console.log(`written: ${r.written.join(", ")}`);
      const b = load(t, true);
      const issues = validate(b, chunkStatsOnly(b));
      printIssues(issues);
      // step indices may have shifted: refresh the map (notes are kept)
      const again = loadWorld(worldDir);
      exportTiled(b, again.recipes, again.def.steps || [], worldDir, { ppm: Number(opt.ppm || 8), tile: def.cliffStep });
      console.log(`${path.relative(root, path.join(worldDir, "tiled", "world.tmj"))} re-exported`);
      if (issues.some((i) => i.level === "error")) process.exitCode = 1;
    }
    return;
  }

  console.log("команды: build | preview | validate | inspect | stats | tiled | tiled-import");
}

main();
