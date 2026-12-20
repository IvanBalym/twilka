import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FORMS, freePoints, type FormType } from "@twilka/shared";
import { net } from "../../net/connection";
import { useUi } from "../../state/ui";
import { cn, rt } from "../../i18n";
import { Plaque, PointsPill } from "./glyphs";
import { DeckEditor } from "./DeckEditor";
import { Legend } from "./Legend";
import { SequenceEditor } from "./SequenceEditor";
import { TalentTree } from "./TalentTree";
import "./ritual.css";

type Mode = "talents" | "ritual";

interface FormTab {
  type: FormType;
  name: string;
  level: number;
  talents: Record<string, number>;
  role: "active" | "legacy" | "other";
}

/**
 * Окно «Ритуал» (docs/RITUAL_UI.md): вкладки форм, дерево талантов, Сиквенс или Колода.
 * Вкладка прошлой профессии даёт докачать и перераспределить её дерево; другие формы — смотреть и
 * перераспределять, переключаются они у Алтаря.
 */
export function RitualWindow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ch = useUi((s) => s.character);
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
    } else if (mounted) {
      setClosing(true);
      const t = setTimeout(() => setMounted(false), 220);
      return () => clearTimeout(t);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!mounted || !ch) return null;
  return createPortal(<RitualBody closing={closing} onClose={onClose} />, document.body);
}

function RitualBody({ closing, onClose }: { closing: boolean; onClose: () => void }) {
  const ch = useUi((s) => s.character)!;
  const active = ch.form.type;
  const tabs = useMemo<FormTab[]>(() => {
    const out: FormTab[] = (ch.ancestors ?? []).map((a) => ({ ...a, role: "legacy" as const }));
    out.push({ type: active, name: ch.form.name, level: ch.form.level, talents: ch.form.talents, role: "active" });
    for (const f of ch.forms) if (f.type !== active) out.push({ ...f, talents: f.talents ?? {}, role: "other" });
    return out;
  }, [ch, active]);
  const hasEntity = tabs.some((t) => FORMS[t.type]?.branch === "ENTITY");

  const [tabType, setTabType] = useState<FormType>(active);
  const [mode, setMode] = useState<Mode>("talents");
  const [focus, setFocus] = useState<string | null>(null);
  const [legend, setLegend] = useState(false);
  const [draftFree, setDraftFree] = useState<number | null>(null);
  useEffect(() => setTabType(active), [active]);
  const tab = tabs.find((t) => t.type === tabType) ?? tabs.find((t) => t.role === "active")!;
  const def = FORMS[tab.type];
  const isActive = tab.role === "active";
  const savedFree = freePoints(def, tab.level, tab.talents);
  const free = draftFree ?? savedFree;
  const ritualLabel = ch.form.mode === "DECK" ? rt("deck_n", { n: ch.form.deck.length }) : rt("sequence_n", { n: ch.form.sequence.length });
  const showMode: Mode = isActive ? mode : "talents";

  const goLearn = (skillId: string) => {
    const owner = tabs.find((t) => FORMS[t.type].talents.some((n) => n.skillId === skillId));
    if (!owner) return;
    setTabType(owner.type);
    setMode("talents");
    setFocus(FORMS[owner.type].talents.find((n) => n.skillId === skillId)!.id);
  };

  return (
    <div className={`rt${closing ? " rt--closing" : ""}`} role="dialog" aria-modal="true" aria-label={rt("title_aria")}>
      <div className="rt__frame">
        <header className="rt-head">
          <button type="button" className="rt-iconbtn" onClick={onClose} aria-label={rt("close")}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
              <path d="M15 5 L8 12 L15 19" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <PointsPill points={free} pulse />
          <h2 className="rt-title">
            {rt("title")} <span>·</span> BLACKWICK
          </h2>
          <button type="button" className="rt-iconbtn" onClick={() => setLegend(true)} aria-label={rt("legend")}>
            ?
          </button>
        </header>

        <nav className="rt-tabs">
          {tabs.map((t) => {
            const pts = freePoints(FORMS[t.type], t.level, t.talents);
            const entity = FORMS[t.type].branch === "ENTITY";
            return (
              <Plaque
                key={t.type}
                tone={t.role === "active" ? "gold" : entity ? "obsidian" : "bronze"}
                active={t.type === tab.type}
                className={`rt-tab rt-tab--${t.role}${entity ? " rt-tab--entity" : ""}`}
                onClick={() => {
                  setTabType(t.type);
                  setFocus(null);
                  setDraftFree(null);
                }}
                sub={t.role === "active" ? `● ${rt("tab.active")}` : t.role === "legacy" ? rt("tab.legacy") : rt("tab.altar")}
                badge={pts > 0 ? pts : undefined}
              >
                {cn(t.name).toUpperCase()} · {rt("lv", { n: t.level })}
              </Plaque>
            );
          })}
          {!hasEntity && (
            <Plaque tone="obsidian" className="rt-tab rt-tab--hidden" sub={rt("tab.locked")}>
              ??? · {rt("tab.hidden")}
            </Plaque>
          )}
        </nav>

        <div className="rt-modes">
          <i className="rt-modes__pipe rt-modes__pipe--l" />
          <Plaque tone={showMode === "talents" ? "gold" : "iron"} active={showMode === "talents"} className="rt-mode" onClick={() => setMode("talents")} sub={free > 0 ? rt("unspent", { count: free }) : undefined}>
            [ {rt("talents")} ]
          </Plaque>
          <Plaque
            tone={showMode === "ritual" ? "gold" : "iron"}
            active={showMode === "ritual"}
            className={`rt-mode${isActive ? "" : " rt-mode--off"}`}
            onClick={isActive ? () => setMode("ritual") : undefined}
            sub={isActive ? undefined : tab.role === "legacy" ? rt("to_legacy") : rt("switch_at_altar")}
          >
            [ {ritualLabel} ]
          </Plaque>
          <i className="rt-modes__pipe rt-modes__pipe--r" />
        </div>

        <main className="rt-body">
          <div className="rt-pane" hidden={showMode !== "talents"} key={`t${tab.type}`}>
            <TalentTree
              def={def}
              saved={tab.talents}
              level={tab.level}
              legacy={tab.role === "legacy"}
              focus={focus}
              onApply={(learned) => net.applyTalents(tab.type, learned)}
              onDirtyChange={(dirty, f) => setDraftFree(dirty ? f : null)}
            />
          </div>
          {isActive && (
            <div className="rt-pane" hidden={showMode !== "ritual"}>
              {ch.form.mode === "SEQUENCE" ? (
                <SequenceEditor formName={ch.form.name} saved={ch.form.sequence} pool={ch.form.skillPool} onSave={(s) => net.setSequence(s)} onLearn={goLearn} />
              ) : (
                <DeckEditor
                  form={ch.form.type}
                  formName={ch.form.name}
                  saved={ch.form.deck}
                  cards={ch.cards}
                  memory={ch.form.memory}
                  memoryLimit={ch.form.memoryLimit}
                  deckLimit={ch.form.deckLimit}
                  deckMin={ch.form.deckMin}
                  talents={ch.form.talents}
                  onSave={(d) => net.setDeck(d)}
                  onLearn={goLearn}
                />
              )}
            </div>
          )}
        </main>
      </div>
      {legend && <Legend onClose={() => setLegend(false)} />}
    </div>
  );
}
