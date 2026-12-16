import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { StonePanel } from "../primitives/StonePanel";
import { WcDivider } from "../primitives/WcBadge";
import { cx, rarityClass, RARITY_LABEL, type Rarity } from "../utils";

export interface ItemStat {
  label: string;
  value: ReactNode;
  /** сравнение с надетым: +3 / -2 */
  delta?: number;
}

export interface ItemCardProps {
  name: string;
  rarity?: Rarity;
  icon?: ReactNode;
  /** тип: «Одноручное оружие», «Расходник» */
  kind?: string;
  stats?: ItemStat[];
  weight?: number;
  size?: [number, number];
  description?: ReactNode;
  footer?: ReactNode;
}

/** Карточка предмета/умения с рамкой редкости */
export function ItemCard({ name, rarity = "common", icon, kind, stats, weight, size, description, footer }: ItemCardProps) {
  return (
    <div className={cx("wc-item-card", rarityClass(rarity))}>
      <div className="wc-item-card__head">
        {icon && <div className="wc-item-card__icon">{icon}</div>}
        <div>
          <div className="wc-item-card__name">{name}</div>
          <div className="wc-item-card__sub">
            {RARITY_LABEL[rarity]}
            {kind ? ` · ${kind}` : ""}
          </div>
        </div>
      </div>
      {stats && stats.length > 0 && (
        <>
          <WcDivider />
          {stats.map((s) => (
            <div key={s.label} className="wc-item-card__row">
              <span>{s.label}</span>
              <b>
                {s.value}
                {s.delta != null && s.delta !== 0 && (
                  <span className={s.delta > 0 ? "wc-delta--up" : "wc-delta--down"}>
                    {" "}
                    ({s.delta > 0 ? "+" : ""}
                    {s.delta})
                  </span>
                )}
              </b>
            </div>
          ))}
        </>
      )}
      {description && <div className="wc-item-card__desc">{description}</div>}
      {(weight != null || size) && (
        <div className="wc-item-card__row wc-muted">
          {weight != null && <span>Weight {weight}</span>}
          {size && (
            <span>
              {size[0]}×{size[1]} cells
            </span>
          )}
        </div>
      )}
      {footer}
    </div>
  );
}

const LONG_PRESS_MS = 380;

/**
 * Подсказка: наведение мышью на ПК, долгий тап на телефоне.
 * Закрывается при уходе курсора или следующем касании где угодно.
 */
export function ItemTooltip({ content, children, disabled }: { content: ReactNode; children: ReactNode; disabled?: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const clear = () => window.clearTimeout(timer.current);
  useEffect(() => clear, []);

  useEffect(() => {
    if (!open) return;
    const hide = (e: PointerEvent) => {
      if (!anchor.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", hide);
    window.addEventListener("scroll", () => setOpen(false), { once: true, capture: true });
    return () => window.removeEventListener("pointerdown", hide);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return;
    // якорь — первый дочерний элемент (обёртка может быть нулевого размера, если ребёнок absolute)
    const a = (anchor.current.firstElementChild ?? anchor.current).getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    const m = 8;
    let top = a.top - t.height - m;
    if (top < m) top = Math.min(window.innerHeight - t.height - m, a.bottom + m);
    const left = Math.max(m, Math.min(window.innerWidth - t.width - m, a.left + a.width / 2 - t.width / 2));
    setPos({ left, top });
  }, [open]);

  return (
    <span
      ref={anchor}
      style={{ display: "inline-flex", verticalAlign: "middle" }}
      onPointerEnter={(e) => {
        if (disabled || e.pointerType !== "mouse") return;
        clear();
        timer.current = window.setTimeout(() => setOpen(true), 150);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        clear();
        setOpen(false);
      }}
      onPointerDown={(e) => {
        if (disabled || e.pointerType === "mouse") return;
        clear();
        timer.current = window.setTimeout(() => setOpen(true), LONG_PRESS_MS);
      }}
      onPointerUp={clear}
      onPointerCancel={clear}
      onContextMenu={(e) => open && e.preventDefault()}
    >
      {children}
      {open &&
        createPortal(
          <div
            ref={tip}
            className="wc-root wc-tooltip"
            style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
            role="tooltip"
          >
            <StonePanel compact plain>
              {content}
            </StonePanel>
          </div>,
          document.body,
        )}
    </span>
  );
}
