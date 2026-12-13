import { Canvas } from "@react-three/fiber";
import { getZone } from "@twilka/shared";
import { useUi } from "../state/ui";
import { Controller } from "./Controller";
import { Environment } from "./Environment";
import { Units } from "./Units";
import { Effects } from "./Effects";

export function GameScene() {
  const zoneId = useUi((s) => s.zoneId);
  const zone = getZone(zoneId);
  if (!zone) return null;
  return (
    <Canvas
      key={zone.id}
      dpr={[1, 1.5]}
      camera={{ fov: 45, near: 0.5, far: 160, position: [0, 10, 12] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      style={{ position: "absolute", inset: 0 }}
    >
      <Controller zone={zone} />
      <Environment zone={zone} />
      <Units />
      <Effects />
    </Canvas>
  );
}
