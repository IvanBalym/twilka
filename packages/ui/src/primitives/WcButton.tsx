import { forwardRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { cx } from "../utils";

export interface WcButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary — синяя, danger — багровая, gold — ритуал/подтверждение, stone — второстепенная */
  variant?: "primary" | "danger" | "gold" | "stone";
  size?: "sm" | "md" | "lg";
  /** Квадратная (или круглая) кнопка-иконка: скиллы, HUD */
  icon?: boolean;
  round?: boolean;
  /** Размер иконки-кнопки в px */
  iconSize?: number;
  block?: boolean;
  /** Число в красном кружке */
  badge?: ReactNode;
  /** Перезарядка 0..1 — затемняющий сектор поверх кнопки */
  cooldown?: number;
  pressed?: boolean;
}

/** Объёмная клавиша Warcraft III: градиент, двойная фаска, металлическая кайма и «тяжёлое» нажатие */
export const WcButton = forwardRef<HTMLButtonElement, WcButtonProps>(function WcButton(
  { variant = "primary", size = "md", icon, round, iconSize, block, badge, cooldown, pressed, className, style, children, type = "button", ...rest },
  ref,
) {
  const s: CSSProperties = { ...style };
  if (iconSize) (s as Record<string, string>)["--size"] = `${iconSize}px`;
  const button = (
    <button
      ref={ref}
      type={type}
      className={cx(
        "wc-btn",
        variant !== "primary" && `wc-btn--${variant}`,
        size !== "md" && `wc-btn--${size}`,
        icon && "wc-btn--icon",
        round && "wc-btn--round",
        block && "wc-btn--block",
        pressed && "wc-btn--pressed",
        className,
      )}
      style={s}
      aria-pressed={pressed}
      {...rest}
    >
      <span className="wc-btn__face">
        {children}
        {cooldown != null && cooldown > 0 && (
          <span className="wc-btn__cooldown" style={{ "--cd": `${Math.min(1, cooldown) * 100}%` } as CSSProperties} />
        )}
      </span>
    </button>
  );
  // бейдж выносим из кнопки: оправа обрезается clip-path
  if (badge == null || badge === false) return button;
  return (
    <span className={cx("wc-btn-wrap", block && "wc-btn--block")}>
      {button}
      <span className="wc-btn__badge">{badge}</span>
    </span>
  );
});
