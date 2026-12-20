import { Fragment, Suspense, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { getZone } from "@twilka/shared";
import { useUi } from "../state/ui";
import { Controller } from "./Controller";
import { Environment } from "./Environment";
import { Units } from "./Units";
import { Effects } from "./Effects";
import { legacyView } from "./zoneView";
import { WorldScene } from "../world/WorldScene";
import { useWorld, worldClient } from "../world/worldClient";

/**
 * Canvas живёт всё время игры: при переходе через портал меняется только содержимое зоны,
 * WebGL-контекст, шейдеры и загруженные модели переиспользуются.
 * "world" — открытый мир из чанков; подземелья с `world` в zones.json — тоже чанки (свой мир-инстанс),
 * остальные — старые ручные карты.
 */
export function GameScene() {
  const zoneId = useUi((s) => s.zoneId);
  const worldReady = useWorld((s) => s.ready);
  const worldId = useWorld((s) => s.id);
  const zone = zoneId === "world" ? null : getZone(zoneId);
  // the open world and dungeon floors built by the world builder (zones.json → world) render as chunked worlds
  const wantWorld = zoneId === "world" ? "world" : zone?.world ?? null;
  const isWorld = wantWorld != null;
  const view = useMemo(
    () => (isWorld ? (worldReady && worldId === wantWorld ? worldClient.view() : null) : zone ? legacyView(zone) : null),
    [isWorld, worldReady, worldId, wantWorld, zone],
  );
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ fov: 45, near: 0.5, far: 260, position: [0, 10, 12] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      style={{ position: "absolute", inset: 0 }}
      // dev only: tools/shots --stats reads renderer.info and the scene through this handle
      onCreated={(st) => {
        if (import.meta.env.DEV) (window as unknown as { __twilka: unknown }).__twilka = { gl: st.gl, scene: st.scene, camera: st.camera };
      }}
    >
      {view && (
        <Fragment key={zoneId}>
          <Controller view={view} />
          {isWorld ? <WorldScene /> : zone && <Environment zone={zone} />}
          <Suspense fallback={null}>
            <Units />
            <Effects />
          </Suspense>
        </Fragment>
      )}
    </Canvas>
  );
}
