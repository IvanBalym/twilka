import { Fragment, Suspense } from "react";
import { Canvas } from "@react-three/fiber";
import { getZone } from "@twilka/shared";
import { useUi } from "../state/ui";
import { Controller } from "./Controller";
import { Environment } from "./Environment";
import { Units } from "./Units";
import { Effects } from "./Effects";

/**
 * Canvas живёт всё время игры: при переходе через портал меняется только содержимое зоны,
 * WebGL-контекст, шейдеры и загруженные модели переиспользуются.
 */
export function GameScene() {
  const zoneId = useUi((s) => s.zoneId);
  const zone = getZone(zoneId);
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ fov: 45, near: 0.5, far: 160, position: [0, 10, 12] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      style={{ position: "absolute", inset: 0 }}
    >
      {zone && (
        <Fragment key={zone.id}>
          <Controller zone={zone} />
          <Environment zone={zone} />
          <Suspense fallback={null}>
            <Units />
            <Effects />
          </Suspense>
        </Fragment>
      )}
    </Canvas>
  );
}
