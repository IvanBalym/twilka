import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import {
  ChainedModal,
  CurrencyPill,
  ItemTooltip,
  MetalTabs,
  ShapeGrid,
  SHAPE_GRID_PAD,
  StoneDrawer,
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
  SEQUENCE_SLOTS,
  SEQ_SOFT_CAP,
  SEQ_OVERFLOW_DELAY,
  ELEMENT_COLOR,
  isElement,
  skillKind,
  shapeCells,
  SKILLS,
  starCells,
  OVERWEIGHT_THRESHOLD,
  canMerge,
  spentPoints,
  talentState,
  totalPoints,
  isLearned,
  tierOf,
  isKeyItem,
  sellPriceEach,
  type GridSpec,
  type ItemInstance,
} from "@twilka/shared";
import { createPortal } from "react-dom";
import { net } from "../net/connection";
import { pushToast, useUi } from "../state/ui";
import { ItemIcon, itemCard, itemRarity, statLines } from "./itemVisual";
import { PartyPanel } from "./Party";
import { QuestPanel } from "./Quests";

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
        name: def.name,
        rarity: itemRarity(def),
        qty: i.qty,
        tier: tierOf(i),
        icon: <ItemIcon def={def} size={22} />,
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
      else if (t) pushToast(t.grid === "ACTIVE" && !isGear(ITEMS[d.itemId]) ? "Only gear goes on the active grid" : "Doesn't fit here", "warn");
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
        <div className="wc-shape__icon" style={{ left: (cells[0][0] - grab[0] - 0.5) * cell, top: (cells[0][1] - grab[1] - 0.5) * cell, width: cell, height: cell, fontSize: cell * 0.55 }}>
          <ItemIcon def={def} size={22} />
        </div>
      </div>
    );
  }

  const st = ch.form.stats;
  const over = ch.weight > st.maxWeight * OVERWEIGHT_THRESHOLD;
  return (
    <div className="inv2">
      <div className="inv2-head">
        <span className="wc-label">Active grid · {n}×{n}</span>
        <small>drag · tap again to rotate · drop on an identical item to merge</small>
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
                {dropArm === selected.id ? "Tap again to drop" : "Drop"}
              </WcButton>
            )}
            <small className="inv2-sel__value">{isKeyItem(selDef) ? "Key item — can't be sold or dropped" : `Sells for 🪙 ${sellPriceEach(selected) * selected.qty}`}</small>
          </div>
        </div>
      )}

      <div className="inv2-head">
        <span className="wc-label">Backpack</span>
        <small>gives no stats, but has weight</small>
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
            <span>{s.label}</span>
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
                {x.active ? "✦" : "◇"} {x.text} <small>({x.have}/{x.need})</small>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Боевой Ритуал: Сиквенс / Колода / Таланты ----------------

function SkillChip({ id, onClick, count, disabled, dim }: { id: string; onClick?: () => void; count?: string; disabled?: boolean; dim?: boolean }) {
  const sk = SKILLS[id];
  if (!sk) return null;
  return (
    <button className={`skill-chip skill-chip--${skillKind(sk)}${sk.negative ? " neg" : ""}${disabled ? " off" : ""}${dim ? " dim" : ""}`} onClick={onClick} title={sk.description}>
      <span className="skill-chip__ico">{sk.icon || "✦"}</span>
      <span className="skill-chip__body">
        <b>
          {sk.name}
          {skillKind(sk) !== "action" && <em className="skill-chip__kind">{skillKind(sk) === "modifier" ? "MOD" : "PRIMER"}</em>}
          {sk.combo && <em className="skill-chip__kind skill-chip__kind--combo">COMBO</em>}
        </b>
        {(sk.tags?.length || sk.modifier?.appliesTo?.length) ? (
          <span className="skill-chip__tags">
            {sk.tags?.map((t) => (
              <i key={t} style={isElement(t) ? { color: ELEMENT_COLOR[t] === "#1c1a22" ? "#8a7cff" : ELEMENT_COLOR[t] } : undefined}>
                {t}
              </i>
            ))}
            {sk.modifier?.appliesTo?.length ? <i className="to">→ {sk.modifier.appliesTo.join(", ")}</i> : null}
          </span>
        ) : null}
        <small>
          {(sk.delayMs / 1000).toFixed(1)} s{sk.manaCost ? ` · ${sk.manaCost} mana` : ""}
          {sk.range ? ` · ${sk.range} m` : ""}
          {sk.cooldownMs ? ` · CD ${sk.cooldownMs / 1000} s` : ""}
        </small>
        <small className="skill-chip__desc">{sk.description}</small>
      </span>
      {count && <span className="skill-chip__count">{count}</span>}
    </button>
  );
}

function SequenceEditor() {
  const ch = useUi((s) => s.character)!;
  const [slots, setSlots] = useState<string[]>(ch.form.sequence);
  useEffect(() => setSlots(ch.form.sequence), [ch.form.sequence]);
  const pool = ch.form.skillPool;
  const avail = new Set<string>(pool.filter((p) => p.available).map((p) => p.id));
  return (
    <>
      <p className="ritual-hint">
        Skills fire in a loop, left to right. A MOD empowers the next matching skill (by tags); if the next skill doesn&apos;t match, the mod fizzles. Past {SEQ_SOFT_CAP} slots the whole Ritual slows by {Math.round(SEQ_OVERFLOW_DELAY * 100)}% per extra slot.
      </p>
      <div className="seq-slots">
        {Array.from({ length: Math.min(SEQUENCE_SLOTS, Math.max(4, slots.length + 1)) }, (_, i) => (
          <div key={i} className={`seq-slot${i >= SEQ_SOFT_CAP ? " seq-slot--over" : ""}`} onClick={() => slots[i] && setSlots(slots.filter((_, k) => k !== i))}>
            <span className="seq-slot__n">{i + 1}</span>
            {slots[i] ? <SkillChip id={slots[i]} disabled={!avail.has(slots[i])} /> : <span className="seq-slot__empty">empty</span>}
          </div>
        ))}
      </div>
      <div className="wc-label" style={{ margin: "12px 0 6px" }}>
        Available skills
      </div>
      <div className="skill-pool">
        {pool.map((p) => (
          <SkillChip
            key={p.id}
            id={p.id}
            disabled={!p.available}
            count={p.source === "item" ? "item" : p.source === "talent" ? "talent" : p.source === "legacy" ? "legacy" : undefined}
            onClick={() => p.available && slots.length < SEQUENCE_SLOTS && setSlots([...slots, p.id])}
          />
        ))}
      </div>
      <div className="ritual-save">
        <WcButton block disabled={!slots.length} onClick={() => net.setSequence(slots)}>
          Save Ritual
        </WcButton>
      </div>
    </>
  );
}

function DeckEditor() {
  const ch = useUi((s) => s.character)!;
  const [deck, setDeck] = useState<string[]>(ch.form.deck);
  useEffect(() => setDeck(ch.form.deck), [ch.form.deck]);
  const count = (id: string) => deck.filter((d) => d === id).length;
  const owned = (id: string) => ch.cards[id] || 0;
  // Human Memory: копии сверх коллекции берутся из памяти человека
  const memorySet = new Set(ch.form.memory);
  const memoryUsed = [...new Set<string>(deck)].reduce<number>((a, id) => a + Math.max(0, count(id) - owned(id)), 0);
  const canAdd = (id: string) => deck.length < ch.form.deckLimit && (count(id) < owned(id) || (memorySet.has(id) && memoryUsed < ch.form.memoryLimit));
  const ids = Object.keys(ch.cards).filter((id) => SKILLS[id]).sort((a, b) => Number(!!SKILLS[a].negative) - Number(!!SKILLS[b].negative));
  const memoryIds = ch.form.memory.filter((id) => !ch.cards[id] && SKILLS[id]);
  const row = (id: string, label: string) => (
    <div key={id} className="deck-row">
      <SkillChip id={id} count={label} dim={!count(id)} />
      <div className="deck-row__btns">
        <WcButton size="sm" variant="stone" disabled={!count(id)} onClick={() => setDeck(deck.filter((d, i) => !(d === id && i === deck.lastIndexOf(id))))}>
          −
        </WcButton>
        <WcButton size="sm" variant="gold" disabled={!canAdd(id)} onClick={() => setDeck([...deck, id])}>
          +
        </WcButton>
      </div>
    </div>
  );
  return (
    <>
      <p className="ritual-hint">The deck is shuffled; you draw a hand of 4 and play it left to right. When the hand is spent you draw 4 more; when the deck runs out it reshuffles. A smaller deck reshuffles more often.</p>
      <div className="deck-count">
        Deck: <b>{deck.length}</b> / {ch.form.deckLimit} <small>(min {ch.form.deckMin})</small>
      </div>
      <div className="skill-pool">{ids.map((id) => row(id, `${count(id)}/${owned(id)}`))}</div>
      {ch.form.memory.length > 0 && (
        <>
          <div className="wc-label" style={{ margin: "12px 0 6px" }}>
            Human Memory · {memoryUsed}/{ch.form.memoryLimit}
          </div>
          {ch.form.memoryLimit === 0 && <p className="ritual-hint">The parasite has eaten your memories. Resist picks give slots back; Embrace picks take them.</p>}
          <div className="skill-pool">{memoryIds.map((id) => row(id, `${count(id)} · memory`))}</div>
        </>
      )}
      <div className="ritual-save">
        <WcButton block disabled={deck.length < ch.form.deckMin} onClick={() => net.setDeck(deck)}>
          Save deck
        </WcButton>
      </div>
    </>
  );
}

/**
 * Дерево талантов (docs/COMBAT.md §18): колонка = ветка, сверху вниз — глубина.
 * Круглые узлы — скиллы (без них скилла у героя нет), квадратные — пассивы и улучшения.
 * Линия от узла к узлу — требование; очков всегда меньше, чем узлов, капстоун — один на выбор.
 */
function TalentsBody() {
  const ch = useUi((s) => s.character)!;
  const def = FORMS[ch.form.type];
  const learned = ch.form.talents;
  const level = ch.form.level;
  const [selId, setSelId] = useState<string | null>(null);
  const sel = def.talents.find((t) => t.id === selId) ?? null;
  const selState = sel ? talentState(sel, def, learned, level) : null;
  const iconOf = (t: (typeof def.talents)[number]) => t.icon ?? (t.skillId ? SKILLS[t.skillId]?.icon : undefined) ?? def.branches[t.col]?.icon ?? "◆";
  const buyable = def.talents.filter((t) => !t.granted).length;
  const selSkill = sel?.skillId ? SKILLS[sel.skillId] : undefined;
  return (
    <div className="ttree">
      <div className="forks__top">
        <span>
          Points: <b>{ch.form.talentPoints}</b> · spent {spentPoints(learned, def)}/{totalPoints(def, def.maxLevel)} of {buyable} talents
        </span>
        {spentPoints(learned, def) > 0 && (
          <WcButton size="sm" variant="stone" onClick={() => net.resetTalents()}>
            Reset
          </WcButton>
        )}
      </div>
      <div className="ttree__cols" style={{ gridTemplateColumns: `repeat(${def.branches.length}, 1fr)` }}>
        {def.branches.map((b, c) => {
          const nodes = def.talents.filter((t) => t.col === c).sort((x, y) => x.row - y.row);
          return (
            <div key={c} className="ttree__col">
              <div className="forks__branch">
                {b.icon} {b.name}
              </div>
              {nodes.map((t, i) => {
                const got = isLearned(t, learned);
                const st = talentState(t, def, learned, level).state;
                const linked = i > 0 && t.requires?.includes(nodes[i - 1].id);
                const skill = t.skillId ? SKILLS[t.skillId] : undefined;
                return (
                  <div key={t.id} className="forks__cell">
                    {i > 0 && <span className={`ttree__link${linked ? "" : " ttree__link--gap"}${got ? " on" : ""}`} />}
                    <button
                      className={`fork-node${t.type === "active" ? " fork-node--skill" : ""}${got ? " chosen" : ""}${st === "excluded" ? " passed" : ""}${st === "locked" ? " locked" : ""}${st === "available" ? " avail" : ""}${selId === t.id ? " sel" : ""}`}
                      onClick={() => setSelId(t.id === selId ? null : t.id)}
                    >
                      <span>{iconOf(t)}</span>
                      {skill?.combo && <em className="fork-node__tag">C</em>}
                      {!got && <em className="fork-node__lv">{t.level}</em>}
                    </button>
                    <small className="fork-node__name">{t.name}</small>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {sel && (
        <div className="ttree__info">
          <div className="talent__head">
            <b>
              {iconOf(sel)} {sel.name}
            </b>
            <small>
              {def.branches[sel.col]?.name} · {sel.type === "active" ? (selSkill?.combo ? "combo skill" : "skill") : sel.group ? "capstone" : "passive"} · Lv {sel.level}
            </small>
          </div>
          {sel.skillId && <SkillChip id={sel.skillId} />}
          {!sel.skillId && <small>{sel.description}</small>}
          {(sel.copies ?? 1) > 1 && <small>Adds {sel.copies} cards to your collection.</small>}
          {sel.requires?.length ? <small>Needs: {sel.requires.map((r) => def.talents.find((t) => t.id === r)?.name ?? r).join(", ")}</small> : null}
          {selState?.reason && <small className="quest__reason">{selState.reason}</small>}
          {sel.granted && <small>Known from the start.</small>}
          {selState?.state !== "maxed" && (
            <WcButton size="sm" variant="gold" disabled={selState?.state !== "available"} onClick={() => net.learnTalent(sel.id)}>
              Learn
            </WcButton>
          )}
        </div>
      )}
    </div>
  );
}

function RitualBody() {
  const ch = useUi((s) => s.character)!;
  return (
    <MetalTabs
      tabs={[
        { id: "ritual", label: ch.form.mode === "SEQUENCE" ? "Sequence" : "Deck", content: ch.form.mode === "SEQUENCE" ? <SequenceEditor /> : <DeckEditor /> },
        { id: "talents", label: ch.form.talentPoints > 0 ? `Talents (+${ch.form.talentPoints})` : "Talents", content: <TalentsBody /> },
      ]}
    />
  );
}

// ---------------- Торговец / Алтарь / Сундук ----------------

function ShopBody() {
  const ch = useUi((s) => s.character)!;
  return (
    <div className="shop">
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <CurrencyPill amount={ch.gold} />
      </div>
      <MetalTabs
        tabs={[
          { id: "buy", label: "Buy", content: <ShopBuyList /> },
          { id: "sell", label: "Sell", content: <ShopSellList /> },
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
                <span>{def.name}</span>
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
  const ch = useUi((s) => s.character)!;
  const items = ch.items.filter((i) => (i.storage === "BACKPACK" || i.storage === "ACTIVE") && ITEMS[i.itemId] && !isKeyItem(ITEMS[i.itemId]));
  if (!items.length) return <p className="shop-empty">Nothing to sell.</p>;
  // рюкзак первым — оттуда продают чаще; внутри — по имени
  const sorted = [...items].sort((a, b) => (a.storage === b.storage ? ITEMS[a.itemId].name.localeCompare(ITEMS[b.itemId].name) : a.storage === "BACKPACK" ? -1 : 1));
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
                  {def.name}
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
                {it.qty > 1 ? "All · " : ""}🪙 {each * it.qty}
              </WcButton>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function AltarBody() {
  const ch = useUi((s) => s.character)!;
  return (
    <>
      <p style={{ marginTop: 0 }}>Each form has its own level, talents, active grid and Ritual; the backpack is shared.</p>
      {ch.ritualForms.map((f) => (
        <div key={f} className="altar-ritual wc-slot">
          <span className="altar-face">🐐</span>
          <div className="altar-info">
            <b>Ritual: {FORMS[f].name}</b>
            <span className="wc-muted">{FORMS[f].description}</span>
          </div>
          <WcButton size="sm" variant="gold" onClick={() => net.ritual(f)}>
            Perform
          </WcButton>
        </div>
      ))}
      <div className="altar-forms">
        {ch.forms.map((f) => (
          <div key={f.type} className="altar-form wc-slot">
            <span className="altar-face">{f.type === "SLOUGHED" ? "💀" : f.type === "DISTILLER" ? "🧙" : f.type === "BREAKER" ? "🛡️" : "🧔"}</span>
            <div className="altar-info">
              <b>{f.name}</b>
              <span className="wc-muted">
                <WcLevel level={f.level} /> level
              </span>
            </div>
            {f.type === ch.form.type ? (
              <span className="wc-label">Current</span>
            ) : (
              <WcButton size="sm" variant="gold" onClick={() => net.switchForm(f.type)}>
                Accept
              </WcButton>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

export function Panels() {
  const panel = useUi((s) => s.panel);
  const ch = useUi((s) => s.character);
  const questNpcName = useUi((s) => s.questNpcName);
  if (!ch) return null;
  return (
    <>
      <ChainedModal open={panel === "inventory"} onClose={close} title={`Gear · ${ch.form.name}`} width={520}>
        <InventoryBody />
      </ChainedModal>
      <StoneDrawer open={panel === "ritual"} onClose={close} title="Battle Ritual">
        <RitualBody />
      </StoneDrawer>
      <ChainedModal open={panel === "shop"} onClose={close} title="Trader" width={460}>
        <ShopBody />
      </ChainedModal>
      <ChainedModal open={panel === "altar"} onClose={close} title="Altar of Reflections" gold width={460}>
        <AltarBody />
      </ChainedModal>
      <ChainedModal open={panel === "quests"} onClose={close} title={questNpcName || "Quests"} width={460}>
        <QuestPanel />
      </ChainedModal>
      <ChainedModal open={panel === "party"} onClose={close} title="Party" width={420}>
        <PartyPanel />
      </ChainedModal>
      <ChainedModal open={panel === "stash"} onClose={close} title="Shared Chest" width={420} footer={<WcButton onClick={close}>Close</WcButton>}>
        <p style={{ margin: 0 }}>Coming soon: account-wide storage.</p>
      </ChainedModal>
    </>
  );
}
