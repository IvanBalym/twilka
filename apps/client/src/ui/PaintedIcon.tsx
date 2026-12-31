import { useState, type ReactNode } from "react";
import { urls } from "../scene/assets";

/** One cached 4×4 sheet. Keep the vector glyph if an older CDN lacks the sheet. */
export function PaintedIcon({ slot, size, children }: { slot: number; size?: number; children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{children}</>;
  return (
    <svg viewBox={`${slot % 4 * 128} ${Math.floor(slot / 4) * 128} 128 128`}
      aria-hidden width={size ?? "100%"} height={size ?? "100%"}
      style={{ display: "block", overflow: "hidden", mixBlendMode: "screen", pointerEvents: "none" }}>
      <image href={urls.file("ui/hud.webp")} width="512" height="512" onError={() => setFailed(true)} />
    </svg>
  );
}
