import { ELEMENT_COLOR, SEQ_OVERFLOW_DELAY, SEQ_SOFT_CAP, type Element } from "@twilka/shared";
import { KIND_INFO, kindHint, kindLabel, linkHint, linkLabel, LinkSwatch, NodeGlyph, Pipe, PointsPill, StateBadge, stateHint, TagChip, type GlyphKind, type GlyphState, type LinkKind, type PipeState } from "./glyphs";
import { rt } from "../../i18n";
import { DRAWN_ICONS, SkillIcon } from "./icons";

const KIND_SAMPLE: Record<GlyphKind, string> = {
  passive: "rn_thick_skin",
  skill: "rough_lantern_toss",
  combo: "rough_backswing",
  primer: "war_shield_bash",
  mod: "war_cleave",
  capstone: "rn_last_breath",
};

const STATES: GlyphState[] = ["granted", "learned", "draft", "available", "nopoints", "lockedPath", "lockedLevel", "excluded"];
const PIPES: PipeState[] = ["learned", "draft", "open", "dry"];
const LINKS: LinkKind[] = ["combo", "mod", "prime", "fizzle", "loop"];

/**
 * Библиотека условных обозначений Ритуала — живая: те же компоненты, что в окне.
 * Открывается кнопкой «?» в шапке; её же описывает docs/RITUAL_UI.md.
 */
export function Legend({ onClose }: { onClose: () => void }) {
  return (
    <div className="rt-legend" role="dialog" aria-label={rt("legend")}>
      <header className="rt-head">
        <button type="button" className="rt-iconbtn" onClick={onClose} aria-label={rt("back")}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
            <path d="M15 5 L8 12 L15 19" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <h2 className="rt-title">{rt("legend").toUpperCase()}</h2>
      </header>
      <div className="rt-legend__body">
        <section>
          <h3>{rt("lg.kinds")}</h3>
          <p>{rt("lg.kinds_p")}</p>
          <div className="rt-legend__grid">
            {(Object.keys(KIND_INFO) as GlyphKind[]).map((k) => (
              <div key={k} className="rt-legend__item">
                <NodeGlyph kind={k} state="learned" iconId={KIND_SAMPLE[k]} />
                <b>{kindLabel(k)}</b>
                <small>{kindHint(k)}</small>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3>{rt("lg.states")}</h3>
          <div className="rt-legend__grid">
            {STATES.map((s) => (
              <div key={s} className="rt-legend__item">
                <NodeGlyph kind="skill" state={s} iconId="human_strike" level={12} />
                <StateBadge state={s} level={12} />
                <small>{stateHint(s)}</small>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3>{rt("lg.pipes")}</h3>
          {PIPES.map((p) => (
            <div key={p} className="rt-legend__row">
              <svg width="96" height="28" aria-hidden>
                <Pipe d="M6 14 H90" state={p} />
              </svg>
              <span>{rt(`pipe.${p}`)}</span>
            </div>
          ))}
        </section>

        <section>
          <h3>{rt("lg.links")}</h3>
          {LINKS.map((k) => (
            <div key={k} className="rt-legend__row">
              <LinkSwatch kind={k} />
              <span>
                <b>{linkLabel(k)}.</b> {linkHint(k)}
              </span>
            </div>
          ))}
          <div className="rt-legend__row">
            <span className="rt-legend__chain">⛓</span>
            <span>
              <b>{linkLabel("comboMiss")}.</b> {linkHint("comboMiss")}
            </span>
          </div>
          <div className="rt-legend__row">
            <span className="rt-legend__over" />
            <span>
              <b>{linkLabel("overclock")}.</b> {rt("lg.overclock", { n: SEQ_SOFT_CAP, pct: Math.round(SEQ_OVERFLOW_DELAY * 100) })}
            </span>
          </div>
        </section>

        <section>
          <h3>{rt("lg.tags")}</h3>
          <div className="rt-legend__tags">
            {(["Strike", "Throw", "Spell", "Self"] as const).map((t) => (
              <TagChip key={t} tag={t} />
            ))}
            {(Object.keys(ELEMENT_COLOR) as Element[]).map((t) => (
              <TagChip key={t} tag={t} />
            ))}
            <TagChip tag="Bleed" />
          </div>
        </section>

        <section>
          <h3>{rt("lg.badges")}</h3>
          <div className="rt-legend__row">
            <PointsPill points={3} />
            <span>{rt("lg.pts")}</span>
          </div>
        </section>

        <section>
          <h3>{rt("lg.icons")}</h3>
          <p>{rt("lg.icons_p")}</p>
          <div className="rt-legend__icons">
            {DRAWN_ICONS.map((id) => (
              <span key={id} title={id}>
                <SkillIcon id={id} />
              </span>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
