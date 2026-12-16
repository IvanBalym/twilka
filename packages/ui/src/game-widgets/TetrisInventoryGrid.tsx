import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { WcProgressBar } from "../primitives/WcProgressBar";
import { ItemTooltip } from "../containers/ItemTooltip";
import { WcIcon } from "../icons/WcIcon";
import { cx, rarityClass, type Rarity } from "../utils";

export interface GridItem {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  rarity?: Rarity;
  qty?: number;
  icon?: ReactNode;
  /** содержимое подсказки (обычно <ItemCard/>) */
  tooltip?: ReactNode;
}

export interface TetrisInventoryGridProps {
  items: GridItem[];
  cols?: number;
  rows?: number;
  /** размер клетки, px */
  cell?: number;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  /** перенос предмета (тапом по клетке или перетаскиванием) — проверку повторяет сервер */
  onMove?: (id: string, x: number, y: number) => void;
  /** предмет снаружи сетки (например, снимаемый с куклы): подсвечиваем, куда он влезет */
  placing?: { id: string; w: number; h: number } | null;
  onPlace?: (id: string, x: number, y: number) => void;
  canPlace?: (item: { id: string; w: number; h: number }, x: number, y: number) => boolean;
  weight?: { current: number; max: number; overloadAt?: number };
}

const PAD = 4;
const DRAG_THRESHOLD = 6;

export function fitsInGrid(items: GridItem[], cols: number, rows: number, it: { id: string; w: number; h: number }, x: number, y: number) {
  if (x < 0 || y < 0 || x + it.w > cols || y + it.h > rows) return false;
  return !items.some((o) => o.id !== it.id && x < o.x + o.w && x + it.w > o.x && y < o.y + o.h && y + it.h > o.y);
}

/**
 * Рюкзак-«тетрис»: утопленные каменные клетки, предметы W×H с рамкой редкости,
 * подсветка валидных (зелёных) и занятых (красных) позиций, тап-перенос и drag-and-drop.
 */
export function TetrisInventoryGrid({
  items,
  cols = 6,
  rows = 8,
  cell = 40,
  selectedId,
  onSelect,
  onMove,
  placing,
  onPlace,
  canPlace,
  weight,
}: TetrisInventoryGridProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: string; sx: number; sy: number; pointerId: number } | null>(null);
  const [drag, setDrag] = useState<{ id: string; px: number; py: number; cx: number; cy: number } | null>(null);

  const check = (it: { id: string; w: number; h: number }, x: number, y: number) =>
    canPlace ? canPlace(it, x, y) : fitsInGrid(items, cols, rows, it, x, y);

  const selected = items.find((i) => i.id === selectedId) || null;
  const moving = drag ? items.find((i) => i.id === drag.id) || null : null;
  const subject: { id: string; w: number; h: number } | null = moving || placing || selected;

  const validity = useMemo(() => {
    if (!subject) return null;
    const v: boolean[] = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) v.push(check(subject, x, y));
    return v;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject?.id, subject?.w, subject?.h, items, cols, rows, canPlace]);

  const commit = (id: string, x: number, y: number) => {
    if (placing && placing.id === id) onPlace?.(id, x, y);
    else onMove?.(id, x, y);
  };

  /** клетка левого верхнего угла предмета, если его центр под пальцем */
  const cellAt = (clientX: number, clientY: number, w: number, h: number) => {
    const r = gridRef.current!.getBoundingClientRect();
    return {
      x: Math.round((clientX - r.left - PAD - (w * cell) / 2) / cell),
      y: Math.round((clientY - r.top - PAD - (h * cell) / 2) / cell),
    };
  };

  const hover = drag && moving ? { x: drag.cx, y: drag.cy, ok: check(moving, drag.cx, drag.cy) } : null;

  return (
    <div className="wc-inventory">
      <div
        ref={gridRef}
        className="wc-grid"
        style={{ width: cols * cell + PAD * 2, height: rows * cell + PAD * 2 }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || e.pointerId !== p.pointerId) return;
          if (!drag && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < DRAG_THRESHOLD) return;
          const it = items.find((i) => i.id === p.id);
          if (!it) return;
          const c = cellAt(e.clientX, e.clientY, it.w, it.h);
          setDrag({ id: p.id, px: e.clientX, py: e.clientY, cx: c.x, cy: c.y });
        }}
        onPointerUp={(e) => {
          const p = press.current;
          press.current = null;
          if (!p || e.pointerId !== p.pointerId) return;
          if (drag) {
            const it = items.find((i) => i.id === drag.id);
            if (it && check(it, drag.cx, drag.cy) && (drag.cx !== it.x || drag.cy !== it.y)) commit(it.id, drag.cx, drag.cy);
            setDrag(null);
          } else {
            onSelect?.(selectedId === p.id ? null : p.id);
          }
        }}
        onPointerCancel={() => {
          press.current = null;
          setDrag(null);
        }}
      >
        {Array.from({ length: cols * rows }, (_, i) => {
          const x = i % cols;
          const y = Math.floor(i / cols);
          let state: boolean | null = validity ? validity[i] : null;
          if (hover && moving) {
            // во время перетаскивания подсвечиваем только «след» предмета под пальцем
            const inside = x >= hover.x && x < hover.x + moving.w && y >= hover.y && y < hover.y + moving.h;
            state = inside ? hover.ok : null;
          }
          return (
            <div
              key={i}
              className={cx("wc-grid__cell", state === true && "wc-grid__cell--ok", state === false && "wc-grid__cell--bad")}
              style={{ left: PAD + x * cell + 1, top: PAD + y * cell + 1, width: cell - 2, height: cell - 2 }}
              onClick={() => {
                if (drag || !subject || !validity?.[i]) return;
                commit(subject.id, x, y);
                onSelect?.(null);
              }}
            />
          );
        })}
        {items.map((it) => {
          const el = (
            <div
              className={cx(
                "wc-grid__item",
                rarityClass(it.rarity),
                it.id === selectedId && "wc-grid__item--selected",
                drag?.id === it.id && "wc-grid__item--dragging",
              )}
              style={{ left: PAD + it.x * cell + 1, top: PAD + it.y * cell + 1, width: it.w * cell - 2, height: it.h * cell - 2 }}
              onPointerDown={(e) => {
                press.current = { id: it.id, sx: e.clientX, sy: e.clientY, pointerId: e.pointerId };
                gridRef.current?.setPointerCapture?.(e.pointerId);
              }}
            >
              {it.icon}
              {(it.h > 1 || it.w > 1 || !it.icon) && <span className="wc-grid__item-name">{it.name}</span>}
              {it.qty != null && it.qty > 1 && <span className="wc-grid__qty">{it.qty}</span>}
            </div>
          );
          return it.tooltip && !drag ? (
            <ItemTooltip key={it.id} content={it.tooltip}>
              {el}
            </ItemTooltip>
          ) : (
            <span key={it.id} style={{ display: "contents" }}>
              {el}
            </span>
          );
        })}
      </div>

      {weight && (
        <div className="wc-weight">
          <WcIcon name="scales" size={26} className="wc-weight__icon" />
          <span className="wc-weight__label">
            Weight: <b>{weight.current.toFixed(1)} / {weight.max.toFixed(1)}</b> kg
          </span>
          <WcProgressBar value={weight.current} max={weight.max} kind={weight.current > weight.max * (weight.overloadAt ?? 0.8) ? "danger" : "weight"} />
        </div>
      )}

      {drag &&
        moving &&
        createPortal(
          <div
            className={cx("wc-root wc-grid__ghost wc-grid__item", rarityClass(moving.rarity))}
            style={{ left: drag.px, top: drag.py, width: moving.w * cell - 2, height: moving.h * cell - 2 } as CSSProperties}
          >
            {moving.icon}
            <span className="wc-grid__item-name">{moving.name}</span>
          </div>,
          document.body,
        )}
    </div>
  );
}
