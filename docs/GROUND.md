# Ground, grown plants and footprints

How the landscape is drawn. The idea comes from Warcraft III (one material per node, layers by priority, grass as a raised
carpet, painted light); the means are modern. **No image or model files**: structures and sprites are painted on canvas at
start-up (`flora/paint.ts`, ~1 s on a desktop, once per device: the result is kept in IndexedDB), plants are grown per chunk, so a new biome costs JSON lines only.

## Three levels

1. **Bed** — below the water plane, `shoreMaterial` pebbles.
2. **Plain** — short grass, litter, moss, soil, snow: flat, quiet, units read well on it.
3. **Carpet** — a material with `carpet` (metres) in `world/ground.jsonc`. The builder (`packages/world/src/dress.ts`) lifts
   its nodes and everything standing on them; the client breaks the edge with single tussocks that start at different depths. Carpets are trimmed from
   roads, water, steep slopes, buildings and interactables; there they turn into the `under` material.

Roads have a negative `carpet`: they are trodden 16 cm into the ground. Pavements are geometry: the mesh of the bed lies 10 cm
lower and every stone rises back to the walking height, so navigation and effects need no change.

Variety on top of the structures: the shader adds large faded patches (`dry`) and bald spots (`bare`), then `sprinkle()`
scatters tussocks, laid grass, rosettes, flowers, stones and low shrubs in clusters.

## Files

| What | Where |
|---|---|
| Look of a material: `struct` (tall, short, clods, pebbles, snow, rock, litter, slabs), `pal` [shadow, middle, light], `carpet`, `under`, `track` (footprint life, s), `bare` + `bald` (soil spots), `dry` (faded patches), `pave` (real stones) | `world/ground.jsonc` |
| Plants that exist only as recipes, and their sets | `world/grown.jsonc` |
| Plant colours of a biome: `flora` (`fir`, `broad`, `bark`, `cap`, `stone`, `sprig`, `tints`, `accent`, `glow`, `water`, `ice`) | `world/biomes.jsonc` |
| Dressing: dominant material, carpets, baked shadow and glow | `packages/world/src/dress.ts` |
| Painted structures and sprites | `apps/client/src/world/flora/paint.ts` |
| Tree, bush, mushroom, snag, stone generators | `flora/grow.ts` |
| Ground, plant and water shaders | `flora/looks.ts` |
| Paving stones: real geometry, cut from a jittered grid in world space | `flora/pave.ts` |
| Merged plant batches (4 per chunk), scattered details (`sprinkle`), fringe, water | `flora/chunk.ts` |
| Footprints: a ring of 96 instances, one draw call | `flora/tracks.ts` |
| Falling leaves, snow | `flora/fall.ts` |

Chunk file (`*.bin`): heights, then ground ids `(n+6)²` (3-node gutter, so borders match across chunks), then shade
`n²×2` (light, glow), then the navigation grid.

## Tree generator

A trunk is a stick with 2–3 kinks at small angles and varying thickness. A conifer threads ring skirts on it: about 35–45°
below, 66° at the top. A leafy crown uses the same skirts the other way round (a dome). A mushroom is the same trunk with one
cap. Each plant is seeded by its position: every one differs, and all players see the same wood. Models whose id matches
`isGrown()` (spruces, bushes, tufts, rocks, `gen_*`) are grown; the rest still come from GLB files.

## Transitions between biomes

No texture per pair: a transition is built from the ground of both neighbours, so every new biome meets all others for free.

- **Builder.** A region has `edge` (width of the transition, 8 m) and `wander` (how far the border strays from its polygon;
  one bend for all biomes, so three of them meet cleanly). Polygons of neighbours must overlap by 14 m or more: the later
  region repaints the earlier one, and no strip of the base biome shows through. A chunk stores the shares of up to four
  biomes that meet in it (`meet`, `mix`, 1 m grid).
- **Ground.** In the band, patches of the neighbour's real ground (its structure and palette) lie on ours: leaves on snow, snow
  on grass. Their shape follows the painted height, so whole leaves and tussocks change, never single dots. At the border
  both sides are half and half. With three biomes each patch belongs to one neighbour; colours are never averaged.
- **Plants.** Each plant knows the neighbouring biome and its share (`Batch.blend`): leaves recolour one after another, snow
  and glow come gradually. Small things simply belong to one of the biomes.
- **Roads.** `"material": "biome"` lets every biome pave its part (`pathMaterial` in `biomes.jsonc`).

## Adding a biome

1. `world/ground.jsonc`: path, shore, plain and carpet materials (four lines: pick a structure and three colours).
2. `world/biomes.jsonc`: `"extends": "wild"`, `ground`, `doodads` (a `*_wall` set for the thicket), `ambience`, `flora`.
   Use `"where": { "nearRoad": 0.5 }` for the path material: it follows roads but leaves clearings green.
3. `world/regions/<id>.jsonc` and an entry in `world/world.jsonc`; then `npm run world -- build`.

## Performance rules

- **Fixed camera.** `Batch.geometry()` sorts triangles front to back and the ground is drawn after the plants: covered
  fragments are rejected by depth. Keep `renderOrder` of the terrain at 0.5.
- **No hitches.** `growPlants()` is a generator; `growNext()` in `WorldScene.tsx` gives it 4 ms per frame (14 ms for the
  first fill), nearest chunk first. Put a `yield` into any new long loop.
- **Slow noise belongs to vertices** (patches of 3 m and more, sight on the ground); only detail is sampled per pixel.
  The transition code is compiled only into chunks where biomes meet (`MEET`).
- **Sight** uploads a cyclic 128 m window (`WINDOW`), not the whole world, so the cost does not grow with the map.
- The terrain of a chunk is four meshes sharing vertices: quarters off the screen are culled.
