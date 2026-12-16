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
  forkLevel,
  forkPick,
  forkRows,
  tierOf,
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
  { k: "maxMp", label: "Мана" },
  { k: "ad", label: "Атака (AD)" },
  { k: "ap", label: "Магия (AP)" },
  { k: "haste", label: "Haste", pct: true },
  { k: "moveSpeed", label: "Скорость" },
  { k: "str", label: "Сила" },
  { k: "agi", label: "Ловкость" },
  { k: "int", label: "Интеллект" },
  { k: "armor", label: "Броня" },
  { k: "crit", label: "Крит", pct: true },
  { k: "dodge", label: "Уклонение", pct: true },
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
      else if (t) pushToast(t.grid === "ACTIVE" && !isGear(ITEMS[d.itemId]) ? "На активное поле кладут только снаряжение" : "Сюда не помещается", "warn");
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
        <span className="wc-label">Активное поле · {n}×{n}</span>
        <small>тяни · второе касание — поворот · на такой же — слияние</small>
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
          {selDef.use && (
            <div className="inv2-sel__btns">
              <WcButton size="sm" variant="primary" onClick={() => net.use(selected.id)}>
                Использовать
              </WcButton>
            </div>
          )}
        </div>
      )}

      <div className="inv2-head">
        <span className="wc-label">Рюкзак</span>
        <small>статов не даёт, но весит</small>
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
          {(sk.delayMs / 1000).toFixed(1)} с{sk.manaCost ? ` · ${sk.manaCost} маны` : ""}
          {sk.range ? ` · ${sk.range} м` : ""}
          {sk.cooldownMs ? ` · КД ${sk.cooldownMs / 1000} с` : ""}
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
            {slots[i] ? <SkillChip id={slots[i]} disabled={!avail.has(slots[i])} /> : <span className="seq-slot__empty">пусто</span>}
          </div>
        ))}
      </div>
      <div className="wc-label" style={{ margin: "12px 0 6px" }}>
        Доступные скиллы
      </div>
      <div className="skill-pool">
        {pool.map((p) => (
          <SkillChip
            key={p.id}
            id={p.id}
            disabled={!p.available}
            count={p.source === "item" ? "предмет" : p.source === "talent" ? "талант" : undefined}
            onClick={() => p.available && slots.length < SEQUENCE_SLOTS && setSlots([...slots, p.id])}
          />
        ))}
      </div>
      <div className="ritual-save">
        <WcButton block disabled={!slots.length} onClick={() => net.setSequence(slots)}>
          Сохранить Ритуал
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
  const ids = Object.keys(ch.cards).filter((id) => SKILLS[id]).sort((a, b) => Number(!!SKILLS[a].negative) - Number(!!SKILLS[b].negative));
  return (
    <>
      <p className="ritual-hint">Колода тасуется, в руку берутся 4 карты и играются слева направо. Рука отыграна — добор следующих 4; кончилась колода — перетасовка. Чем меньше колода, тем чаще перетасовка.</p>
      <div className="deck-count">
        В колоде: <b>{deck.length}</b> / {ch.form.deckLimit} <small>(минимум 4)</small>
      </div>
      <div className="skill-pool">
        {ids.map((id) => (
          <div key={id} className="deck-row">
            <SkillChip id={id} count={`${count(id)}/${ch.cards[id]}`} dim={!count(id)} />
            <div className="deck-row__btns">
              <WcButton size="sm" variant="stone" disabled={!count(id)} onClick={() => setDeck(deck.filter((d, i) => !(d === id && i === deck.lastIndexOf(id))))}>
                −
              </WcButton>
              <WcButton size="sm" variant="gold" disabled={count(id) >= ch.cards[id] || deck.length >= ch.form.deckLimit} onClick={() => setDeck([...deck, id])}>
                +
              </WcButton>
            </div>
          </div>
        ))}
      </div>
      <div className="ritual-save">
        <WcButton block disabled={deck.length < 4} onClick={() => net.setDeck(deck)}>
          Сохранить колоду
        </WcButton>
      </div>
    </>
  );
}

/**
 * «Скважина» (The Well) — таланты как бурение вглубь. Каждая развилка — пласт на своей глубине (уровне).
 * От ствола расходятся три жилы (ветки формы); выбранная жила наполняется светящейся жижей цвета ветки,
 * две другие пересыхают и трескаются. Пласты, до которых ещё не добурились, скрыты под породой.
 * Ровно один выбор на пласт (docs/COMBAT.md §5).
 */
const VEIN_COLORS = ["#ff9a3a", "#4fd2c0", "#b48cff"];

function TalentsBody() {
  const ch = useUi((s) => s.character)!;
  const def = FORMS[ch.form.type];
  const learned = ch.form.talents;
  const level = ch.form.level;
  const [selId, setSelId] = useState<string | null>(null);
  const sel = def.talents.find((t) => t.id === selId) ?? null;
  const selState = sel ? talentState(sel, def, learned, level) : null;
  const rows = forkRows(def);
  const picks = rows.filter((r) => forkPick(def, r, learned)).length;
  // глубина заливки ствола: до последнего пласта, где сделан выбор
  const deepest = rows.reduce((acc, r, i) => (forkPick(def, r, learned) ? i + 1 : acc), 0);
  const nextLocked = rows.find((r) => forkLevel(def, r) > level);
  return (
    <div className="well">
      <div className="well__top">
        <span>
          Picks: <b>{ch.form.talentPoints}</b> · drilled {picks}/{rows.length}
          {nextLocked != null && <small> · next stratum at Lv {forkLevel(def, nextLocked)}</small>}
        </span>
        {spentPoints(learned) > 0 && (
          <WcButton size="sm" variant="stone" onClick={() => net.resetTalents()}>
            Cap the well
          </WcButton>
        )}
      </div>
      <div className="well__legend">
        {def.branches.map((b, c) => (
          <span key={c} style={{ color: VEIN_COLORS[c] }}>
            {b.icon} {b.name}
          </span>
        ))}
      </div>
      <div className="well__bore">
        <div className="well__shaft">
          <div className="well__shaft-fill" style={{ height: `${rows.length ? (deepest / rows.length) * 100 : 0}%` }} />
        </div>
        {rows.map((r, depth) => {
          const lv = forkLevel(def, r);
          const open = lv <= level;
          const pick = forkPick(def, r, learned);
          const nodes = def.branches.map((_, c) => def.talents.find((t) => t.row === r && t.col === c));
          return (
            <div key={r} className={`stratum${open ? " stratum--open" : " stratum--rock"}${pick ? " stratum--picked" : ""}`} style={{ ["--depth" as string]: depth }}>
              <div className="stratum__depth">
                <b>Lv {lv}</b>
                <small>{(depth + 1) * 40} ft</small>
              </div>
              <div className="stratum__veins">
                {nodes.map((t, c) => {
                  if (!t) return <div key={c} className="vein vein--empty" />;
                  const taken = !!learned[t.id];
                  const dry = !!pick && !taken;
                  const st = talentState(t, def, learned, level).state;
                  return (
                    <div key={t.id} className={`vein vein--c${c}${taken ? " vein--taken" : ""}${dry ? " vein--dry" : ""}${st === "available" ? " vein--avail" : ""}`} style={{ ["--vein" as string]: VEIN_COLORS[c] }}>
                      <i className="vein__pipe" />
                      <button className={`vein__node vein__node--${t.type}${selId === t.id ? " sel" : ""}`} onClick={() => setSelId(t.id === selId ? null : t.id)} disabled={!open}>
                        <span>{t.type === "active" ? SKILLS[t.skillId!]?.icon ?? "⚔️" : def.branches[c]?.icon ?? "◆"}</span>
                      </button>
                      <small className="vein__name">{t.name}</small>
                    </div>
                  );
                })}
              </div>
              {!open && <div className="stratum__rock">Opens at Lv {lv}</div>}
            </div>
          );
        })}
      </div>
      {sel && (
        <div className="ttree__info">
          <div className="talent__head">
            <b>{sel.name}</b>
            <small>
              {sel.type === "active" ? "Unlocks a skill" : "Passive"} · {def.branches[sel.col]?.name} · Lv {sel.level}
            </small>
          </div>
          <small>{sel.description}</small>
          {sel.stats && (
            <small className="talent__stats">
              {statLines(sel.stats)
                .map((l) => `${l.label} ${l.value}`)
                .join(", ")}
            </small>
          )}
          {selState?.reason && <small className="quest__reason">{selState.reason}</small>}
          {selState?.state !== "maxed" && (
            <WcButton size="sm" variant="gold" disabled={selState?.state !== "available"} onClick={() => net.learnTalent(sel.id)}>
              Drill this vein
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
        { id: "ritual", label: ch.form.mode === "SEQUENCE" ? "Сиквенс" : "Колода", content: ch.form.mode === "SEQUENCE" ? <SequenceEditor /> : <DeckEditor /> },
        { id: "talents", label: ch.form.talentPoints > 0 ? `Таланты (+${ch.form.talentPoints})` : "Таланты", content: <TalentsBody /> },
      ]}
    />
  );
}

// ---------------- Торговец / Алтарь / Сундук ----------------

function ShopBody() {
  const ch = useUi((s) => s.character)!;
  const shop = useUi((s) => s.shop);
  return (
    <div className="shop">
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <CurrencyPill amount={ch.gold} />
      </div>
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

function AltarBody() {
  const ch = useUi((s) => s.character)!;
  return (
    <>
      <p style={{ marginTop: 0 }}>Each form has its own level, talents, active grid and Ritual; the backpack is shared.</p>
      {ch.ritualForms.map((f) => (
        <div key={f} className="altar-ritual wc-slot">
          <span className="altar-face">🐐</span>
          <div className="altar-info">
            <b>Ритуал: {FORMS[f].name}</b>
            <span className="wc-muted">{FORMS[f].description}</span>
          </div>
          <WcButton size="sm" variant="gold" onClick={() => net.ritual(f)}>
            Провести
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
                <WcLevel level={f.level} /> уровень
              </span>
            </div>
            {f.type === ch.form.type ? (
              <span className="wc-label">Текущая</span>
            ) : (
              <WcButton size="sm" variant="gold" onClick={() => net.switchForm(f.type)}>
                Принять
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
      <ChainedModal open={panel === "inventory"} onClose={close} title={`Снаряжение · ${ch.form.name}`} width={520}>
        <InventoryBody />
      </ChainedModal>
      <StoneDrawer open={panel === "ritual"} onClose={close} title="Боевой Ритуал">
        <RitualBody />
      </StoneDrawer>
      <ChainedModal open={panel === "shop"} onClose={close} title="Торговец" width={460}>
        <ShopBody />
      </ChainedModal>
      <ChainedModal open={panel === "altar"} onClose={close} title="Алтарь Отражений" gold width={460}>
        <AltarBody />
      </ChainedModal>
      <ChainedModal open={panel === "quests"} onClose={close} title={questNpcName || "Задания"} width={460}>
        <QuestPanel />
      </ChainedModal>
      <ChainedModal open={panel === "party"} onClose={close} title="Группа" width={420}>
        <PartyPanel />
      </ChainedModal>
      <ChainedModal open={panel === "stash"} onClose={close} title="Общий сундук" width={420} footer={<WcButton onClick={close}>Закрыть</WcButton>}>
        <p style={{ margin: 0 }}>Скоро: общий склад аккаунта.</p>
      </ChainedModal>
    </>
  );
}
