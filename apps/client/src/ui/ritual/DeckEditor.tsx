import { useEffect, useMemo, useState } from "react";
import { FORMS, SKILLS, isLearned, type FormType } from "@twilka/shared";
import { appliesText, elementTint, kindLabel, NodeGlyph, skillGlyphKind, TagChip } from "./glyphs";
import { cdesc, cn, rt } from "../../i18n";
import { SkillStats } from "./TalentTree";

export interface DeckEditorProps {
  form: FormType;
  formName: string;
  saved: string[];
  /** коллекция карт аккаунта: id → копий */
  cards: Record<string, number>;
  /** карты Human Memory, доступные сверх коллекции */
  memory: string[];
  memoryLimit: number;
  deckLimit: number;
  deckMin: number;
  talents: Record<string, number>;
  onSave: (deck: string[]) => void;
  onLearn: (skillId: string) => void;
}

/**
 * Колода скрытой формы (docs/RITUAL_UI.md §2): сверху — что лежит в колоде, по карте на вид с числом копий
 * (тап — убрать копию), снизу — коллекция и Human Memory (тап — добавить копию). Всё — черновик до Save.
 * Негативные карты — паразит: из колоды не убираются.
 */
export function DeckEditor({ form, formName, saved, cards, memory, memoryLimit, deckLimit, deckMin, talents, onSave, onLearn }: DeckEditorProps) {
  const [deck, setDeck] = useState<string[]>(saved);
  const savedKey = saved.join("|");
  useEffect(() => setDeck(saved), [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [bump, setBump] = useState<{ id: string; n: number } | null>(null);
  const dirty = [...deck].sort().join("|") !== [...saved].sort().join("|");

  const count = (id: string) => deck.filter((d) => d === id).length;
  const owned = (id: string) => cards[id] || 0;
  const memorySet = useMemo(() => new Set(memory), [memory]);
  const memoryUsed = [...new Set(deck)].reduce((a, id) => a + Math.max(0, count(id) - owned(id)), 0);
  const canAdd = (id: string) => deck.length < deckLimit && (count(id) < owned(id) || (memorySet.has(id) && memoryUsed < memoryLimit));
  const pulse = (id: string) => setBump((b) => ({ id, n: (b?.n ?? 0) + 1 }));

  const add = (id: string) => {
    if (!canAdd(id)) return;
    setDeck((d) => [...d, id]);
    pulse(id);
  };
  const remove = (id: string) => {
    if (SKILLS[id]?.negative) return;
    setDeck((d) => {
      const i = d.lastIndexOf(id);
      return i < 0 ? d : [...d.slice(0, i), ...d.slice(i + 1)];
    });
  };

  // верх: виды карт в колоде; негативные — в конце
  const inDeck = [...new Set(deck)].sort((a, b) => Number(!!SKILLS[a]?.negative) - Number(!!SKILLS[b]?.negative));
  // низ: коллекция, память человека, неизученные карты дерева
  const collection = Object.keys(cards).filter((id) => SKILLS[id] && !SKILLS[id].negative);
  const memoryOnly = memory.filter((id) => !cards[id] && SKILLS[id]);
  const def = FORMS[form];
  const locked = def.talents.filter((t) => t.skillId && !isLearned(t, talents) && !cards[t.skillId]).map((t) => t.skillId!);

  const small = deck.length < deckMin;
  const reason = small ? rt("deck.at_least", { count: deckMin }) : null;

  return (
    <div className="rt-deckx">
      <div className="rt-deckx__scroll">
        <div className="rt-subhead">
          <span>
            {rt("deck.head", { form: cn(formName).toUpperCase() })} · <b>{deck.length}</b> / {deckLimit}
          </span>
          <span className={`rt-subhead__delay${small ? " hot" : ""}`}>{rt("deck.min", { n: deckMin })}</span>
          <button type="button" className="rt-valve" disabled={!dirty} onClick={() => setDeck(saved)} aria-label={rt("undo_changes")} title={rt("undo_changes")}>
            <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden>
              <circle cx="20" cy="20" r="15" fill="none" stroke="#8a5a2a" strokeWidth="3" />
              {[0, 60, 120, 180, 240, 300].map((a) => (
                <path key={a} d="M20 5 V13" transform={`rotate(${a} 20 20)`} stroke="#c8902c" strokeWidth="3" strokeLinecap="round" />
              ))}
              <circle cx="20" cy="20" r="5" fill="#c8902c" stroke="#3a2608" strokeWidth="1.5" />
            </svg>
          </button>
        </div>

        <div className="rt-deckx__label">
          <span>{rt("deck.in_deck")}</span>
          <small>{rt("deck.in_deck_hint")}</small>
        </div>
        <div className="rt-deckx__deck">
          {inDeck.map((id) => {
            const sk = SKILLS[id];
            const n = count(id);
            return (
              <button
                key={id}
                type="button"
                className={`rt-dtile${sk?.negative ? " rt-dtile--neg" : ""}${bump?.id === id ? " rt-dtile--bump" : ""}`}
                onClick={() => remove(id)}
                title={sk?.negative ? rt("deck.parasite_hint") : rt("deck.take_out", { name: cn(sk?.name) })}
              >
                <span className="rt-dtile__glyph" key={bump?.id === id ? bump.n : 0}>
                  <NodeGlyph kind={skillGlyphKind(sk)} state="learned" iconId={id} tint={sk?.negative ? "#a0204a" : elementTint(sk)} size={46} />
                  <i className="rt-dtile__n">×{n}</i>
                </span>
                <span className="rt-dtile__name">{cn(sk?.name ?? id)}</span>
                {sk?.negative ? <span className="rt-dtile__tag">{rt("deck.parasite")}</span> : count(id) > owned(id) ? <span className="rt-dtile__tag rt-dtile__tag--mem">{rt("deck.memory")}</span> : null}
              </button>
            );
          })}
          {!inDeck.length && <p className="rt-empty">{rt("deck.empty")}</p>}
        </div>

        <div className="rt-deckx__label">
          <span>{rt("deck.collection")}</span>
          <small>{rt("deck.collection_hint")}</small>
        </div>
        <div className="rt-pool">
          {collection.map((id, i) => (
            <CardTile key={id} id={id} i={i} foot={rt("deck.n_of_in_deck", { n: count(id), of: owned(id) })} can={canAdd(id)} onClick={() => add(id)} />
          ))}
        </div>

        {memory.length > 0 && (
          <>
            <div className="rt-deckx__label">
              <span>
                {rt("deck.human_memory")} · {memoryUsed}/{memoryLimit}
              </span>
              <small>{memoryLimit === 0 ? rt("deck.memory_eaten") : rt("deck.memory_hint")}</small>
            </div>
            <div className="rt-pool">
              {memoryOnly.map((id, i) => (
                <CardTile key={id} id={id} i={i} memory foot={rt("deck.n_in_deck", { n: count(id) })} can={canAdd(id)} onClick={() => add(id)} />
              ))}
            </div>
          </>
        )}

        {locked.length > 0 && (
          <>
            <div className="rt-deckx__label">
              <span>{rt("deck.not_learned")}</span>
              <small>{rt("deck.not_learned_hint")}</small>
            </div>
            <div className="rt-pool">
              {locked.map((id, i) => (
                <CardTile key={id} id={id} i={i} locked foot={rt("learn_in_talents")} can={false} onClick={() => onLearn(id)} />
              ))}
            </div>
          </>
        )}
      </div>

      <div className="rt-foot">
        {dirty && (
          <div className="rt-applybar">
            <span>{reason ?? rt("deck.changed")}</span>
            <button type="button" className="rt-btn rt-btn--stone" onClick={() => setDeck(saved)}>
              {rt("cancel")}
            </button>
            <button type="button" className="rt-btn rt-btn--gold" disabled={!!reason} onClick={() => onSave(deck)}>
              {rt("deck.save")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function CardTile({ id, i, foot, can, onClick, memory, locked }: { id: string; i: number; foot: string; can: boolean; onClick: () => void; memory?: boolean; locked?: boolean }) {
  const sk = SKILLS[id];
  if (!sk) return null;
  const kind = skillGlyphKind(sk);
  return (
    <button
      type="button"
      className={`rt-card rt-card--btn${locked ? " rt-card--locked" : ""}${memory ? " rt-card--legacy" : ""}${!can && !locked ? " rt-card--full" : ""}`}
      style={{ animationDelay: `${i * 30}ms` }}
      onClick={onClick}
    >
      <span className="rt-card__icon">
        <NodeGlyph kind={kind} state={locked ? "lockedPath" : "learned"} iconId={id} tint={elementTint(sk)} size={46} />
      </span>
      <span className="rt-card__body">
        <b>
          {cn(sk.name)}
          {memory && <em className="rt-card__src">{rt("deck.memory")}</em>}
        </b>
        <span className="rt-card__tags">
          <span className={`rt-card__kind rt-card__kind--${kind}`}>{kindLabel(kind)}</span>
          {appliesText(sk) ? <span className="rg-tag rg-tag--to">{appliesText(sk)}</span> : sk.tags?.map((t) => <TagChip key={t} tag={t} />)}
        </span>
        <SkillStats id={id} />
        <small className="rt-card__desc">{cdesc(`skill.${sk.id}`, sk.description)}</small>
        <span className={`rt-card__foot${locked ? " rt-card__foot--locked" : ""}`}>{foot}</span>
      </span>
      {can && <i className="rt-card__plus">+</i>}
    </button>
  );
}
