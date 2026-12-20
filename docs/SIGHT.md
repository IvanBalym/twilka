# Hero sight: see-through circle and line of sight

Code: `apps/client/src/world/sight.ts`. One shader injection, `addSight(material, xray)`, on the world materials:
terrain (`groundMaterials.ts`), decals (`Decals.tsx`), every environment model (`toLambert` in `scene/assets.ts`)
and the spruce instances (`WorldScene.tsx`). Characters, mobs, loot, water and effects are not patched.
`updateSight()` runs every frame from `WorldScene`.

## See-through circle (`xray = true`: environment models only)

Fragments that are **closer to the camera than the hero** (view depth < hero chest depth − 0.6 m) dissolve with a
screen-door dither inside a circle around the hero's chest on screen:

- radius `XRAY_RADIUS` = 2.4 m at the hero's depth (converted to pixels each frame);
- `XRAY_KEEP` = 12% of pixels kept in the middle, rising to 100% at the edge (smoothstep 0.55 → 1.0 of the radius).

So a roof, a crown or a cliff in front of the hero opens a soft window; the ground and everything behind the hero
stay solid.

## Line of sight (all patched materials)

360 rays from the hero over the nav grid, 0.5 m steps up to `SIGHT_RANGE` = 26 m. A ray stops at a blocked nav cell
(walls, buildings, trunks, rocks, cliffs) except:

- open water (inside a `waters` shape, ground below its level): it doesn't block sight;
- a blocked cell more than 2 m below the hero's feet (looking down over a cliff edge).

The free distance per angle goes into a 360×1 texture (linear filtering softens the beam edges). A fragment
further from the hero than its ray (+0.6 → 2.2 m fade), or near the end of the range, is darkened to
`SHADOW` = 50% brightness, so every obstacle throws a "sight shadow" away from the hero.
Rays are re-cast at most 10×/s while walking and 4×/s standing.

## Tuning

`?nosight` in the URL turns both effects off (art and lighting checks: `tools/shots --no-sight`).

Constants at the top of `sight.ts`. Frames for checking: `tools/shots` (`--at x,z --name n` for one point; e.g.
`--at 38,54` puts the hero behind a Tarwell house).

## Mobs out of sight (server)

The blocking rule is shared: `sightBlocked` / `sightClear` in `packages/shared/src/worldData.ts` (client shadows
and the server use the same cells). `ZoneRoom.seesMob` filters each player's snapshot: a mob in the area of interest
but behind an obstacle is **not sent**, so it can't be seen, targeted or auto-fought, and a modified client gains
nothing. Always sent: mobs within 3 m, mobs fighting this player, the player's own target. Once seen, a mob stays
visible 1.5 s (no flicker at shadow edges). Legacy zones (no chunk field) skip the check.

## Not yet

- Other players and loot are not filtered by sight (only mobs).
- The nav grid doesn't tell a low fence from a wall: both block sight.
