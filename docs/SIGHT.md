# Sight and fog of war

## Gameplay

The server samples a direct ray for each candidate within 26 metres in a world with sight geometry. The shared rules in `packages/shared/src/worldData.ts` use 0.5 m steps, ignore the first 0.7 m, and allow vision across open water and drops more than 2 m below the observer. Solid navigation cells such as trunks, walls and rocks block the ray.

Snapshots hide other players, mobs and loot behind cover. An active target receives no grace period. Auto-targeting and new attacks require sight. A monster can still pursue a lost target. Existing area hazards remain visible when they overlap or nearly touch the player so the warning survives a blocked centre. Existing damage-over-time effects continue.

The client immediately removes a hidden mob from its live entity map. A model can fade at its last rendered position for 150 ms, without further position updates.

## Rendering

`apps/client/src/world/veil.ts` casts 384 rays into a world-aligned half-metre grid. RG holds previous and current visibility. BA holds previous and current maximum exploration. Each world keeps its own grid for this page session. Reloading clears exploration.

`sight.ts` refreshes on movement or chunk changes at most every 100 ms, with an immediate reset on world changes and jumps. Terrain, water, decals and scenery use one bilinear sample per fragment. The shader blends between unseen dark blue, desaturated explored terrain and full colour. Foreground obstacles dissolve around the hero using a screen-space dither. Interactable labels and spell effects sample visibility on the CPU.

## Checks

Run `node --import tsx tools/check-veil.ts` from the repo root with world data built. It checks blocked sight, memory, interpolation at the range boundary and all item rotations, then reports timing on the village map. The timing measures CPU casts only. For lighting comparisons, `?nosight` disables the visual overlay locally. Server filtering stays active.
