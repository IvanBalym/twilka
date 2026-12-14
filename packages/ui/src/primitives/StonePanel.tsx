import { useId, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { cx } from "../utils";

/** Кованая угловая накладка с фаской и заклёпками (рисуется для левого верхнего угла, остальные — зеркалом) */
function Corner({ gold, className }: { gold?: boolean; className: string }) {
  const id = useId().replace(/:/g, "");
  const light = gold ? "#f3dc9c" : "#c3c9d2";
  const mid = gold ? "#a77a2c" : "#6b717b";
  const dark = gold ? "#3a2a0a" : "#25282d";
  const bolt = (cx: number, cy: number) => (
    <g key={`${cx}-${cy}`}>
      <circle cx={cx} cy={cy} r="3.4" fill={`url(#r${id})`} stroke="#0b0c0e" strokeWidth=".8" />
      <circle cx={cx - 1} cy={cy - 1.1} r=".9" fill="#fff" opacity=".8" />
    </g>
  );
  return (
    <svg className={cx("wc-panel__corner", className)} viewBox="0 0 38 38" aria-hidden>
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset=".5" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <radialGradient id={`r${id}`} cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor="#f4f6f8" />
          <stop offset=".45" stopColor={mid} />
          <stop offset="1" stopColor="#111" />
        </radialGradient>
      </defs>
      <path d="M1 5 5 1h28l4 4v6l-6 4H15v16l-4 6H5l-4-4z" fill={`url(#g${id})`} stroke="#0b0c0e" strokeWidth="1.2" />
      <path d="M4 6l2-2h25l2 2M6 4v27" stroke="#fff" strokeOpacity=".25" fill="none" />
      {bolt(9, 9)}
      {bolt(25, 8)}
      {bolt(8, 25)}
    </svg>
  );
}

export interface StonePanelProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  title?: ReactNode;
  /** Золотая окантовка — для важных окон (алтарь, награда, ритуал) */
  gold?: boolean;
  /** Меньше внутренних отступов (HUD-плашки) */
  compact?: boolean;
  /** Без уголков-заклёпок */
  plain?: boolean;
  /** Кнопка/элемент в правом верхнем углу (обычно закрытие) */
  action?: ReactNode;
  /** Плашка заголовка: золотая (по умолчанию) или железная */
  headerTone?: "gold" | "iron";
  style?: CSSProperties;
}

/** Каменная плита с металлической окантовкой — основа всех окон */
export function StonePanel({ title, gold, compact, plain, action, headerTone = "gold", className, children, ...rest }: StonePanelProps) {
  return (
    <div
      className={cx(
        "wc-panel wc-stone-surface wc-metal-frame",
        gold && "wc-metal-frame--gold",
        title != null && "wc-panel--titled",
        compact && "wc-panel--compact",
        className,
      )}
      {...rest}
    >
      {!plain && (
        <>
          <Corner gold={gold} className="wc-panel__corner--tl" />
          <Corner gold={gold} className="wc-panel__corner--tr" />
          <Corner gold={gold} className="wc-panel__corner--bl" />
          <Corner gold={gold} className="wc-panel__corner--br" />
        </>
      )}
      {title != null && (
        <>
          <span className="wc-panel__header-gem" aria-hidden />
          <div className={cx("wc-panel__header", headerTone === "iron" && "wc-panel__header--iron")}>
            <div className="wc-panel__header-inner wc-title">{title}</div>
          </div>
        </>
      )}
      {action && <div className="wc-panel__close">{action}</div>}
      {children}
    </div>
  );
}
