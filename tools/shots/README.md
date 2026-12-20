# tools/shots — headless game frames

Screenshots of the running game at fixed world points, for the frame check in twilka-assets
(`style_check.py -- frame <png> --biome <id>`: median/p95 L* and glow share against the biome's `frame_target`).

```bash
cd tools/shots && npm install            # puppeteer-core only; uses the installed Chrome (CHROME=... to override)
DEV_TELEPORT=1 npm start                 # repo root: server that accepts any client position (dev only!)
npm run dev:client                       # repo root
node tools/shots/shots.mjs --url http://localhost:5173 --out /tmp/shots [--only village,forest] [--hud]
```

- Shots (name, biome, world point) are the `SHOTS` list in `shots.mjs`. A point on a blocked cell is skipped.
- The HUD is hidden (3D canvas only); `--hud` keeps it. Default size 390×844 (phone portrait).
- Headless Chrome renders WebGL with SwiftShader: colours match a GPU, speed does not.
- `--stats` (dev client): per shot, one counted frame of `renderer.info` + scene walk → `<out>/stats.json`:
  triangles, draw calls, programs, textures, meshes, visible instances, materials, lights, point lights, geometry MB.
  Budgets (phone): triangles ≤ 250k, draw calls ≤ 120, point lights ≤ 4.
- `--at x,z --name n`: one ad-hoc point instead of the list.
- `--no-sight`: opens the game with `?nosight` (see-through and sight shadows off). Frame checks of the lighting
  use it: `frame_target` describes the art, not the gameplay overlay.
- `DEV_TELEPORT=1` turns off the server's move-speed check. Never set it in production.
