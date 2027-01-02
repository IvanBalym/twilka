import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import type { WorldIndex } from "@twilka/shared";
import { world } from "../state/world";
import { worldClient } from "./worldClient";
import { Fall, FALLS } from "./flora/fall";

/** falling leaves and snow: biome particles that need no texture or effect file (flora/fall.ts) */
export function Weather({ index }: { index: WorldIndex }) {
  const falls = useMemo(() => Object.keys(FALLS).filter((t) => index.biomes.some((b) => b.particles.some((p) => p.type === t))).map((t) => new Fall(t)), [index]);
  useEffect(() => () => falls.forEach((f) => f.dispose()), [falls]);
  useFrame(({ clock }, dt) => {
    const me = world.players.get(world.selfId), x = me ? me.x : world.self.x, z = me ? me.z : world.self.z;
    const here = index.biomes[worldClient.field?.biomeAt(x, z) ?? -1]?.particles;
    for (const f of falls) f.update(clock.elapsedTime, dt, x, worldClient.heightAt(x, z), z, here?.find((p) => p.type === f.type)?.density ?? 0);
  });
  return <>{falls.map((f) => <primitive key={f.type} object={f.points} />)}</>;
}
