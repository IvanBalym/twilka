# Sight and fog of war

## Gameplay

The server samples a direct ray for each candidate within 26 metres in a world with sight geometry. The shared rules in `packages/shared/src/worldData.ts` use 0.5 m steps, ignore the first 0.7 m, and allow vision across open water and drops more than 2 m below the observer. Solid navigation cells such as trunks, walls and rocks block the ray. Low or see-through things (barrels, fences, wells, lanterns, bushes; `SEE_THROUGH` and the 1.7 m limit in `packages/world/src/bake.ts`) are stored as `NAV_LOW`: they stop feet, not eyes.

Snapshots hide other players, mobs and loot behind cover. An active target receives no grace period. Auto-targeting and new attacks require sight. A monster can still pursue a lost target. Existing area hazards remain visible when they overlap or nearly touch the player so the warning survives a blocked centre. Existing damage-over-time effects continue.

The client immediately removes a hidden mob from its live entity map. A model can fade at its last rendered position for 150 ms, without further position updates.

## Rendering

Two levels of visibility, both kept by `apps/client/src/world/veil.ts` in world-aligned half-metre grids (RG: previous and current visibility, BA: previous and current exploration; one pair per world for the page session):

- **Ground.** 384 rays. Light fades inside a solid cell (`WOOD`, `CLIFF`: loss per metre) instead of stopping at its face, so the edge of a wood is lit, its depth sinks into shade, and the shadow starts behind the obstacle.
- **Objects.** One value per standing object, the best of six points on the side turned to the hero. A tree or a house is lit as a whole, never cut by the edge of a shadow. Modular walls and cliffs (`MODULAR`) are lit by place, sampled one metre closer to the hero.

`sight.ts` refreshes on movement or chunk changes at most every 100 ms, with an immediate reset on world changes and jumps. Instanced models read the object grid at their origin, grown plants at the foot stored per vertex (`aB`); the rest takes four samples, spread wider further from the hero (penumbra): terrain per vertex, other things per fragment. The GPU gets a cyclic 128 m window of both grids. Explored places stay readable in cold dusk, unknown ones are dark silhouettes. Foreground obstacles dissolve around the hero using a screen-space dither. Interactable labels and spell effects sample the ground grid on the CPU.

The server answer stays strict: a mob behind a tree is hidden although the shade there is soft.

## Checks

Run `node --import tsx tools/check-veil.ts` from the repo root with world data built. It checks blocked sight, memory, interpolation at the range boundary and all item rotations, then reports timing on the village map. The timing measures CPU casts only. For lighting comparisons, `?nosight` disables the visual overlay locally. Server filtering stays active.
