import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import {
  ChainedModal,
  CurrencyPill,
  ItemTooltip,
  MetalTabs,
  ShapeGrid,
  SHAPE_GRID_PAD,
  WcButton,
  WcDivider,
  WcLevel,
  WcProgressBar,
  type ShapeGridItem,
} from "@twilka/ui";
import {
  BACKPACK_GRID,
  canPlace,
  computeGrid,
  FORMS,
  isGear,
  ITEMS,
  shapeCells,
  shapeSize,
  starCells,
  OVERWEIGHT_THRESHOLD,
  canMerge,
  tierOf,
  isKeyItem,
  sellPriceEach,
  type GridSpec,
  type ItemInstance,
} from "@twilka/shared";
import { createPortal } from "react-dom";
import { net } from "../net/connection";
import { pushToast, useUi } from "../state/ui";
import { GridArt, ItemIcon, itemCard, itemRarity, statLines } from "./itemVisual";
import { PartyPanel } from "./Party";
import { QuestPanel } from "./Quests";
import { RitualWindow } from "./ritual/RitualWindow";
import { useTranslation } from "react-i18next";
import { cdesc, cn } from "../i18n";

function close() {
  useUi.setState({ panel: null });
}

function useViewport() {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return w;
}

// ---------------- Инвентарь: активное поле + рюкзак ----------------

/** Предметы → фигуры для сетки (со звёздами и подсветкой активной синергии) */
function toShapes(items: ItemInstance[], storage: "ACTIVE" | "BACKPACK", activeSyn: Set<string>, starsFor: (it: ItemInstance) => ShapeGridItem["stars"]): ShapeGridItem[] {
  return items
    .filter((i) => i.storage === storage && i.x != null && i.y != null && ITEMS[i.itemId])
    .map((i) => {
      const def = ITEMS[i.itemId];
      return {
        id: i.id,
        cells: shapeCells(i.itemId, i.rot || 0).map(([x, y]) => [i.x! + x, i.y! + y] as [number, number]),
        name: cn(def.name),
        rarity: itemRarity(def),
        qty: i.qty,
        tier: tierOf(i),
        footprint: <GridArt def={def} rot={i.rot || 0} />,
        glow: storage === "ACTIVE" && activeSyn.has(i.id),
        stars: starsFor(i),
      };
    });
}

const KEY_STATS: { k: keyof import("@twilka/shared").FinalStats; label: string; pct?: boolean }[] = [
  { k: "maxHp", label: "HP" },
  { k: "maxMp", label: "Mana" },
  { k: "ad", label: "Attack (AD)" },
  { k: "ap", label: "Magic (AP)" },
  { k: "haste", label: "Haste", pct: true },
  { k: "moveSpeed", label: "Speed" },
  { k: "str", label: "Strength" },
  { k: "agi", label: "Agility" },
  { k: "int", label: "Intellect" },
  { k: "armor", label: "Armor" },
  { k: "crit", label: "Crit", pct: true },
  { k: "dodge", label: "Dodge", pct: true },
];

/** Состояние перетаскивания: какой предмет, за какую его клетку взяли, поворот, где палец */
interface DragState {
  id: string;
  itemId: string;
  from: "ACTIVE" | "BACKPACK";
  rot: number;
  /** индекс клетки формы под пальцем — при повороте берём ту же клетку */
  grabIdx: number;
  pointerId: number;
  sx: number;
  sy: number;
  px: number;
  py: number;
  started: boolean;
}

const DRAG_THRESHOLD = 8;

/**
 * Инвентарь как в Backpack Brawl:
 * — нажал и тянешь — предмет едет за пальцем, на сетке видно, встанет ли он (зелёный/красный);
 * — второе касание экрана (другим пальцем) во время перетаскивания — поворот на 90°;
 * — отпустил — предмет ложится (или возвращается на место); короткий тап — карточка предмета.
 */
function InventoryBody() {
  const { t: tr } = useTranslation();
  const ch = useUi((s) => s.character)!;
  const [sel, setSel] = useState<string | null>(null);
  /** «Drop» — в два касания: первое взводит, второе выбрасывает */
  const [dropArm, setDropArm] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const gridEls = useRef<Record<"ACTIVE" | "BACKPACK", HTMLDivElement | null>>({ ACTIVE: null, BACKPACK: null });
  const vw = useViewport();
  const n = ch.form.gridSize;
  const cell = Math.max(36, Math.min(52, Math.floor((Math.min(vw, 480) - 60) / 6)));
  const active: GridSpec = { storage: "ACTIVE", w: n, h: n };
  const items = ch.items;
  const grid = useMemo(() => computeGrid(items.filter((i) => i.storage === "ACTIVE")), [items]);
  const activeSyn = new Set<string>(grid.synergies.filter((s) => s.active).map((s) => s.instId));
  const selected = items.find((i) => i.id === sel) ?? null;
  const selDef = selected ? ITEMS[selected.itemId] : undefined;
  const specOf = (g: "ACTIVE" | "BACKPACK") => (g === "ACTIVE" ? active : BACKPACK_GRID);

  const update = (d: DragState | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  /** Куда ляжет предмет, если отпустить сейчас */
  const dropTarget = (d: DragState) => {
    const grab = shapeCells(d.itemId, d.rot)[d.grabIdx];
    for (const g of ["ACTIVE", "BACKPACK"] as const) {
      const el = gridEls.current[g];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (d.px < r.left || d.px > r.right || d.py < r.top || d.py > r.bottom) continue;
      // снап по призраку: его левый верхний угол — к ближайшей клетке (так, как предмет видно под пальцем)
      const x = Math.round((d.px - r.left - SHAPE_GRID_PAD) / cell - grab[0] - 0.5);
      const y = Math.round((d.py - r.top - SHAPE_GRID_PAD) / cell - grab[1] - 0.5);
      const def = ITEMS[d.itemId];
      const pool = items.filter((i) => i.storage === g);
      // слияние: палец над таким же предметом того же ранга
      const fx = Math.floor((d.px - r.left - SHAPE_GRID_PAD) / cell), fy = Math.floor((d.py - r.top - SHAPE_GRID_PAD) / cell);
      const under = pool.find((o) => o.id !== d.id && o.x != null && shapeCells(o.itemId, o.rot || 0).some(([sx, sy]) => o.x! + sx === fx && o.y! + sy === fy));
      const dragged = items.find((i) => i.id === d.id);
      if (under && dragged && canMerge(dragged, under)) {
        return { grid: g, x: under.x!, y: under.y!, ok: true, merge: under.id, cells: shapeCells(under.itemId, under.rot || 0).map(([sx, sy]) => [under.x! + sx, under.y! + sy] as [number, number]) };
      }
      const ok = (g === "BACKPACK" || isGear(def)) && canPlace(pool, d.itemId, x, y, d.rot, specOf(g), d.id);
      return { grid: g, x, y, ok, merge: null as string | null, cells: shapeCells(d.itemId, d.rot).map(([sx, sy]) => [x + sx, y + sy] as [number, number]) };
    }
    return null;
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const started = d.started || Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > DRAG_THRESHOLD;
      if (started) e.preventDefault();
      update({ ...d, px: e.clientX, py: e.clientY, started });
    };
    const down = (e: PointerEvent) => {
      const d = dragRef.current;
      // второе касание, пока держим предмет, — поворот
      if (!d || e.pointerId === d.pointerId) return;
      e.preventDefault();
      update({ ...d, rot: (d.rot + 1) % 4, started: true });
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      update(null);
      if (!d.started) {
        setSel((cur) => (cur === d.id ? null : d.id));
        return;
      }
      const t = dropTarget(d);
      if (t?.merge) net.mergeItems(d.id, t.merge);
      else if (t?.ok) net.moveItem(d.id, t.grid, t.x, t.y, d.rot);
      else if (t) pushToast(t.grid === "ACTIVE" && !isGear(ITEMS[d.itemId]) ? tr("panels.only_gear") : tr("panels.doesnt_fit"), "warn");
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerdown", down, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  });

  const startDrag = (id: string, at: [number, number], e: ReactPointerEvent) => {
    if (dragRef.current) return;
    const inst = items.find((i) => i.id === id);
    if (!inst || inst.x == null || inst.y == null) return;
    const rot = inst.rot || 0;
    const grabIdx = Math.max(0, shapeCells(inst.itemId, rot).findIndex(([cx, cy]) => inst.x! + cx === at[0] && inst.y! + cy === at[1]));
    update({ id, itemId: inst.itemId, from: inst.storage === "ACTIVE" ? "ACTIVE" : "BACKPACK", rot, grabIdx, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, px: e.clientX, py: e.clientY, started: false });
  };

  const starsFor = (it: ItemInstance) =>
    (ITEMS[it.itemId].synergy || []).flatMap((_, ri) => {
      const st = grid.synergies.find((s) => s.instId === it.id && s.ruleIdx === ri);
      return starCells(it.itemId, ri, it.rot || 0).map(([sx, sy], k) => ({ x: it.x! + sx, y: it.y! + sy, filled: !!st?.stars[k]?.filledBy }));
    });

  const target = drag?.started ? dropTarget(drag) : null;
  const previewFor = (g: "ACTIVE" | "BACKPACK") => (target && target.grid === g ? { cells: target.cells, ok: target.ok, merge: !!target.merge } : null);

  // призрак под пальцем: клетка захвата — ровно под пальцем
  let ghost: ReactElement | null = null;
  if (drag?.started) {
    const def = ITEMS[drag.itemId];
    const cells = shapeCells(drag.itemId, drag.rot);
    const grab = cells[drag.grabIdx];
    const { w, h } = shapeSize(drag.itemId, drag.rot);
    const stars = (def.synergy || []).flatMap((_, ri) => starCells(drag.itemId, ri, drag.rot));
    ghost = (
      <div className={`wc-shape-ghost wc-shape ${"wc-rarity--" + itemRarity(def)}${target && !target.ok ? " wc-shape-ghost--bad" : ""}`} style={{ transform: `translate(${drag.px}px, ${drag.py}px)` }}>
        {cells.map(([x, y], i) => {
          const has = (dx: number, dy: number) => cells.some((c) => c[0] === x + dx && c[1] === y + dy);
          return (
            <div
              key={i}
              className={`wc-shape__cell${has(0, -1) ? "" : " t"}${has(1, 0) ? "" : " r"}${has(0, 1) ? "" : " b"}${has(-1, 0) ? "" : " l"}`}
              style={{ left: (x - grab[0] - 0.5) * cell, top: (y - grab[1] - 0.5) * cell, width: cell, height: cell }}
            />
          );
        })}
        {stars.map(([x, y], i) => (
          <div key={`s${i}`} className="wc-star" style={{ left: (x - grab[0]) * cell, top: (y - grab[1]) * cell, fontSize: Math.max(12, cell * 0.34) }}>
            ★
          </div>
        ))}
        <div className="wc-shape__icon" style={{ left: (-grab[0] - .5) * cell, top: (-grab[1] - .5) * cell, width: w * cell, height: h * cell }}>
          <GridArt def={def} rot={drag.rot} />
        </div>
      </div>
    );
  }

  const st = ch.form.stats;
  const over = ch.weight > st.maxWeight * OVERWEIGHT_THRESHOLD;
  return (
    <div className="inv2">
      <div className="inv2-head">
        <span className="wc-label">{tr("panels.active_grid", { n })}</span>
        <small>{tr("panels.active_grid_hint")}</small>
      </div>
      <div className="inv2-grid">
        <ShapeGrid
          cols={n}
          rows={n}
          cell={cell}
          items={toShapes(items, "ACTIVE", activeSyn, starsFor)}
          selectedId={sel}
          onItemPointerDown={startDrag}
          draggingId={drag?.started ? drag.id : null}
          preview={previewFor("ACTIVE")}
          rootRef={(el) => (gridEls.current.ACTIVE = el)}
        />
      </div>

      {selected && selDef && !drag?.started && (
        <div className="inv2-sel">
          {itemCard(selected)}
          <div className="inv2-sel__btns">
            {selDef.use && (
              <WcButton size="sm" variant="primary" onClick={() => net.use(selected.id)}>
                Use
              </WcButton>
            )}
            {!isKeyItem(selDef) && (
              <WcButton
                size="sm"
                variant={dropArm === selected.id ? "danger" : "stone"}
                onClick={() => {
                  if (dropArm !== selected.id) return setDropArm(selected.id);
                  net.drop(selected.id);
                  setDropArm(null);
                  setSel(null);
                }}
              >
                {dropArm === selected.id ? tr("panels.drop_confirm") : tr("panels.drop")}
              </WcButton>
            )}
            <small className="inv2-sel__value">{isKeyItem(selDef) ? tr("panels.key_item") : tr("panels.sells_for", { gold: sellPriceEach(selected) * selected.qty })}</small>
          </div>
        </div>
      )}

      <div className="inv2-head">
        <span className="wc-label">{tr("panels.backpack")}</span>
        <small>{tr("panels.backpack_hint")}</small>
      </div>
      <div className="inv2-grid">
        <ShapeGrid
          cols={BACKPACK_GRID.w}
          rows={BACKPACK_GRID.h}
          cell={cell}
          items={toShapes(items, "BACKPACK", activeSyn, () => [])}
          selectedId={sel}
          onItemPointerDown={startDrag}
          draggingId={drag?.started ? drag.id : null}
          preview={previewFor("BACKPACK")}
          rootRef={(el) => (gridEls.current.BACKPACK = el)}
        />
      </div>
      {ghost && createPortal(ghost, document.body)}
      <WcProgressBar value={ch.weight} max={st.maxWeight} kind={over ? "danger" : "weight"} label height={10} />

      <WcDivider />
      <div className="inv2-stats">
        {KEY_STATS.map((s) => (
          <div key={s.k} className="inv2-stat">
            <span>{tr(`panels.stat.${s.k}`, { defaultValue: s.label })}</span>
            <b>{s.pct ? `${Math.round((st[s.k] as number) * 1000) / 10}%` : Math.round((st[s.k] as number) * 10) / 10}</b>
          </div>
        ))}
      </div>
      {grid.sets.some((x) => x.have > 0) && (
        <div className="inv2-sets">
          {grid.sets
            .filter((x) => x.have > 0)
            .map((x) => (
              <div key={x.tag} className={x.active ? "on" : ""}>
                {x.active ? "✦" : "◇"} {cn(x.text)} <small>({x.have}/{x.need})</small>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Боевой Ритуал: Сиквенс / Колода / Таланты ----------------




// ---------------- Торговец / Алтарь / Сундук ----------------

function ShopBody() {
  const { t } = useTranslation();
  const ch = useUi((s) => s.character)!;
  return (
    <div className="shop">
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <CurrencyPill amount={ch.gold} />
      </div>
      <MetalTabs
        tabs={[
          { id: "buy", label: t("panels.buy"), content: <ShopBuyList /> },
          { id: "sell", label: t("panels.sell"), content: <ShopSellList /> },
        ]}
      />
    </div>
  );
}

function ShopBuyList() {
  const ch = useUi((s) => s.character)!;
  const shop = useUi((s) => s.shop);
  return (
    <div className="shop">
      {shop.map((id) => {
        const def = ITEMS[id];
        if (!def) return null;
        return (
          <div key={id} className="shop-row wc-slot">
            <ItemTooltip content={itemCard({ itemId: id })}>
              <span className="shop-item">
                <ItemIcon def={def} size={24} />
                <span>{cn(def.name)}</span>
              </span>
            </ItemTooltip>
            <WcButton size="sm" variant={ch.gold >= (def.price || 0) ? "primary" : "stone"} disabled={ch.gold < (def.price || 0)} onClick={() => net.buy(id)}>
              🪙 {def.price}
            </WcButton>
          </div>
        );
      })}
    </div>
  );
}

/** Всё, что можно продать: активное поле текущей формы и рюкзак (без ключевых предметов) */
function ShopSellList() {
  const { t } = useTranslation();
  const ch = useUi((s) => s.character)!;
  const items = ch.items.filter((i) => (i.storage === "BACKPACK" || i.storage === "ACTIVE") && ITEMS[i.itemId] && !isKeyItem(ITEMS[i.itemId]));
  if (!items.length) return <p className="shop-empty">{t("panels.nothing_to_sell")}</p>;
  // рюкзак первым — оттуда продают чаще; внутри — по имени
  const sorted = [...items].sort((a, b) => (a.storage === b.storage ? cn(ITEMS[a.itemId].name).localeCompare(cn(ITEMS[b.itemId].name)) : a.storage === "BACKPACK" ? -1 : 1));
  return (
    <div className="shop">
      {sorted.map((it) => {
        const def = ITEMS[it.itemId];
        const each = sellPriceEach(it);
        return (
          <div key={it.id} className="shop-row wc-slot">
            <ItemTooltip content={itemCard(it)}>
              <span className="shop-item">
                <ItemIcon def={def} size={24} />
                <span>
                  {cn(def.name)}
                  {tierOf(it) > 1 && ` ${"I".repeat(tierOf(it))}`}
                  {it.qty > 1 && ` ×${it.qty}`}
                  {it.storage === "ACTIVE" && <small className="shop-tag"> equipped</small>}
                </span>
              </span>
            </ItemTooltip>
            <span className="shop-btns">
              {it.qty > 1 && (
                <WcButton size="sm" variant="stone" onClick={() => net.sell(it.id, 1)}>
                  1 · 🪙 {each}
                </WcButton>
              )}
              <WcButton size="sm" variant="primary" onClick={() => net.sell(it.id)}>
                {it.qty > 1 ? t("panels.sell_all") : ""}🪙 {each * it.qty}
              </WcButton>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function AltarBody() {
  const { t } = useTranslation();
  const ch = useUi((s) => s.character)!;
  return (
    <>
      <p style={{ marginTop: 0 }}>{t("panels.altar_intro")}</p>
      {ch.ritualForms.map((f) => (
        <div key={f} className="altar-ritual wc-slot">
          <span className="altar-face">🐐</span>
          <div className="altar-info">
            <b>{t("panels.ritual_of", { form: cn(FORMS[f].name) })}</b>
            <span className="wc-muted">{cdesc(`form.${f}`, FORMS[f].description)}</span>
          </div>
          <WcButton size="sm" variant="gold" onClick={() => net.ritual(f)}>
            {t("panels.perform")}
          </WcButton>
        </div>
      ))}
      <div className="altar-forms">
        {ch.forms.map((f) => (
          <div key={f.type} className="altar-form wc-slot">
            <span className="altar-face">{f.type === "SLOUGHED" ? "💀" : f.type === "DISTILLER" ? "🧙" : f.type === "BREAKER" ? "🛡️" : "🧔"}</span>
            <div className="altar-info">
              <b>{cn(f.name)}</b>
              <span className="wc-muted">
                <WcLevel level={f.level} /> {t("panels.level")}
              </span>
            </div>
            {f.type === ch.form.type ? (
              <span className="wc-label">{t("panels.current")}</span>
            ) : (
              <WcButton size="sm" variant="gold" onClick={() => net.switchForm(f.type)}>
                {t("panels.accept")}
              </WcButton>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

export function Panels() {
  const { t } = useTranslation();
  const panel = useUi((s) => s.panel);
  const ch = useUi((s) => s.character);
  const questNpcName = useUi((s) => s.questNpcName);
  if (!ch) return null;
  return (
    <>
      <ChainedModal open={panel === "inventory"} onClose={close} title={t("panels.gear", { form: cn(ch.form.name) })} width={520}>
        <InventoryBody />
      </ChainedModal>
      <RitualWindow open={panel === "ritual"} onClose={close} />
      <ChainedModal open={panel === "shop"} onClose={close} title={t("panels.trader")} width={460}>
        <ShopBody />
      </ChainedModal>
      <ChainedModal open={panel === "altar"} onClose={close} title={t("panels.altar")} gold width={460}>
        <AltarBody />
      </ChainedModal>
      <ChainedModal open={panel === "quests"} onClose={close} title={questNpcName || t("panels.quests")} width={460}>
        <QuestPanel />
      </ChainedModal>
      <ChainedModal open={panel === "party"} onClose={close} title={t("panels.party")} width={420}>
        <PartyPanel />
      </ChainedModal>
      <ChainedModal open={panel === "stash"} onClose={close} title={t("panels.stash")} width={420} footer={<WcButton onClick={close}>{t("panels.close")}</WcButton>}>
        <p style={{ margin: 0 }}>{t("panels.stash_soon")}</p>
      </ChainedModal>
    </>
  );
}
