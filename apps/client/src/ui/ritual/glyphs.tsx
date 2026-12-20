import { useId, type CSSProperties, type ReactNode } from "react";
import { ELEMENT_COLOR, isElement, skillKind, type SkillDef, type SkillTag, type TalentNode } from "@twilka/shared";
import { SkillIcon } from "./icons";
import { cn, rt } from "../../i18n";

/**
 * Библиотека условных обозначений Ритуала (docs/RITUAL_UI.md).
 * Всё, что игрок «читает» в окне талантов и Сиквенса, собрано здесь: формы узлов, состояния,
 * трубы-связи, связи Сиквенса, теги и стихии. Окна только раскладывают эти глифы.
 */

// ---------------------------------------------------------------- виды и состояния

/** вид узла: форма и размер глифа */
export type GlyphKind = "passive" | "skill" | "combo" | "primer" | "mod" | "capstone";

/** состояние узла дерева: кодируется материалом, цветом трубы и плашкой под узлом */
export type GlyphState = "granted" | "learned" | "draft" | "available" | "nopoints" | "lockedPath" | "lockedLevel" | "excluded";

export const KIND_INFO: Record<GlyphKind, { label: string; size: number; hint: string }> = {
  passive: { label: "Passive", size: 40, hint: "Small brass rivet. A permanent upgrade, no slot in the Sequence." },
  skill: { label: "Skill", size: 54, hint: "Forged round shield. Gives a skill for the Sequence or Deck." },
  combo: { label: "Combo", size: 54, hint: "Shield with a chain rim. Stronger right after a skill with the right tag." },
  primer: { label: "Primer", size: 54, hint: "Shield with a notch. Hits and charges the next skill." },
  mod: { label: "Modifier", size: 52, hint: "Diamond valve. Does nothing alone, empowers the next matching skill." },
  capstone: { label: "Capstone", size: 58, hint: "Crowned seal at the end of a branch. Only one per tree." },
};

export const STATE_INFO: Record<GlyphState, { label: string; hint: string }> = {
  granted: { label: "Granted", hint: "Known from the start. Can't be reset." },
  learned: { label: "Learned", hint: "Taken. Its pipe runs with molten gold." },
  draft: { label: "Draft", hint: "Picked but not applied yet. Amber steam until you press Apply." },
  available: { label: "Available", hint: "Can be taken now." },
  nopoints: { label: "No points", hint: "Requirements met, but no free points." },
  lockedPath: { label: "Locked by path", hint: "Learn the node its pipe comes from first." },
  lockedLevel: { label: "Lv.", hint: "Opens at this level." },
  excluded: { label: "Excluded", hint: "Another capstone was taken. Chained shut." },
};

/** localized labels and hints (ritual.kind.* / ritual.state.* / ritual.link.*), English tables above as fallback */
export const kindLabel = (k: GlyphKind) => rt(`kind.${k}.label`, { defaultValue: KIND_INFO[k].label });
export const kindHint = (k: GlyphKind) => rt(`kind.${k}.hint`, { defaultValue: KIND_INFO[k].hint });
export const stateLabel = (s: GlyphState) => rt(`state.${s}.label`, { defaultValue: STATE_INFO[s].label });
export const stateHint = (s: GlyphState) => rt(`state.${s}.hint`, { defaultValue: STATE_INFO[s].hint });
export const linkLabel = (k: keyof typeof LINK_INFO) => rt(`link.${k}.label`, { defaultValue: LINK_INFO[k].label });
export const linkHint = (k: keyof typeof LINK_INFO) => rt(`link.${k}.hint`, { defaultValue: LINK_INFO[k].hint });

export function glyphKindOf(node: TalentNode, sk?: SkillDef): GlyphKind {
  if (node.group) return "capstone";
  if (node.type !== "active" || !sk) return "passive";
  if (sk.combo) return "combo";
  const k = skillKind(sk);
  if (k === "modifier") return "mod";
  if (k === "primer") return "primer";
  return "skill";
}

export function skillGlyphKind(sk?: SkillDef): GlyphKind {
  if (!sk) return "skill";
  if (sk.combo) return "combo";
  const k = skillKind(sk);
  return k === "modifier" ? "mod" : k === "primer" ? "primer" : "skill";
}

/** цвет стихии скилла (первая стихия среди тегов), для линзы и подсветки */
export function elementTint(sk?: SkillDef): string | undefined {
  const el = sk?.tags?.find(isElement);
  if (!el) return undefined;
  return el === "Seep" ? "#6a5cff" : ELEMENT_COLOR[el];
}

// ---------------------------------------------------------------- узел

export interface NodeGlyphProps {
  kind: GlyphKind;
  state?: GlyphState;
  /** id скилла или таланта — для иконки */
  iconId: string;
  fallback?: string;
  tint?: string;
  size?: number;
  selected?: boolean;
  /** короткая подпись в бейдже (например, номер уровня у закрытого узла) */
  level?: number;
  className?: string;
}

/** Глиф узла: рамка по виду + иконка внутри + оверлей состояния */
export function NodeGlyph({ kind, state = "learned", iconId, fallback, tint, size, selected, level, className }: NodeGlyphProps) {
  const uid = useId().replace(/:/g, "");
  const px = size ?? KIND_INFO[kind].size;
  const lit = state === "learned" || state === "granted" || state === "draft";
  const lens = tint ?? (kind === "passive" ? "#c89b3c" : "#d06a2a");
  return (
    <span className={`rg-node rg-node--${kind} rg-st--${state}${selected ? " rg-node--sel" : ""}${className ? ` ${className}` : ""}`} style={{ width: px, height: px, ["--tint" as string]: lens } as CSSProperties}>
      <svg viewBox="0 0 64 64" width={px} height={px} aria-hidden>
        <defs>
          <radialGradient id={`lens${uid}`} cx="50%" cy="38%" r="62%">
            <stop offset="0" stopColor={lit ? lens : "#3a3530"} stopOpacity={lit ? 0.85 : 1} />
            <stop offset="0.55" stopColor={lit ? "#4a1d0e" : "#201c19"} />
            <stop offset="1" stopColor="#120b08" />
          </radialGradient>
          <linearGradient id={`rim${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={lit ? "#ffe39a" : "#8a8273"} />
            <stop offset="0.45" stopColor={lit ? "#c89b3c" : "#5a544a"} />
            <stop offset="1" stopColor={lit ? "#6b4512" : "#2a2622"} />
          </linearGradient>
          <linearGradient id={`iron${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#6d6a66" />
            <stop offset="0.5" stopColor="#35332f" />
            <stop offset="1" stopColor="#1b1a18" />
          </linearGradient>
          <linearGradient id={`brass${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={lit ? "#f3d28a" : "#9a917f"} />
            <stop offset="0.5" stopColor={lit ? "#a8782c" : "#5f574b"} />
            <stop offset="1" stopColor={lit ? "#5a3a10" : "#2c2824"} />
          </linearGradient>
        </defs>
        <Frame kind={kind} uid={uid} />
      </svg>
      <span className="rg-node__icon" style={{ inset: ICON_INSET[kind] }}>
        <SkillIcon id={iconId} fallback={fallback} />
      </span>
      {state === "lockedPath" || state === "lockedLevel" ? (
        <span className="rg-node__lock">{state === "lockedLevel" && level ? level : <LockGlyph />}</span>
      ) : null}
      {state === "excluded" && <ChainsGlyph />}
      {state === "granted" && <span className="rg-node__seal" />}
      {kind === "combo" && <span className="rg-node__combo">C</span>}
    </span>
  );
}

const ICON_INSET: Record<GlyphKind, string> = {
  passive: "24%",
  skill: "19%",
  combo: "19%",
  primer: "19%",
  mod: "24%",
  capstone: "24% 22% 16% 22%",
};

function Frame({ kind, uid }: { kind: GlyphKind; uid: string }) {
  const lens = `url(#lens${uid})`;
  const rim = `url(#rim${uid})`;
  const iron = `url(#iron${uid})`;
  const brass = `url(#brass${uid})`;
  if (kind === "passive")
    return (
      <g>
        <circle cx="32" cy="32" r="29" fill="#0d0a08" />
        <circle cx="32" cy="32" r="27" fill={brass} stroke="#1a120a" strokeWidth="1.5" />
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <circle key={a} cx={32 + 22.5 * Math.sin((a * Math.PI) / 180)} cy={32 - 22.5 * Math.cos((a * Math.PI) / 180)} r="1.9" fill="#2a1d0e" stroke="#e9c98a" strokeOpacity="0.5" strokeWidth="0.6" />
        ))}
        <circle cx="32" cy="32" r="18" fill={lens} stroke="#1a120a" strokeWidth="1.5" />
        <path d="M19 26a14 14 0 0 1 26 0" fill="none" stroke="#fff" strokeOpacity="0.18" strokeWidth="2" />
      </g>
    );
  if (kind === "mod")
    return (
      <g>
        <rect x="11" y="11" width="42" height="42" rx="4" transform="rotate(45 32 32)" fill="#0d0a08" />
        <rect x="13" y="13" width="38" height="38" rx="3" transform="rotate(45 32 32)" fill={iron} stroke={rim} strokeWidth="3" />
        <rect x="20" y="20" width="24" height="24" rx="2" transform="rotate(45 32 32)" fill={lens} stroke="#1a120a" strokeWidth="1.2" />
        {[
          [32, 5],
          [59, 32],
          [32, 59],
          [5, 32],
        ].map(([x, y]) => (
          <circle key={`${x}${y}`} cx={x} cy={y} r="3" fill={rim} stroke="#1a120a" strokeWidth="1" />
        ))}
      </g>
    );
  if (kind === "capstone")
    return (
      <g>
        <path d="M18 16 L23 4 L28 12 L32 2 L36 12 L41 4 L46 16 Z" fill={rim} stroke="#1a120a" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="32" cy="36" r="26" fill="#0d0a08" />
        <circle cx="32" cy="36" r="24" fill={iron} stroke={rim} strokeWidth="3" />
        {[45, 135, 225, 315].map((a) => (
          <path key={a} d="M32 9 l3 5 h-6z" transform={`rotate(${a} 32 36)`} fill={rim} />
        ))}
        <circle cx="32" cy="36" r="16.5" fill={lens} stroke="#1a120a" strokeWidth="1.5" />
      </g>
    );
  // skill / combo / primer — кованый щит с линзой
  return (
    <g>
      {[0, 90, 180, 270].map((a) => (
        <path key={a} d="M32 1 l4.5 7 h-9z" transform={`rotate(${a} 32 32)`} fill={rim} stroke="#1a120a" strokeWidth="0.8" />
      ))}
      <circle cx="32" cy="32" r="27" fill="#0d0a08" />
      <circle cx="32" cy="32" r="25.5" fill={iron} stroke={rim} strokeWidth="3.2" strokeDasharray={kind === "combo" ? "5 2.2" : undefined} />
      {kind === "primer" && <path d="M32 6.5 l4 6 h-8z" fill="#f7e4b0" stroke="#1a120a" strokeWidth="0.8" />}
      <circle cx="32" cy="32" r="19.5" fill={lens} stroke="#1a120a" strokeWidth="1.6" />
      <path d="M17 25a16 16 0 0 1 30 0" fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="2.4" />
    </g>
  );
}

export function LockGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden>
      <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="#c9c2b2" strokeWidth="1.8" />
      <rect x="3" y="7" width="10" height="7.5" rx="1.3" fill="#7d776c" stroke="#1a1510" strokeWidth="1" />
      <circle cx="8" cy="10.5" r="1.2" fill="#1a1510" />
    </svg>
  );
}

function ChainsGlyph() {
  return (
    <svg className="rg-node__chains" viewBox="0 0 64 64" aria-hidden>
      {[
        [8, 8, 56, 56],
        [56, 8, 8, 56],
      ].map(([x1, y1, x2, y2], i) => (
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#8a4a24" strokeWidth="5" strokeDasharray="6 3" strokeLinecap="round" />
      ))}
    </svg>
  );
}

// ---------------------------------------------------------------- плашки и бейджи

export function StateBadge({ state, level, cost }: { state: GlyphState; level?: number; cost?: number }) {
  const text =
    state === "lockedLevel" ? rt("lv", { n: level ?? "?" }) : state === "draft" ? rt("badge_draft", { count: cost ?? 1 }) : stateLabel(state);
  return <span className={`rg-badge rg-badge--${state}`}>{text}</span>;
}

export function KindBadge({ kind }: { kind: GlyphKind }) {
  return <span className={`rg-kind rg-kind--${kind}`}>{kindLabel(kind)}</span>;
}

/** тег формы или стихии — эмалевая плашка в цвете стихии */
export function TagChip({ tag }: { tag: SkillTag | "Bleed" }) {
  const color = tag === "Bleed" ? "#ff4a3a" : isElement(tag as SkillTag) ? (tag === "Seep" ? "#8a7cff" : ELEMENT_COLOR[tag as keyof typeof ELEMENT_COLOR]) : undefined;
  return (
    <span className={`rg-tag${color ? " rg-tag--el" : ""}`} style={color ? ({ ["--el" as string]: color } as CSSProperties) : undefined}>
      {cn(tag)}
    </span>
  );
}

export function PointsPill({ points, pulse }: { points: number; pulse?: boolean }) {
  return (
    <span className={`rg-pts${pulse ? " rg-pts--pulse" : ""}${points > 0 ? " rg-pts--has" : ""}`}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
        <path d="M10 1 L19 10 L10 19 L1 10 Z" fill="#c89b3c" stroke="#3a2608" strokeWidth="1.4" />
        <path d="M10 4 L16 10 L10 16 L4 10 Z" fill="#ffe39a" opacity="0.6" />
      </svg>
      <b>{points}</b> {rt("pts")}
    </span>
  );
}

/** клёпаная металлическая плашка: вкладки, заголовки веток, кнопки-тумблеры */
export function Plaque({
  tone = "iron",
  active,
  children,
  sub,
  onClick,
  className,
  badge,
}: {
  tone?: "gold" | "bronze" | "iron" | "obsidian" | "blood" | "copper";
  active?: boolean;
  children: ReactNode;
  sub?: ReactNode;
  onClick?: () => void;
  className?: string;
  badge?: ReactNode;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className={`rg-plaque rg-plaque--${tone}${active ? " rg-plaque--on" : ""}${className ? ` ${className}` : ""}`} onClick={onClick} type={onClick ? "button" : undefined}>
      <i className="rg-rivet rg-rivet--tl" />
      <i className="rg-rivet rg-rivet--tr" />
      <i className="rg-rivet rg-rivet--bl" />
      <i className="rg-rivet rg-rivet--br" />
      <span className="rg-plaque__main">{children}</span>
      {sub && <span className="rg-plaque__sub">{sub}</span>}
      {badge != null && <span className="rg-plaque__badge">{badge}</span>}
    </Tag>
  );
}

// ---------------------------------------------------------------- трубы

/** Ортогональная труба между двумя точками: вниз → вбок → вниз, со скруглением; side — обход колонки сбоку */
export function pipePath(x1: number, y1: number, x2: number, y2: number, side = 0): string {
  const r = 8;
  if (side) {
    // обходная труба вдоль колонки: выйти вбок, спуститься, вернуться
    const sx = x1 + side;
    const dir = Math.sign(side);
    return `M${x1} ${y1} H${sx - dir * r} Q${sx} ${y1} ${sx} ${y1 + r} V${y2 - r} Q${sx} ${y2} ${sx - dir * r} ${y2} H${x2}`;
  }
  if (Math.abs(x1 - x2) < 1) return `M${x1} ${y1} V${y2}`;
  const my = y1 + Math.max(10, (y2 - y1) / 2);
  const dir = Math.sign(x2 - x1);
  return `M${x1} ${y1} V${my - r} Q${x1} ${my} ${x1 + dir * r} ${my} H${x2 - dir * r} Q${x2} ${my} ${x2} ${my + r} V${y2}`;
}

export type PipeState = "learned" | "draft" | "open" | "dry";

/** Медная труба в каменном жёлобе: жёлоб, труба, жидкость (золото — изучено, янтарный пар — черновик) */
export function Pipe({ d, state, delay = 0 }: { d: string; state: PipeState; delay?: number }) {
  return (
    <g className={`rg-pipe rg-pipe--${state}`}>
      <path d={d} className="rg-pipe__groove" />
      <path d={d} className="rg-pipe__tube" />
      {state !== "dry" && <path d={d} className="rg-pipe__fluid" pathLength={100} style={{ animationDelay: `${delay}ms` }} />}
    </g>
  );
}

// ---------------------------------------------------------------- связи Сиквенса

export type LinkKind = "combo" | "mod" | "prime" | "fizzle" | "loop";

export const LINK_INFO: Record<LinkKind | "comboMiss" | "overclock", { label: string; hint: string }> = {
  combo: { label: "Combo", hint: "Gold arc with a spark: this skill follows the right tag and gets its combo bonus." },
  mod: { label: "Modifier applied", hint: "Glowing hose from a valve to the skill it empowers." },
  prime: { label: "Primer charge", hint: "Blue-white hose: a Primer charges the next matching skill." },
  fizzle: { label: "Modifier fizzles", hint: "Grey hose and steam: the next skill doesn't match the valve's tags." },
  loop: { label: "Loop", hint: "Dashed return pipe: after the last slot the Ritual starts again from slot 1." },
  comboMiss: { label: "Combo off", hint: "Dim chain: in this order the combo condition isn't met." },
  overclock: { label: "Overclock", hint: `Red pressure line after slot 8: each extra slot slows the whole Ritual.` },
};

export function LinkSwatch({ kind }: { kind: LinkKind }) {
  const d = kind === "combo" ? "M4 22 Q30 -4 56 22" : "M4 14 H56";
  return (
    <svg viewBox="0 0 60 28" width="60" height="28" aria-hidden>
      <path d={d} className={`rs-link rs-link--${kind}`} pathLength={100} fill="none" />
    </svg>
  );
}

/** Подпись тегов, к которым цепляется модификатор: «→ Strike, Throw» */
export function appliesText(sk?: SkillDef): string | null {
  const to = sk?.modifier?.appliesTo ?? sk?.primes?.appliesTo;
  if (sk?.modifier) return `→ ${to?.length ? to.map(cn).join(", ") : rt("any_action")}`;
  return null;
}

/** «Combo after a Strike» из данных скилла */
export function comboText(sk?: SkillDef): string | null {
  if (!sk?.combo) return null;
  return rt("combo_after", { tags: sk.combo.after.map(cn).join(rt("or")) });
}
