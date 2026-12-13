import { useRef, useState } from "react";
import { world } from "../state/world";

const RADIUS = 56;

/**
 * Плавающий джойстик в нижней центральной зоне экрана.
 * Появляется в точке касания, при отпускании — герой останавливается.
 */
export function Joystick() {
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const pointerId = useRef<number | null>(null);

  const end = () => {
    pointerId.current = null;
    setOrigin(null);
    setKnob({ x: 0, y: 0 });
    world.input.dx = 0;
    world.input.dz = 0;
  };

  return (
    <div
      className="joystick-zone"
      onPointerDown={(e) => {
        if (pointerId.current !== null) return;
        pointerId.current = e.pointerId;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setOrigin({ x: e.clientX, y: e.clientY });
        setKnob({ x: 0, y: 0 });
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== pointerId.current || !origin) return;
        let dx = e.clientX - origin.x;
        let dy = e.clientY - origin.y;
        const len = Math.hypot(dx, dy);
        if (len > RADIUS) {
          dx = (dx / len) * RADIUS;
          dy = (dy / len) * RADIUS;
        }
        setKnob({ x: dx, y: dy });
        if (len < 8) {
          world.input.dx = 0;
          world.input.dz = 0;
        } else {
          // экран: вправо = +X мира, вниз = +Z мира (камера без поворота по Y)
          world.input.dx = dx / RADIUS;
          world.input.dz = dy / RADIUS;
        }
      }}
      onPointerUp={(e) => e.pointerId === pointerId.current && end()}
      onPointerCancel={(e) => e.pointerId === pointerId.current && end()}
    >
      {origin && (
        <div className="joystick-ring" style={{ left: origin.x, top: origin.y }}>
          <div className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
        </div>
      )}
      {!origin && <div className="joystick-hint">Коснитесь, чтобы идти</div>}
    </div>
  );
}
