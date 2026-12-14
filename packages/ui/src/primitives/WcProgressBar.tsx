import type { CSSProperties, ReactNode } from "react";
import { cx } from "../utils";

export interface WcProgressBarProps {
  value: number;
  max: number;
  /** hp — зелёная, mana — синяя, exp — фиолетовая, cast — золотая, danger — красная (перегруз, босс) */
  kind?: "hp" | "mana" | "exp" | "cast" | "danger" | "weight";
  /** Текст поверх; true — «value / max» */
  label?: ReactNode | true;
  height?: number;
  boss?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** Утопленный в каменный желоб индикатор с бликом «жидкости» */
export function WcProgressBar({ value, max, kind = "hp", label, height, boss, className, style }: WcProgressBarProps) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const s = { ...style, ...(height ? { "--h": `${height}px` } : null) } as CSSProperties;
  return (
    <div
      className={cx("wc-bar", kind !== "hp" && `wc-bar--${kind}`, boss && "wc-bar--boss", className)}
      style={s}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <div className="wc-bar__fill" style={{ width: `calc(${pct}% - 2px)` }} />
      {label != null && label !== false && (
        <div className="wc-bar__text">{label === true ? `${Math.round(value)} / ${Math.round(max)}` : label}</div>
      )}
    </div>
  );
}
