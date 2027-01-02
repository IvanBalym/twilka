# Blackwick (twilka) — game repo

3D isometric ORPG for Telegram Mini Apps. Overview, stack and run commands: `README.md`.
Assets come from the sibling repo `~/twilka-assets` (generators, `raw/`, `export/world/`).

## Session rules (token budget)

- Start: read `~/twilka-assets/HANDOFF.md` and the current item in `~/twilka-assets/TODO.md` (items tagged **[G]** are
  for this repo). Nothing else up front.
- Big docs (`docs/WORLD_MAP.md`, `docs/BIOMES.md`, `docs/COMBAT.md`, `docs/WORLD_EDITOR.md`, …) — open only the needed
  section. Don't scan all `.md` files.
- One step per session, on a branch, PR into `main`. At the end update HANDOFF/TODO in twilka-assets.
- Keep command output short (`| tail`, `grep ⚠`), look at as few images as possible.
- **All documentation is written in English.** Older Russian docs get translated when a session edits them substantially.

## World

- Recipes: `world/regions/*.jsonc`, biomes `world/biomes.jsonc`, decor `world/catalog.jsonc` + `world/sets.jsonc`
  (generated in twilka-assets, `tools/world_export.py`). Step types — `docs/WORLD_EDITOR.md`.
- Ground look, raised grass, generated trees/mushrooms, footprints, how to add a biome: `docs/GROUND.md`.
- `npm run world -- build|validate|stats` → `world/previews/REPORT.md`, `full.png`, `biome.png`, `height.png`, `walk.png`.
- Dungeon floors are world instances: `world/instances/<id>/` (own `world.jsonc` + `regions/`, shared library),
  `npm run world -- build --world <id>` → `apps/client/public/worlds/<id>`; a zones.json entry with `"world": "<id>"`
  is served from it (server `OpenWorld`, client `worldClient.init(id)`). `build --all` builds everything.
- Environment models: `tools/assets/build_assets.py --env` (reads twilka-assets `raw/`).
