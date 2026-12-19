import { ELEMENT_COLOR, SEQ_OVERFLOW_DELAY, SEQ_SOFT_CAP, type Element } from "@twilka/shared";
import { KIND_INFO, LINK_INFO, LinkSwatch, NodeGlyph, Pipe, PointsPill, STATE_INFO, StateBadge, TagChip, type GlyphKind, type GlyphState, type LinkKind, type PipeState } from "./glyphs";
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
const PIPES: { state: PipeState; label: string }[] = [
  { state: "learned", label: "Learned path — molten gold" },
  { state: "draft", label: "Draft — amber steam" },
  { state: "open", label: "Open — the next node can be taken" },
  { state: "dry", label: "Dry — nothing flows yet" },
];
const LINKS: LinkKind[] = ["combo", "mod", "prime", "fizzle", "loop"];

/**
 * Библиотека условных обозначений Ритуала — живая: те же компоненты, что в окне.
 * Открывается кнопкой «?» в шапке; её же описывает docs/RITUAL_UI.md.
 */
export function Legend({ onClose }: { onClose: () => void }) {
  return (
    <div className="rt-legend" role="dialog" aria-label="Legend">
      <header className="rt-head">
        <button type="button" className="rt-iconbtn" onClick={onClose} aria-label="Back">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
            <path d="M15 5 L8 12 L15 19" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <h2 className="rt-title">LEGEND</h2>
      </header>
      <div className="rt-legend__body">
        <section>
          <h3>Nodes by kind</h3>
          <p>The shape tells what a node gives; size tells how much it matters in a fight.</p>
          <div className="rt-legend__grid">
            {(Object.keys(KIND_INFO) as GlyphKind[]).map((k) => (
              <div key={k} className="rt-legend__item">
                <NodeGlyph kind={k} state="learned" iconId={KIND_SAMPLE[k]} />
                <b>{KIND_INFO[k].label}</b>
                <small>{KIND_INFO[k].hint}</small>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3>Node states</h3>
          <div className="rt-legend__grid">
            {STATES.map((s) => (
              <div key={s} className="rt-legend__item">
                <NodeGlyph kind="skill" state={s} iconId="human_strike" level={12} />
                <StateBadge state={s} level={12} />
                <small>{STATE_INFO[s].hint}</small>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3>Talent pipes</h3>
          {PIPES.map((p) => (
            <div key={p.state} className="rt-legend__row">
              <svg width="96" height="28" aria-hidden>
                <Pipe d="M6 14 H90" state={p.state} />
              </svg>
              <span>{p.label}</span>
            </div>
          ))}
        </section>

        <section>
          <h3>Sequence links</h3>
          {LINKS.map((k) => (
            <div key={k} className="rt-legend__row">
              <LinkSwatch kind={k} />
              <span>
                <b>{LINK_INFO[k].label}.</b> {LINK_INFO[k].hint}
              </span>
            </div>
          ))}
          <div className="rt-legend__row">
            <span className="rt-legend__chain">⛓</span>
            <span>
              <b>{LINK_INFO.comboMiss.label}.</b> {LINK_INFO.comboMiss.hint}
            </span>
          </div>
          <div className="rt-legend__row">
            <span className="rt-legend__over" />
            <span>
              <b>{LINK_INFO.overclock.label}.</b> After slot {SEQ_SOFT_CAP} each extra slot adds {Math.round(SEQ_OVERFLOW_DELAY * 100)}% to every pause.
            </span>
          </div>
        </section>

        <section>
          <h3>Tags and elements</h3>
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
          <h3>Badges</h3>
          <div className="rt-legend__row">
            <PointsPill points={3} />
            <span>Free talent points of the open form.</span>
          </div>
        </section>

        <section>
          <h3>Icons</h3>
          <p>One style for every skill: dark outline, cold steel, warm fire, glossy black Seep. Drawn so far:</p>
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
