import { type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { cx, rarityClass, type Rarity } from "../utils";

/** Предмет произвольной формы (тетрамино) на сетке */
export interface ShapeGridItem {
  id: string;
  /** занятые клетки, координаты сетки */
  cells: [number, number][];
  name: string;
  rarity?: Rarity;
  qty?: number;
  icon?: ReactNode;
  footprint?: ReactNode;
  /** звёзды синергии в координатах сетки */
  stars?: { x: number; y: number; filled: boolean }[];
  /** синергия предмета активна — золотое свечение */
  glow?: boolean;
  /** ранг улучшения 1..3 — римская цифра в углу */
  tier?: number;
}

export interface ShapeGridProps {
  cols: number;
  rows: number;
  cell?: number;
  items: ShapeGridItem[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  /** тап по клетке (пустой или чужой, когда что-то выбрано) */
  onCellTap?: (x: number, y: number) => void;
  /** призрак размещения: клетки и можно ли положить */
  preview?: { cells: [number, number][]; ok: boolean; merge?: boolean } | null;
  /** звёзды показывать у всех предметов (иначе — только у выбранного) */
  allStars?: boolean;
  /** нажатие на предмет — начало перетаскивания (cell — клетка предмета под пальцем) */
  onItemPointerDown?: (id: string, cell: [number, number], e: ReactPointerEvent) => void;
  /** предмет, который сейчас тащат: на месте остаётся полупрозрачный след */
  draggingId?: string | null;
  /** корневой элемент — чтобы контроллер перетаскивания мог найти клетку под пальцем */
  rootRef?: (el: HTMLDivElement | null) => void;
  className?: string;
}

/** Отступ сетки от края (для расчёта клетки под пальцем) */
export const SHAPE_GRID_PAD = 4;

const PAD = 4;

/**
 * Сетка «как в Backpack Brawl»: предметы любой формы с поворотом, звёзды синергии
 * (★ золотая — сосед подходит, серая — пусто), тап-выбор и тап-перенос.
 */
export function ShapeGrid({ cols, rows, cell = 44, items, selectedId, onSelect, onCellTap, preview, allStars, onItemPointerDown, draggingId, rootRef, className }: ShapeGridProps) {
  const W = cols * cell + PAD * 2;
  const H = rows * cell + PAD * 2;
  const owner = new Map<string, ShapeGridItem>();
  for (const it of items) for (const [x, y] of it.cells) owner.set(`${x},${y}`, it);
  const prev = new Set((preview?.cells ?? []).map(([x, y]) => `${x},${y}`));
  const sel = items.find((i) => i.id === selectedId);
  const starItems = allStars ? items : sel ? [sel] : [];

  const tap = (x: number, y: number) => {
    const it = owner.get(`${x},${y}`);
    if (it && (!selectedId || it.id === selectedId)) return onSelect?.(it.id === selectedId ? null : it.id);
    if (selectedId) return onCellTap?.(x, y);
    if (it) return onSelect?.(it.id);
    onSelect?.(null);
  };

  return (
    <div ref={rootRef} className={cx("wc-grid wc-shape-grid", className)} style={{ width: W, height: H }}>
      {Array.from({ length: rows * cols }, (_, i) => {
        const x = i % cols, y = Math.floor(i / cols);
        const k = `${x},${y}`;
        return (
          <div
            key={k}
            className={cx("wc-grid__cell", prev.has(k) && (preview!.merge ? "wc-grid__cell--merge" : preview!.ok ? "wc-grid__cell--ok" : "wc-grid__cell--bad"))}
            style={{ left: PAD + x * cell, top: PAD + y * cell, width: cell, height: cell }}
            onClick={() => tap(x, y)}
          />
        );
      })}
      {items.map((it) => {
        const set = new Set(it.cells.map(([x, y]) => `${x},${y}`));
        const xs = it.cells.map((c) => c[0]), ys = it.cells.map((c) => c[1]);
        // иконка — в центре «самой центральной» клетки формы
        const cx0 = (Math.min(...xs) + Math.max(...xs) + 1) / 2, cy0 = (Math.min(...ys) + Math.max(...ys) + 1) / 2;
        const anchor = [...it.cells].sort((a, b) => Math.hypot(a[0] + 0.5 - cx0, a[1] + 0.5 - cy0) - Math.hypot(b[0] + 0.5 - cx0, b[1] + 0.5 - cy0))[0];
        return (
          <div key={it.id} className={cx("wc-shape", rarityClass(it.rarity), it.id === selectedId && "wc-shape--selected", it.glow && "wc-shape--glow", it.id === draggingId && "wc-shape--dragging")}>
            {it.cells.map(([x, y]) => {
              const edge = (dx: number, dy: number) => !set.has(`${x + dx},${y + dy}`);
              return (
                <div
                  key={`${x},${y}`}
                  className={cx("wc-shape__cell", edge(0, -1) && "t", edge(1, 0) && "r", edge(0, 1) && "b", edge(-1, 0) && "l")}
                  style={{ left: PAD + x * cell, top: PAD + y * cell, width: cell, height: cell }}
                  onClick={onItemPointerDown ? undefined : () => tap(x, y)}
                  onPointerDown={onItemPointerDown ? (e) => onItemPointerDown(it.id, [x, y], e) : undefined}
                />
              );
            })}
            {it.footprint && <div className="wc-shape__icon" style={{
              left: PAD + Math.min(...xs) * cell, top: PAD + Math.min(...ys) * cell,
              width: (Math.max(...xs) - Math.min(...xs) + 1) * cell,
              height: (Math.max(...ys) - Math.min(...ys) + 1) * cell,
            }}>{it.footprint}</div>}
            <div className="wc-shape__icon" style={{ left: PAD + anchor[0] * cell, top: PAD + anchor[1] * cell, width: cell, height: cell, fontSize: cell * 0.55 }}>
              {it.icon}
              {it.qty && it.qty > 1 ? <span className="wc-grid__qty">{it.qty}</span> : null}
              {it.tier && it.tier > 1 ? <span className="wc-shape__tier">{it.tier === 2 ? "II" : "III"}</span> : null}
            </div>
            {prev.size > 0 && preview!.merge && it.cells.some(([x, y]) => prev.has(`${x},${y}`)) && <div className="wc-shape__merge" style={{ left: PAD + anchor[0] * cell, top: PAD + anchor[1] * cell, width: cell, height: cell }}>⇪</div>}
          </div>
        );
      })}
      {starItems.flatMap((it) =>
        (it.stars ?? [])
          .filter((s) => s.x >= 0 && s.y >= 0 && s.x < cols && s.y < rows)
          .map((s, i) => (
            <div
              key={`${it.id}*${i}`}
              className={cx("wc-star", s.filled && "wc-star--on")}
              style={{ left: PAD + s.x * cell + cell / 2, top: PAD + s.y * cell + cell / 2, fontSize: Math.max(12, cell * 0.34) }}
            >
              ★
            </div>
          )),
      )}
    </div>
  );
}
