import { useEffect, useMemo, useState } from "react";
import {
  dependentsOf,
  freePoints,
  isLearned,
  SKILLS,
  spentPoints,
  talentState,
  totalPoints,
  type FormDef,
  type TalentNode,
} from "@twilka/shared";
import { glyphKindOf, KindBadge, NodeGlyph, Pipe, pipePath, Plaque, StateBadge, TagChip, elementTint, comboText, appliesText, kindLabel, type GlyphState, type PipeState } from "./glyphs";
import { useBoxes } from "./measure";
import { SkillIcon } from "./icons";
import { cdesc, cn, reasonText, rt } from "../../i18n";

type Learned = Record<string, number>;

/** состояние узла для отрисовки: учитывает черновик и сохранённый набор */
export function nodeState(node: TalentNode, def: FormDef, draft: Learned, saved: Learned, level: number): GlyphState {
  if (node.granted) return "granted";
  if (draft[node.id]) return saved[node.id] ? "learned" : "draft";
  const st = talentState(node, def, draft, level);
  if (st.state === "available") return "available";
  if (st.state === "excluded") return "excluded";
  if (st.reason?.startsWith("Requires")) return "lockedPath";
  if (st.reason?.startsWith("Opens")) return "lockedLevel";
  return "nopoints";
}

const BRANCH_TONES = ["blood", "iron", "copper", "bronze"] as const;

export interface TalentTreeProps {
  def: FormDef;
  saved: Learned;
  level: number;
  /** форма — прошлая профессия (плашка Legacy в заголовке) */
  legacy?: boolean;
  focus?: string | null;
  onApply: (learned: Learned) => void;
  onDirtyChange?: (dirty: boolean, free: number) => void;
}

export function TalentTree({ def, saved, level, legacy, focus, onApply, onDirtyChange }: TalentTreeProps) {
  const [draft, setDraft] = useState<Learned>(saved);
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const [flash, setFlash] = useState<string | null>(null);
  const savedKey = JSON.stringify(saved);
  useEffect(() => setDraft(saved), [savedKey, def.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (focus) setSel(focus);
  }, [focus]);

  const dirty = JSON.stringify(sortObj(draft)) !== JSON.stringify(sortObj(saved));
  const free = freePoints(def, level, draft);
  const total = totalPoints(def, def.maxLevel);
  useEffect(() => onDirtyChange?.(dirty, free), [dirty, free]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = Math.max(...def.talents.map((t) => t.row)) + 1;
  const cols = def.branches.length;
  const [gridRef, boxes, size] = useBoxes([def.id, cols, rows]);

  const learn = (id: string) => {
    setDraft((d) => ({ ...d, [id]: 1 }));
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 700);
  };
  const unlearn = (id: string) =>
    setDraft((d) => {
      const out = { ...d };
      for (const x of [id, ...dependentsOf(def, id)]) delete out[x];
      return out;
    });

  // трубы: от каждого требования к узлу
  const pipes = useMemo(() => {
    const out: { key: string; d: string; state: PipeState; delay: number }[] = [];
    for (const t of def.talents) {
      for (const r of t.requires ?? []) {
        const p = def.talents.find((x) => x.id === r);
        const a = boxes[r];
        const b = boxes[t.id];
        if (!p || !a || !b) continue;
        const pl = isLearned(p, draft);
        const cl = isLearned(t, draft);
        const state: PipeState = pl && cl ? (draft[t.id] && !saved[t.id] ? "draft" : "learned") : pl ? "open" : "dry";
        const ay = a.y + a.h; // низ глифа
        const by = b.y;
        let d: string;
        if (p.col === t.col && t.row - p.row > 1) {
          const colW = size.w / cols;
          const side = t.col === cols - 1 ? -colW * 0.42 : colW * 0.42;
          d = pipePath(a.cx, a.cy, b.cx, b.cy, side);
        } else d = pipePath(a.cx, ay, b.cx, by);
        out.push({ key: `${r}>${t.id}`, d, state, delay: t.row * 60 });
      }
    }
    return out;
  }, [boxes, draft, saved, def, size.w, cols]);

  const node = def.talents.find((t) => t.id === sel) ?? null;
  const nodeSk = node?.skillId ? SKILLS[node.skillId] : undefined;
  const nodeSt = node ? nodeState(node, def, draft, saved, level) : null;
  const reason = node && !node.granted && !draft[node.id] ? talentState(node, def, draft, level).reason : undefined;

  return (
    <div className="rt-tree">
      <div className="rt-subhead">
        <span>
          {rt("tree.head", { form: cn(def.name).toUpperCase() })} · <b>{spentPoints(draft, def)}</b> / {total} {rt("tree.points")}
          {legacy && <em className="rt-subhead__legacy"> · {rt("tab.legacy")}</em>}
        </span>
        <button type="button" className="rt-mini" disabled={!spentPoints(draft, def)} onClick={() => setDraft({})}>
          {rt("reset")}
        </button>
      </div>

      <div className="rt-tree__scroll">
        <div className="rt-tree__grid" ref={gridRef} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          <svg className="rt-pipes" width={size.w} height={size.h} aria-hidden>
            {pipes.map((p) => (
              <Pipe key={p.key} d={p.d} state={p.state} delay={p.delay} />
            ))}
          </svg>
          {def.branches.map((b, c) => (
            <div key={`b${c}`} className="rt-branch" style={{ gridColumn: c + 1, gridRow: 1 }}>
              <Plaque tone={BRANCH_TONES[c % BRANCH_TONES.length]}>
                <span className="rt-branch__icon">
                  <SkillIcon id={branchIcon(def, c)} fallback={b.icon} />
                </span>
                {cn(b.name)}
              </Plaque>
            </div>
          ))}
          {def.talents.map((t) => {
            const sk = t.skillId ? SKILLS[t.skillId] : undefined;
            const kind = glyphKindOf(t, sk);
            const st = nodeState(t, def, draft, saved, level);
            return (
              <button
                key={t.id}
                type="button"
                className={`rt-node${sel === t.id ? " rt-node--sel" : ""}${flash === t.id ? " rt-node--flash" : ""}`}
                style={{ gridColumn: t.col + 1, gridRow: t.row + 2, animationDelay: `${t.row * 40 + t.col * 25}ms` }}
                onClick={() => setSel(t.id === sel ? null : t.id)}
              >
                <span data-key={t.id} className="rt-node__anchor">
                  <NodeGlyph kind={kind} state={st} iconId={t.skillId ?? t.id} fallback={t.icon} tint={elementTint(sk)} level={t.level} selected={sel === t.id} />
                </span>
                <span className="rt-node__name">{cn(t.name)}</span>
                <StateBadge state={st} level={t.level} />
              </button>
            );
          })}
          {def.talents.some((t) => t.group) && (
            <div className="rt-capline" style={{ gridColumn: `1 / ${cols + 1}`, gridRow: rows + 2 }}>
              <span>{rt("tree.capstones")}</span>
            </div>
          )}
        </div>
      </div>

      <div className="rt-foot">
        {node && nodeSt && (
          <div className="rt-sheet" key={node.id}>
            <div className="rt-sheet__head">
              <NodeGlyph kind={glyphKindOf(node, nodeSk)} state={nodeSt} iconId={node.skillId ?? node.id} fallback={node.icon} tint={elementTint(nodeSk)} size={58} />
              <div className="rt-sheet__title">
                <b>
                  {cn(node.name)} <span>· {kindLabel(glyphKindOf(node, nodeSk)).toUpperCase()}</span>
                </b>
                <div className="rt-sheet__tags">
                  <KindBadge kind={glyphKindOf(node, nodeSk)} />
                  {nodeSk?.tags?.map((tag) => <TagChip key={tag} tag={tag} />)}
                  {appliesText(nodeSk) && <span className="rg-tag rg-tag--to">{appliesText(nodeSk)}</span>}
                </div>
                {nodeSk && <SkillStats id={nodeSk.id} />}
              </div>
              <button type="button" className="rt-sheet__x" onClick={() => setSel(null)} aria-label={rt("close")}>
                ✕
              </button>
            </div>
            <p className="rt-sheet__desc">{cdesc(`talent.${node.id}`, nodeSk ? nodeSk.description : node.description)}</p>
            {comboText(nodeSk) && <p className="rt-sheet__combo">⛓ {comboText(nodeSk)}</p>}
            {(node.copies ?? 1) > 1 && <p className="rt-sheet__note">{rt("tree.copies", { count: node.copies })}</p>}
            {node.requires?.length ? <p className="rt-sheet__note">{rt("tree.needs", { names: node.requires.map((r) => cn(def.talents.find((t) => t.id === r)?.name ?? r)).join(", ") })}</p> : null}
            {node.group && <p className="rt-sheet__note">{rt("tree.capstone_note")}</p>}
            {reason && <p className="rt-sheet__reason">{reasonText(reason)}</p>}
            <div className="rt-sheet__btns">
              {node.granted ? (
                <span className="rt-sheet__granted">{rt("tree.granted")}</span>
              ) : draft[node.id] ? (
                <button type="button" className="rt-btn rt-btn--red" onClick={() => unlearn(node.id)}>
                  {saved[node.id] ? rt("tree.unlearn") : rt("tree.undo")}
                  {dependentsOf(def, node.id).some((x) => draft[x]) && <small>{rt("tree.drops_dependents")}</small>}
                </button>
              ) : (
                <button type="button" className="rt-btn rt-btn--gold" disabled={nodeSt !== "available"} onClick={() => learn(node.id)}>
                  {node.type === "active" ? (glyphKindOf(node, nodeSk) === "mod" ? rt("tree.learn_mod") : rt("tree.learn_skill")) : rt("tree.learn")} (−1)
                  <small>{rt("tree.remaining", { count: free })}</small>
                </button>
              )}
            </div>
          </div>
        )}

        {dirty && (
          <div className="rt-applybar">
            <span>{rt("tree.draft", { count: free })}</span>
            <button type="button" className="rt-btn rt-btn--stone" onClick={() => setDraft(saved)}>
              {rt("cancel")}
            </button>
            <button type="button" className="rt-btn rt-btn--gold" onClick={() => onApply(draft)}>
              {rt("apply")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function SkillStats({ id }: { id: string }) {
  const sk = SKILLS[id];
  if (!sk) return null;
  return (
    <div className="rt-stats">
      <span title={rt("stat.delay")}>⏱ {rt("stat.s", { n: (sk.delayMs / 1000).toFixed(1) })}</span>
      <span title={rt("stat.mana")}>💧 {sk.manaCost || 0}</span>
      {sk.range ? <span title={rt("stat.range")}>↔ {rt("stat.m", { n: sk.range })}</span> : sk.target === "self" ? <span>◎ {rt("stat.self")}</span> : null}
      {sk.cooldownMs ? <span title={rt("stat.cooldown")}>⟳ {rt("stat.s", { n: sk.cooldownMs / 1000 })}</span> : null}
    </div>
  );
}

function sortObj(o: Learned): Learned {
  const out: Learned = {};
  for (const k of Object.keys(o).sort()) if (o[k]) out[k] = o[k];
  return out;
}

/** иконка ветки — иконка её первого узла (корня ветки) */
function branchIcon(def: FormDef, col: number): string {
  const root = def.talents.filter((t) => t.col === col).sort((a, b) => a.row - b.row)[0];
  return root ? (root.skillId ?? root.id) : "";
}
