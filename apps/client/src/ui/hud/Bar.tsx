import { useEffect, useRef, useState } from "react";

/**
 * Полоска HP / маны / опыта с «отложенным уроном» (docs/HUD.md): основная полоса падает сразу,
 * под ней бледная подложка держится ~200 мс и догоняет за 300 мс. Рост — без подложки.
 */
export function Bar({ value, max, kind, label, height = 14 }: { value: number; max: number; kind: "hp" | "mp" | "exp" | "enemy"; label?: boolean; height?: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const [trail, setTrail] = useState(pct);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (pct >= trail) {
      setTrail(pct);
      return;
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTrail(pct), 200);
    return () => window.clearTimeout(timer.current);
  }, [pct]); // eslint-disable-line react-hooks/exhaustive-deps
  const hit = trail - pct > 0.001;
  return (
    <div className={`bh-bar bh-bar--${kind}`} style={{ height }}>
      <i className={`bh-bar__trail${hit ? " hit" : ""}`} style={{ width: `${Math.max(trail, pct) * 100}%` }} />
      <i className="bh-bar__fill" style={{ width: `${pct * 100}%` }} />
      {label && (
        <span className="bh-bar__label">
          {Math.round(value).toLocaleString("en-US")} / {Math.round(max).toLocaleString("en-US")}
        </span>
      )}
    </div>
  );
}
