// Headless game frames for twilka-assets `style_check.py frame` (see README.md here).
//   server: DEV_TELEPORT=1 npm start          client: npm run dev:client
//   node tools/shots/shots.mjs [--url http://localhost:5173] [--out shots] [--only village,forest] [--w 390 --h 844] [--hud]
//                               [--at x,z --name n]   one ad-hoc point instead of the SHOTS list
// Each shot puts the hero at a world point, waits for the biome ambience to settle and saves <out>/<name>.png
// with the HUD hidden (the 3D canvas only).
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

/** name; biome: style.json → biomes id whose frame_target applies (defaults to name); at: world x, z */
export const SHOTS = [
  { name: "village", at: [0, 32] }, // Tarwell square, player spawn
  { name: "village_edge", biome: "village", at: [38, 44] },
  { name: "forest", at: [-33, 40] }, // the Edge: west of Tarwell is solid spruce fill, shot from its walkable border
  { name: "cursed_forest", at: [24, -44] }, // Pitchwood
  { name: "lakeside", at: [-36, -16] }, // Stillpond shore
  { name: "crypt_approach", at: [0, -118] }, // Lantern Hill
];

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const url = arg("url", "http://localhost:5173");
const out = path.resolve(arg("out", "shots"));
const only = arg("only", "").split(",").filter(Boolean);
const W = +arg("w", 390);
const H = +arg("h", 844);
const hud = process.argv.includes("--hud");
// --no-sight: open the game with ?nosight (no see-through, no sight shadows) — for frame checks of the lighting
const noSight = process.argv.includes("--no-sight");
// --stats: per shot, renderer counters (dev client only): triangles, draw calls, programs, textures, lights,
// geometry MB, materials per mesh group → <out>/stats.json
const wantStats = process.argv.includes("--stats");
const stats = {};
// --ambience file.json: { "<biome id>": { ambient, sun, sunColor, hemi, fog, sky } } merged over the built biomes, to try
// lighting without a world rebuild; copy the result into world/biomes.jsonc
const ambience = arg("ambience") ? JSON.parse(fs.readFileSync(arg("ambience"), "utf8")) : null;
const chrome =
  process.env.CHROME || ["/var/lib/flatpak/exports/bin/com.google.Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 160)));
  await page.goto(`${url}/?lng=en${noSight ? "&nosight" : ""}`, { waitUntil: "networkidle2", timeout: 90000 });
  // start screen: the last button is "play" (the EN/RU switch buttons sit before it)
  const btns = await page.$$(".start button");
  await btns[btns.length - 1 - ((await page.$(".lang-switch")) ? 2 : 0)].click();
  await page.waitForSelector(".bh-ribbon", { timeout: 90000 });
  await sleep(4000);
  if (ambience)
    await page.evaluate(async (patch) => {
      const { worldClient } = await import("/src/world/worldClient.ts");
      for (const b of worldClient.index?.biomes ?? []) if (patch[b.id]) b.ambience = { ...b.ambience, ...patch[b.id] };
    }, ambience);
  if (!hud) await page.addStyleTag({ content: "#root *:not(canvas) { visibility: hidden !important; } canvas { visibility: visible !important; }" });

  // --at x,z [--name n]: one ad-hoc shot instead of the list
  const list = arg("at") ? [{ name: arg("name", "at"), at: arg("at").split(",").map(Number) }] : SHOTS;
  for (const s of list) {
    if (only.length && !only.includes(s.name)) continue;
    // the client owns movement: set the local position; the dev server (DEV_TELEPORT=1) accepts it
    const got = await page.evaluate(async ([x0, z0]) => {
      const { world } = await import("/src/state/world.ts");
      const { worldClient } = await import("/src/world/worldClient.ts");
      // nearest walkable cell to the wanted point (spiral, 1 m steps, up to 12 m)
      await worldClient.ensureAround(x0, z0, true);
      let x = x0, z = z0;
      search: for (let r = 0; r <= 12; r++)
        for (let a = 0; a < Math.max(1, r * 8); a++) {
          const px = x0 + r * Math.cos((a / Math.max(1, r * 8)) * 2 * Math.PI);
          const pz = z0 + r * Math.sin((a / Math.max(1, r * 8)) * 2 * Math.PI);
          if (worldClient.nav?.walkable(px, pz)) {
            x = px;
            z = pz;
            break search;
          }
        }
      world.self.x = x;
      world.self.z = z;
      await new Promise((r) => setTimeout(r, 1500));
      return [world.self.x, world.self.z];
    }, s.at);
    if (Math.hypot(got[0] - s.at[0], got[1] - s.at[1]) > 13) {
      console.log(`skip ${s.name}: the server put the hero back at ${got.map((v) => v.toFixed(1))} (blocked cell, or no DEV_TELEPORT=1)`);
      continue;
    }
    await sleep(5000); // ambience blend (~2 s) and chunk streaming
    // a late server correction can still snap the hero back: check again right before the shot
    const now = await page.evaluate(async () => {
      const { world } = await import("/src/state/world.ts");
      return [world.self.x, world.self.z];
    });
    if (Math.hypot(now[0] - got[0], now[1] - got[1]) > 2) {
      console.log(`skip ${s.name}: corrected by the server to ${now.map((v) => v.toFixed(1))} after the move`);
      continue;
    }
    const file = path.join(out, `${s.name}.png`);
    await page.screenshot({ path: file });
    if (wantStats) {
      stats[s.name] = await page.evaluate(async () => {
        const t = window.__twilka;
        if (!t) return null;
        const { gl, scene, camera } = t;
        gl.info.autoReset = false;
        gl.info.reset();
        gl.render(scene, camera); // one counted frame
        const r = { ...gl.info.render };
        gl.info.autoReset = true;
        const geos = new Set(), mats = new Set();
        let lights = 0, point = 0, instances = 0, meshes = 0;
        scene.traverse((o) => {
          if (o.isLight) { lights++; if (o.isPointLight || o.isSpotLight) point++; }
          if (o.isMesh) {
            meshes++;
            if (o.isInstancedMesh) instances += o.count;
            geos.add(o.geometry);
            for (const m of [].concat(o.material)) mats.add(m);
          }
        });
        let bytes = 0;
        for (const g of geos) {
          for (const a of Object.values(g.attributes)) bytes += a.array.byteLength;
          if (g.index) bytes += g.index.array.byteLength;
        }
        return {
          triangles: r.triangles, calls: r.calls, programs: gl.info.programs?.length ?? null,
          textures: gl.info.memory.textures, geometries: gl.info.memory.geometries,
          meshes, instances, materials: mats.size, lights, pointLights: point, geometryMB: +(bytes / 1048576).toFixed(1),
        };
      });
      console.log(`     ${JSON.stringify(stats[s.name])}`);
    }
    console.log(`ok   ${s.name} (${s.biome ?? s.name}) → ${file}`);
  }
  if (wantStats) fs.writeFileSync(path.join(out, "stats.json"), JSON.stringify(stats, null, 2));
} finally {
  await browser.close();
}
