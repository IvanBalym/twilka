import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** центр */
  cx: number;
  cy: number;
}

/**
 * Замер элементов с data-key внутри контейнера: координаты относительно контейнера.
 * По ним рисуются трубы и связи поверх сетки. Пересчёт при ресайзе и при смене deps.
 */
export function useBoxes(deps: unknown[]): [RefObject<HTMLDivElement | null>, Record<string, Box>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const measure = () => {
      const r = root.getBoundingClientRect();
      const out: Record<string, Box> = {};
      root.querySelectorAll<HTMLElement>("[data-key]").forEach((el) => {
        const b = el.getBoundingClientRect();
        const x = b.left - r.left;
        const y = b.top - r.top;
        out[el.dataset.key!] = { x, y, w: b.width, h: b.height, cx: x + b.width / 2, cy: y + b.height / 2 };
      });
      setBoxes(out);
      setSize({ w: r.width, h: r.height });
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return [ref, boxes, size];
}
