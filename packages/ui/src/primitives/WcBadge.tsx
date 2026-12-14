import type { ReactNode } from "react";
import { cx } from "../utils";
import { WcIcon, type WcIconName } from "../icons/WcIcon";

/** Врезанная в камень металлическая плашка: золото, вес, осколки душ и т.п. */
export function WcBadge({ icon, tone, children, className }: { icon?: WcIconName; tone?: "gold" | "warn"; children: ReactNode; className?: string }) {
  return (
    <span className={cx("wc-badge", tone && `wc-badge--${tone}`, className)}>
      {icon && <WcIcon name={icon} className="wc-badge__icon" />}
      {children}
    </span>
  );
}

/** Валюта: число с разделителями */
export function CurrencyPill({ amount, icon = "coin" }: { amount: number; icon?: WcIconName }) {
  return (
    <WcBadge icon={icon} tone="gold">
      {amount.toLocaleString("ru-RU")}
    </WcBadge>
  );
}

/** Золотой кружок уровня */
export function WcLevel({ level, className }: { level: number; className?: string }) {
  return <span className={cx("wc-level", className)}>{level}</span>;
}

/** Кованая разделительная полоса с ромбом */
export function WcDivider() {
  return <div className="wc-divider" role="separator" />;
}
