import type { CSSProperties } from "react";

/**
 * Единый набор векторных иконок: сетка 24×24, обводка 1.8, цвет — currentColor.
 * Металлический вид даёт CSS-цвет/градиент родителя, без спрайтов и загрузок.
 */
const PATHS = {
  sword: "M14.5 3.5 20.5 3.5 20.5 9.5 10 20 7.5 20 7.5 17.5 18 7M6 14l4 4M4.5 17.5l2 2M3.5 20.5l2-2",
  shield: "M12 3 19 6v5.5c0 4.4-2.9 7.9-7 9.5-4.1-1.6-7-5.1-7-9.5V6l7-3zM12 3v18M5 11h14",
  skull: "M12 3c-4.4 0-7.5 3-7.5 7 0 2.4 1.1 4 2.5 5v3h10v-3c1.4-1 2.5-2.6 2.5-5 0-4-3.1-7-7.5-7zM9 18v3M12 18v3M15 18v3M9.2 11.5a1.3 1.3 0 1 0 .01 0M14.8 11.5a1.3 1.3 0 1 0 .01 0",
  campfire: "M12 3c2.5 3 4 5 4 7.5A4 4 0 0 1 8 10.5c0-1.5.8-2.6 1.6-3.5.2 1.6 1 2.5 2 2.5-.6-2.2-.4-4.3.4-6.5zM4 20l16-3M4 17l16 3",
  backpack: "M8 6V5a4 4 0 0 1 8 0v1M6 8.5A2.5 2.5 0 0 1 8.5 6h7A2.5 2.5 0 0 1 18 8.5V20H6V8.5zM9 13h6M9 13v3h6v-3",
  chain: "M9.5 14.5 7.5 16.5a3 3 0 0 1-4.2-4.2l3-3a3 3 0 0 1 4.2 0M14.5 9.5l2-2a3 3 0 0 1 4.2 4.2l-3 3a3 3 0 0 1-4.2 0M9 15l6-6",
  scales: "M12 4v16M8 20h8M5 7h14M5 7l-2.5 6a2.5 2.5 0 0 0 5 0L5 7zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0L19 7z",
  gear: "M12 8.5a3.5 3.5 0 1 0 .01 0M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1",
  horns: "M6 20c0-4 1-6 3-7.5M18 20c0-4-1-6-3-7.5M9 12.5C6 11 4 8 4.5 3.5 6.5 6 8.5 7.2 10 8M15 12.5c3-1.5 5-4.5 4.5-9-2 2.5-4 3.7-5.5 4.5M9 12.5a3 3 0 0 0 6 0",
  potion: "M10 3h4M10.5 3v5L6 16a3.5 3.5 0 0 0 3 5h6a3.5 3.5 0 0 0 3-5l-4.5-8V3M7.5 14h9",
  coin: "M12 4a8 8 0 1 0 .01 0M12 7v10M9.5 9.5c0-1 1-1.6 2.5-1.6s2.5.7 2.5 1.7-1 1.4-2.5 1.6-2.5.6-2.5 1.6 1 1.7 2.5 1.7 2.5-.6 2.5-1.6",
  close: "M6 6l12 12M18 6 6 18",
  scroll: "M7 4h11a2 2 0 0 1 0 4h-1v10a2 2 0 0 1-2 2H6a2 2 0 0 1 0-4h1V4zM7 16h8M10 8h4M10 11h4",
  altar: "M4 20h16M6 20v-6h12v6M8 14V9h8v5M12 3l2 3-2 3-2-3 2-3z",
  chest: "M3.5 10h17v9.5h-17zM3.5 10a5 5 0 0 1 5-5h7a5 5 0 0 1 5 5M3.5 13h17M11 12h2v3h-2z",
  heart: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
  star: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7L12 3z",
  crown: "M4 17h16M4 17l-1-9 5 4 4-6 4 6 5-4-1 9",
  bolt: "M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2z",
} as const;

export type WcIconName = keyof typeof PATHS;
export const WC_ICON_NAMES = Object.keys(PATHS) as WcIconName[];

export function WcIcon({ name, size, title, style, className }: { name: WcIconName; size?: number; title?: string; style?: CSSProperties; className?: string }) {
  return (
    <svg
      className={`wc-icon${className ? ` ${className}` : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ ...(size ? ({ "--size": `${size}px` } as CSSProperties) : null), ...style }}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <path d={PATHS[name]} />
    </svg>
  );
}
