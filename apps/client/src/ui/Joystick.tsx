import { useRef, useState } from "react";
import { world } from "../state/world";
import { RuneCompass } from "./hud/hudArt";

const RADIUS = 56;

/** подсказка исчезает навсегда после первого движения героя (за сессию) */
let movedOnce = false;

/**
 * Плавающий джойстик в нижней зоне экрана (docs/HUD.md §3): в точке касания за 90 мс проявляется
 * рунический компас, маркер идёт за пальцем и подсвечивает сектор направления; отпустил — компас тает.
 */
export function Joystick() {
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [fading, setFading] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [hint, setHint] = useState(!movedOnce);
  const pointerId = useRef<number | null>(null);

  const end = () => {
    pointerId.current = null;
    if (origin) setFading(origin);
    setTimeout(() => setFading(null), 160);
    setOrigin(null);
    setKnob({ x: 0, y: 0 });
    world.input.dx = 0;
    world.input.dz = 0;
  };

  const len = Math.hypot(knob.x, knob.y);
  const angle = len >= 8 ? Math.atan2(knob.x, -knob.y) : null;

  return (
    <div
      className="joystick-zone"
      onPointerDown={(e) => {
        if (pointerId.current !== null) return;
        pointerId.current = e.pointerId;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setOrigin({ x: e.clientX, y: e.clientY });
        setFading(null);
        setKnob({ x: 0, y: 0 });
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== pointerId.current || !origin) return;
        let dx = e.clientX - origin.x;
        let dy = e.clientY - origin.y;
        const l = Math.hypot(dx, dy);
        if (l > RADIUS) {
          dx = (dx / l) * RADIUS;
          dy = (dy / l) * RADIUS;
        }
        setKnob({ x: dx, y: dy });
        if (l < 8) {
          world.input.dx = 0;
          world.input.dz = 0;
        } else {
          // экран: вправо = +X мира, вниз = +Z мира (камера без поворота по Y)
          world.input.dx = dx / RADIUS;
          world.input.dz = dy / RADIUS;
          if (!movedOnce) {
            movedOnce = true;
            setHint(false);
          }
        }
      }}
      onPointerUp={(e) => e.pointerId === pointerId.current && end()}
      onPointerCancel={(e) => e.pointerId === pointerId.current && end()}
    >
      {(origin || fading) && (
        <div className={`bh-joy${origin ? "" : " bh-joy--out"}`} style={{ left: (origin ?? fading)!.x, top: (origin ?? fading)!.y }}>
          <RuneCompass size={150} angle={angle} active />
          <i className="bh-joy__knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
        </div>
      )}
      {hint && !origin && (
        <div className="bh-joy-hint">
          <RuneCompass size={150} />
          <span>
            Touch
            <br />
            to move
          </span>
        </div>
      )}
    </div>
  );
}
