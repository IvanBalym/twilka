import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { analyzeSequence, SEQ_OVERFLOW_DELAY, SEQ_SOFT_CAP, SEQUENCE_SLOTS, SKILLS, skillKind, type SkillPoolEntry } from "@twilka/shared";
import { appliesText, comboText, elementTint, kindLabel, NodeGlyph, skillGlyphKind, TagChip } from "./glyphs";
import { cdesc, cn, rt } from "../../i18n";
import { useBoxes, type Box } from "./measure";
import { SkillStats } from "./TalentTree";

const PER_ROW = 4;

type Payload = { from: "pool"; id: string } | { from: "slot"; index: number; id: string };
interface DragState {
  p: Payload;
  x: number;
  y: number;
  over: string | null;
}

export interface SequenceEditorProps {
  formName: string;
  saved: string[];
  pool: SkillPoolEntry[];
  onSave: (slots: string[]) => void;
  /** скилл не изучен — перейти к его узлу в дереве */
  onLearn: (skillId: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

type Filter = "all" | "form" | "legacy" | "items" | "unlearned";

export function SequenceEditor({ formName, saved, pool, onSave, onLearn, onDirtyChange }: SequenceEditorProps) {
  const [slots, setSlots] = useState<string[]>(saved);
  const savedKey = saved.join("|");
  useEffect(() => setSlots(saved), [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = slots.join("|") !== savedKey;
  useEffect(() => onDirtyChange?.(dirty), [dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const [sel, setSel] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [drag, setDrag] = useState<DragState | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [dropped, setDropped] = useState<number | null>(null);
  const avail = useMemo(() => new Set(pool.filter((p) => p.available).map((p) => p.id)), [pool]);
  const analysis = useMemo(() => analyzeSequence(slots, SKILLS), [slots]);

  // ---- раскладка «змейкой»: ряд 0 слева направо, ряд 1 справа налево…
  const cells = Math.min(SEQUENCE_SLOTS, slots.length + (slots.length < SEQUENCE_SLOTS ? 1 : 0));
  const rows = Math.max(1, Math.ceil(cells / PER_ROW));
  const cellOf = (k: number) => {
    const r = Math.floor(k / PER_ROW);
    const c = r % 2 === 0 ? k % PER_ROW : PER_ROW - 1 - (k % PER_ROW);
    return { r, c };
  };
  const [boardRef, boxes, size] = useBoxes([cells, slots.join("|")]);

  // ---- перетаскивание: мышь — сразу после сдвига, палец по карточке пула — после удержания
  const press = useRef<{ p: Payload; x: number; y: number; t: number; hold: boolean; timer?: number; started: boolean; id: number } | null>(null);
  const blockScroll = useRef<((e: TouchEvent) => void) | null>(null);

  const findDrop = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? null;

  const startDrag = (x: number, y: number) => {
    const pr = press.current;
    if (!pr) return;
    pr.started = true;
    navigator.vibrate?.(8);
    setDrag({ p: pr.p, x, y, over: findDrop(x, y) });
    const block = (e: TouchEvent) => e.preventDefault();
    blockScroll.current = block;
    window.addEventListener("touchmove", block, { passive: false });
  };

  const endPress = () => {
    const pr = press.current;
    if (pr?.timer) clearTimeout(pr.timer);
    press.current = null;
    if (blockScroll.current) window.removeEventListener("touchmove", blockScroll.current);
    blockScroll.current = null;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
  };

  function onMove(e: PointerEvent) {
    const pr = press.current;
    if (!pr || e.pointerId !== pr.id) return;
    const dist = Math.hypot(e.clientX - pr.x, e.clientY - pr.y);
    if (!pr.started) {
      if (pr.hold) {
        if (dist > 10) endPress(); // палец поехал до удержания — это прокрутка
        return;
      }
      if (dist > 6) startDrag(e.clientX, e.clientY);
      return;
    }
    // автопрокрутка у краёв, чтобы дотянуться до доски из пула и обратно
    const sc = scrollRef.current;
    if (sc) {
      const r = sc.getBoundingClientRect();
      if (e.clientY < r.top + 56) sc.scrollTop -= 14;
      else if (e.clientY > r.bottom - 56) sc.scrollTop += 14;
    }
    setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY, over: findDrop(e.clientX, e.clientY) } : d));
  }

  function onUp(e: PointerEvent) {
    const pr = press.current;
    if (!pr || e.pointerId !== pr.id) return;
    if (pr.started) drop(pr.p, findDrop(e.clientX, e.clientY));
    else if (pr.p.from === "slot") setSel((s) => (s === (pr.p as { index: number }).index ? null : (pr.p as { index: number }).index));
    else if (pr.p.from === "pool" && avail.has(pr.p.id)) add(pr.p.id);
    setDrag(null);
    endPress();
  }

  function onCancel() {
    setDrag(null);
    endPress();
  }

  const onPress = (e: RPointerEvent, p: Payload, hold: boolean) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (p.from === "pool" && !avail.has(p.id)) return;
    endPress();
    const useHold = hold && e.pointerType !== "mouse";
    press.current = { p, x: e.clientX, y: e.clientY, t: Date.now(), hold: useHold, started: false, id: e.pointerId };
    if (useHold) press.current.timer = window.setTimeout(() => startDrag(e.clientX, e.clientY), 240);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  useEffect(() => () => endPress(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const pulse = (i: number) => {
    setDropped(i);
    setTimeout(() => setDropped((d) => (d === i ? null : d)), 500);
  };

  const add = (id: string) => {
    if (slots.length >= SEQUENCE_SLOTS) return;
    setSlots((s) => [...s, id]);
    pulse(slots.length);
  };

  function drop(p: Payload, target: string | null) {
    if (!target) return;
    if (target === "pool") {
      if (p.from === "slot") {
        setSlots((s) => s.filter((_, i) => i !== p.index));
        setSel(null);
      }
      return;
    }
    const to = Number(target.split(":")[1]);
    if (p.from === "pool") {
      if (slots.length >= SEQUENCE_SLOTS) return;
      setSlots((s) => {
        const out = [...s];
        out.splice(Math.min(to, out.length), 0, p.id);
        return out;
      });
      pulse(Math.min(to, slots.length));
    } else {
      setSlots((s) => {
        const out = [...s];
        const [x] = out.splice(p.index, 1);
        out.splice(Math.min(to, out.length), 0, x);
        return out;
      });
      setSel(Math.min(to, slots.length - 1));
      pulse(Math.min(to, slots.length - 1));
    }
  }

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= slots.length) return;
    setSlots((s) => {
      const out = [...s];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });
    setSel(j);
  };

  // ---- связи поверх доски
  const pipes = useMemo(() => buildBoardPipes(slots.length, cells, boxes, cellOf), [boxes, slots.length, cells]); // eslint-disable-line react-hooks/exhaustive-deps
  const links = useMemo(() => {
    const out: { key: string; d: string; kind: string; label?: string; mid?: { x: number; y: number } }[] = [];
    analysis.links.forEach((l, n) => {
      const a = boxes[`s${l.from}`];
      const b = boxes[`s${l.to}`];
      if (!a || !b || l.from === l.to) return;
      const sk = SKILLS[slots[l.to]];
      if (l.kind === "combo") {
        const pct = sk?.combo?.mods.find((m) => m.type === "dmgPct");
        const label = `COMBO${pct && pct.type === "dmgPct" ? ` +${Math.round(pct.pct * 100)}%` : ""}`;
        if (Math.abs(a.cy - b.cy) < 2) {
          // дуга в зазоре под рядом (под подписями слотов)
          const ay = a.cy + a.h * 0.42;
          const by = b.cy + b.h * 0.42;
          const apex = Math.max(a.y, b.y) + a.h + 50;
          const cy = 2 * apex - (ay + by) / 2;
          out.push({ key: `c${n}`, d: `M${a.cx} ${ay} Q${(a.cx + b.cx) / 2} ${cy} ${b.cx} ${by}`, kind: "combo", label, mid: { x: (a.cx + b.cx) / 2, y: apex } });
        } else {
          // между рядами: дуга выгибается внутрь доски
          const inward = a.cx > size.w / 2 ? -1 : 1;
          const ax = a.cx + inward * a.w * 0.42;
          const bx = b.cx + inward * b.w * 0.42;
          const apexX = (ax + bx) / 2 + inward * 46;
          const cx = 2 * apexX - (ax + bx) / 2;
          out.push({ key: `c${n}`, d: `M${ax} ${a.cy} Q${cx} ${(a.cy + b.cy) / 2} ${bx} ${b.cy}`, kind: "combo", label, mid: { x: apexX, y: (a.cy + b.cy) / 2 } });
        }
      } else {
        // шланг над слотами; подпись — на вершине дуги, выше номеров слотов
        const dy = -a.w * 0.42;
        const top = Math.min(a.cy, b.cy) + dy;
        const my = top - 34;
        out.push({ key: `m${n}`, d: `M${a.cx} ${a.cy + dy} Q${(a.cx + b.cx) / 2} ${my} ${b.cx} ${b.cy + dy}`, kind: l.kind, label: l.kind === "fizzle" ? rt("seq.fizzles") : l.kind === "mod" ? rt("seq.mod") : rt("seq.primed"), mid: { x: (a.cx + b.cx) / 2, y: top - 17 } });
      }
    });
    return out;
  }, [analysis, boxes, slots, size.w]);

  // ---- пул
  const inSeq = (id: string) => slots.map((s, i) => (s === id ? i + 1 : 0)).filter(Boolean);
  const groups: Record<Filter, SkillPoolEntry[]> = {
    all: pool,
    form: pool.filter((p) => (p.source === "base" || p.source === "talent") && p.available),
    legacy: pool.filter((p) => p.source === "legacy"),
    items: pool.filter((p) => p.source === "item"),
    unlearned: pool.filter((p) => !p.available && p.source !== "item"),
  };
  const shown = groups[filter];
  const overflow = Math.max(0, slots.length - SEQ_SOFT_CAP);
  const delayPct = Math.round(100 * (1 + overflow * SEQ_OVERFLOW_DELAY));

  const selId = sel != null ? slots[sel] : undefined;
  const selSk = selId ? SKILLS[selId] : undefined;

  return (
    <div className={`rt-seq${drag ? " rt-seq--dragging" : ""}`}>
      <div className="rt-seq__scroll" ref={scrollRef}>
      <div className="rt-subhead">
        <span>
          {rt("seq.head", { form: cn(formName).toUpperCase() })} · <b>{slots.length}</b> {rt("seq.slots", { count: slots.length })}
        </span>
        <span className={`rt-subhead__delay${overflow ? " hot" : ""}`}>
          {rt("seq.delay")} {delayPct}%{overflow ? ` (+${overflow * Math.round(SEQ_OVERFLOW_DELAY * 100)}%)` : ` (${rt("seq.normal")})`}
        </span>
        <button type="button" className="rt-valve" disabled={!dirty} onClick={() => setSlots(saved)} aria-label={rt("undo_changes")} title={rt("undo_changes")}>
          <ValveGlyph />
        </button>
      </div>

      <div className="rt-board" ref={boardRef} style={{ gridTemplateRows: `repeat(${rows}, auto)` }}>
        <svg className="rt-board__svg" width={size.w} height={size.h} aria-hidden>
          {pipes.map((p) => (
            <path key={p.key} d={p.d} className={`rs-pipe${p.kind === "loop" ? " rs-pipe--loop" : ""}${p.hot ? " rs-pipe--hot" : ""}`} />
          ))}
          {pipes
            .filter((p) => p.arrow)
            .map((p) => (
              <path key={`${p.key}a`} d={p.arrow!} className="rs-arrow" />
            ))}
          {links.map((l) => (
            <path key={l.key} d={l.d} className={`rs-link rs-link--${l.kind}`} pathLength={100} />
          ))}
        </svg>
        {Array.from({ length: cells }, (_, k) => {
          const { r, c } = cellOf(k);
          const id = slots[k];
          const sk = id ? SKILLS[id] : undefined;
          const over = drag?.over === `slot:${k}`;
          const isDragged = drag?.p.from === "slot" && drag.p.index === k;
          const kind = skillGlyphKind(sk);
          const miss = analysis.comboMisses.includes(k);
          const fizz = analysis.fizzles.includes(k);
          return (
            <div
              key={k}
              data-drop={`slot:${k}`}
              className={`rt-slot${id ? "" : " rt-slot--add"}${k >= SEQ_SOFT_CAP ? " rt-slot--over" : ""}${sel === k ? " rt-slot--sel" : ""}${over ? " rt-slot--target" : ""}${isDragged ? " rt-slot--ghosted" : ""}${dropped === k ? " rt-slot--dropped" : ""}`}
              style={{ gridRow: r + 1, gridColumn: c + 1 }}
              onPointerDown={id ? (e) => onPress(e, { from: "slot", index: k, id }, false) : undefined}
            >
              <span data-key={`s${k}`} className="rt-slot__anchor">
                {id ? (
                  <NodeGlyph kind={kind} state={avail.has(id) || pool.some((p) => p.id === id && p.source === "item") ? "learned" : "lockedPath"} iconId={id} tint={elementTint(sk)} size={kind === "mod" ? 50 : 54} />
                ) : (
                  <span className="rt-slot__plus">+</span>
                )}
                <i className="rt-slot__n">{k + 1}</i>
                {fizz && <i className="rt-slot__steam" />}
                {miss && <i className="rt-slot__miss" title={rt("seq.combo_miss")}>⛓</i>}
              </span>
              {id ? (
                <>
                  <span className="rt-slot__name">{cn(sk?.name ?? id)}</span>
                  <span className="rt-slot__meta">{slotMeta(id)}</span>
                </>
              ) : (
                <span className="rt-slot__meta">{slots.length ? rt("seq.drop_or_tap") : rt("seq.empty")}</span>
              )}
            </div>
          );
        })}
        {links
          .filter((l) => l.label && l.mid)
          .map((l) => (
            <span key={`${l.key}t`} className={`rs-label rs-label--${l.kind}`} style={{ left: l.mid!.x, top: l.mid!.y }}>
              {l.label}
            </span>
          ))}
        {cells > SEQ_SOFT_CAP && boxes[`s${SEQ_SOFT_CAP}`] && (
          <span className="rt-overclock" style={{ top: boxes[`s${SEQ_SOFT_CAP}`].y - 18 }}>
            {rt("seq.overclock", { pct: Math.round(SEQ_OVERFLOW_DELAY * 100) })}
          </span>
        )}
      </div>

      <div className="rt-filters">
        {(
          [
            ["all", rt("seq.f_all")],
            ["form", cn(formName).toUpperCase()],
            ["legacy", rt("tab.legacy")],
            ["items", rt("seq.f_items")],
            ["unlearned", rt("seq.f_unlearned")],
          ] as [Filter, string][]
        )
          .filter(([f]) => f === "all" || f === filter || groups[f].length > 0)
          .map(([f, label]) => (
          <button key={f} type="button" className={`rt-filter${filter === f ? " on" : ""}`} onClick={() => setFilter(f)}>
            {label} <small>({groups[f].length})</small>
          </button>
        ))}
      </div>

      <div className={`rt-pool${drag?.p.from === "slot" ? " rt-pool--trash" : ""}${drag?.over === "pool" ? " rt-pool--over" : ""}`} data-drop="pool">
        {drag?.p.from === "slot" && <div className="rt-pool__trash">{rt("seq.trash")}</div>}
        {shown.map((p, i) => {
          const sk = SKILLS[p.id];
          if (!sk) return null;
          const at = inSeq(p.id);
          const locked = !p.available;
          return (
            <div
              key={`${p.id}${p.source}`}
              className={`rt-card${locked ? " rt-card--locked" : ""}${at.length ? " rt-card--in" : ""}${p.source === "legacy" ? " rt-card--legacy" : ""}${sk.combo ? " rt-card--combo" : ""}`}
              style={{ animationDelay: `${i * 30}ms` }}
              onPointerDown={(e) => onPress(e, { from: "pool", id: p.id }, true)}
            >
              <span className="rt-card__icon">
                <NodeGlyph kind={skillGlyphKind(sk)} state={locked ? "lockedPath" : "learned"} iconId={p.id} tint={elementTint(sk)} size={46} />
              </span>
              <span className="rt-card__body">
                <b>
                  {cn(sk.name)}
                  {p.source === "legacy" && <em className="rt-card__src">{rt("tab.legacy")}</em>}
                  {p.source === "item" && <em className="rt-card__src rt-card__src--item">{rt("seq.item")}</em>}
                </b>
                <span className="rt-card__tags">
                  <span className={`rt-card__kind rt-card__kind--${skillGlyphKind(sk)}`}>{kindLabel(skillGlyphKind(sk))}</span>
                  {appliesText(sk) ? <span className="rg-tag rg-tag--to">{appliesText(sk)}</span> : sk.tags?.map((t) => <TagChip key={t} tag={t} />)}
                </span>
                <SkillStats id={p.id} />
                <small className="rt-card__desc">{cdesc(`skill.${sk.id}`, sk.description)}</small>
                {locked ? (
                  <button
                    type="button"
                    className="rt-card__foot rt-card__foot--locked"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onLearn(p.id)}
                  >
                    {p.source === "item" ? rt("seq.synergy_broken") : rt("learn_in_talents")}
                  </button>
                ) : (
                  <span className="rt-card__foot">{at.length ? rt("seq.in_slot", { slots: at.join(", ") }) : rt("seq.tap_or_drag")}</span>
                )}
              </span>
            </div>
          );
        })}
        {!shown.length && <p className="rt-empty">{rt("seq.nothing")}</p>}
      </div>
      </div>

      <div className="rt-foot">
        {selSk && sel != null && !drag && (
          <div className="rt-sheet rt-sheet--slot" key={`slot${sel}`}>
            <div className="rt-sheet__head">
              <NodeGlyph kind={skillGlyphKind(selSk)} state="learned" iconId={selSk.id} tint={elementTint(selSk)} size={52} />
              <div className="rt-sheet__title">
                <b>
                  {rt("seq.slot_n", { n: sel + 1 })}: {cn(selSk.name)} <span>· {kindLabel(skillGlyphKind(selSk)).toUpperCase()}</span>
                </b>
                <SkillStats id={selSk.id} />
              </div>
              <button type="button" className="rt-sheet__x" onClick={() => setSel(null)} aria-label={rt("close")}>
                ✕
              </button>
            </div>
            <SlotStatus index={sel} slots={slots} analysis={analysis} />
            <div className="rt-sheet__btns">
              <button type="button" className="rt-btn rt-btn--stone rt-btn--sq" disabled={sel === 0} onClick={() => move(sel, -1)} aria-label={rt("seq.earlier")}>
                ◀
              </button>
              <button
                type="button"
                className="rt-btn rt-btn--red"
                onClick={() => {
                  setSlots((s) => s.filter((_, i) => i !== sel));
                  setSel(null);
                }}
              >
                {rt("seq.remove")}
              </button>
              <button type="button" className="rt-btn rt-btn--stone rt-btn--sq" disabled={sel >= slots.length - 1} onClick={() => move(sel, 1)} aria-label={rt("seq.later")}>
                ▶
              </button>
            </div>
          </div>
        )}

        {dirty && !drag && (
          <div className="rt-applybar">
            <span>{rt("seq.changed")}</span>
            <button type="button" className="rt-btn rt-btn--stone" onClick={() => setSlots(saved)}>
              {rt("cancel")}
            </button>
            <button type="button" className="rt-btn rt-btn--gold" disabled={!slots.length} onClick={() => onSave(slots)}>
              {rt("seq.save")}
            </button>
          </div>
        )}
      </div>

      {drag && (
        <div className={`rt-ghost${drag.over ? " rt-ghost--over" : ""}`} style={{ left: drag.x, top: drag.y }}>
          <NodeGlyph kind={skillGlyphKind(SKILLS[drag.p.id])} state="learned" iconId={drag.p.id} tint={elementTint(SKILLS[drag.p.id])} size={58} />
        </div>
      )}
    </div>
  );
}

function slotMeta(id: string): string {
  const sk = SKILLS[id];
  if (!sk) return "";
  const kind = kindLabel(skillGlyphKind(sk));
  if (skillKind(sk) === "modifier") return appliesText(sk) ?? kind;
  // вид уже виден по форме глифа — под слотом только теги
  return (sk.tags ?? []).map(cn).join(" · ") || kind;
}

function SlotStatus({ index, slots, analysis }: { index: number; slots: string[]; analysis: ReturnType<typeof analyzeSequence> }) {
  const sk = SKILLS[slots[index]];
  const lines: ReactNode[] = [];
  const name = (i: number) => cn(SKILLS[slots[i]]?.name ?? slots[i]);
  for (const l of analysis.links) {
    if (l.kind === "combo" && l.to === index) lines.push(<p key={`c${l.from}`} className="rt-status rt-status--combo">⛓ {rt("st.combo_on", { name: name(l.from), n: l.from + 1 })}</p>);
    if (l.kind === "combo" && l.from === index) lines.push(<p key={`cf${l.to}`} className="rt-status rt-status--combo">⛓ {rt("st.combo_sets", { name: name(l.to), n: l.to + 1 })}</p>);
    if ((l.kind === "mod" || l.kind === "prime") && l.from === index) lines.push(<p key={`m${l.to}`} className="rt-status rt-status--mod">⚙ {rt("st.empowers", { name: name(l.to), n: l.to + 1 })}</p>);
    if ((l.kind === "mod" || l.kind === "prime") && l.to === index) lines.push(<p key={`mt${l.from}`} className="rt-status rt-status--mod">⚙ {rt("st.empowered", { name: name(l.from), n: l.from + 1 })}</p>);
    if (l.kind === "fizzle" && l.from === index) lines.push(<p key={`f${l.to}`} className="rt-status rt-status--fizzle">♨ {rt("st.fizzles", { name: name(l.to), n: l.to + 1 })}</p>);
  }
  if (analysis.comboMisses.includes(index)) lines.push(<p key="miss" className="rt-status rt-status--miss">⛓ {rt("st.combo_miss", { text: comboText(sk) })}</p>);
  if (!lines.length) lines.push(<p key="d" className="rt-status">{sk ? cdesc(`skill.${sk.id}`, sk.description) : null}</p>);
  return <div className="rt-statuses">{lines}</div>;
}

function ValveGlyph() {
  return (
    <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden>
      <circle cx="20" cy="20" r="15" fill="none" stroke="#8a5a2a" strokeWidth="3" />
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <path key={a} d="M20 5 V13" transform={`rotate(${a} 20 20)`} stroke="#c8902c" strokeWidth="3" strokeLinecap="round" />
      ))}
      <circle cx="20" cy="20" r="5" fill="#c8902c" stroke="#3a2608" strokeWidth="1.5" />
    </svg>
  );
}

/** трубы доски: между соседними слотами, развороты рядов и возврат к слоту 1 */
function buildBoardPipes(n: number, cells: number, boxes: Record<string, Box>, cellOf: (k: number) => { r: number; c: number }) {
  const out: { key: string; d: string; kind: "seg" | "loop"; hot?: boolean; arrow?: string }[] = [];
  const count = Math.max(n, 0);
  for (let k = 0; k < cells - 1; k++) {
    const a = boxes[`s${k}`];
    const b = boxes[`s${k + 1}`];
    if (!a || !b) continue;
    const ca = cellOf(k);
    const cb = cellOf(k + 1);
    const hot = k + 1 >= SEQ_SOFT_CAP;
    const ra = a.w / 2;
    if (ca.r === cb.r) {
      const dir = Math.sign(b.cx - a.cx);
      const x1 = a.cx + dir * ra;
      const x2 = b.cx - dir * ra;
      const mx = (x1 + x2) / 2;
      out.push({ key: `p${k}`, d: `M${x1} ${a.cy} H${x2}`, kind: "seg", hot, arrow: k < count - 1 ? `M${mx - dir * 5} ${a.cy - 5} L${mx + dir * 4} ${a.cy} L${mx - dir * 5} ${a.cy + 5}` : undefined });
    } else {
      // разворот ряда: труба огибает край доски
      const dir = ca.c === 0 ? -1 : 1;
      const x = a.cx + dir * (ra + 14);
      out.push({ key: `p${k}`, d: `M${a.cx + dir * ra} ${a.cy} H${x - dir * 10} Q${x} ${a.cy} ${x} ${a.cy + 10} V${b.cy - 10} Q${x} ${b.cy} ${x - dir * 10} ${b.cy} H${b.cx + dir * ra}`, kind: "seg", hot });
    }
  }
  // возврат от последнего скилла к первому (Ритуал крутится по кругу)
  if (count > 1) {
    const a = boxes[`s${count - 1}`];
    const b = boxes[`s0`];
    if (a && b) {
      // вниз из последнего слота, под доской влево, вверх по левому краю и в слот 1
      const x = b.cx - b.w / 2 - 16;
      const y = a.cy + a.h / 2 + 22;
      const r = 10;
      out.push({ key: "loop", d: `M${a.cx} ${a.cy + a.w / 2} V${y - r} Q${a.cx} ${y} ${a.cx - r} ${y} H${x + r} Q${x} ${y} ${x} ${y - r} V${b.cy + r} Q${x} ${b.cy} ${x + r} ${b.cy} H${b.cx - b.w / 2}`, kind: "loop" });
    }
  }
  return out;
}
