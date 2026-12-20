import { WcButton } from "@twilka/ui";
import { isReady, QUESTS, questsOf, questState, type QuestDef } from "@twilka/shared";
import { net } from "../net/connection";
import { useUi } from "../state/ui";
import { ItemIcon } from "./itemVisual";
import { ITEMS, FORMS } from "@twilka/shared";
import { useTranslation } from "react-i18next";
import i18n, { cdesc, cn, reasonText } from "../i18n";

function Rewards({ q }: { q: QuestDef }) {
  const r = q.rewards;
  return (
    <div className="quest-rewards">
      {r.profession && <span className="quest-reward quest-reward--prof">{i18n.t("quests.profession", { form: cn(FORMS[r.profession].name) })}</span>}
      {!!r.exp && <span className="quest-reward">✦ {i18n.t("quests.exp", { n: r.exp })}</span>}
      {!!r.gold && <span className="quest-reward">🪙 {r.gold}</span>}
      {(r.items || []).map((it) =>
        ITEMS[it.id] ? (
          <span key={it.id} className="quest-reward">
            <ItemIcon def={ITEMS[it.id]} size={14} /> {cn(ITEMS[it.id].name)}
            {it.qty > 1 ? ` ×${it.qty}` : ""}
          </span>
        ) : null,
      )}
    </div>
  );
}

function Objectives({ q, progress }: { q: QuestDef; progress?: number[] }) {
  return (
    <ul className="quest-obj">
      {q.objectives.map((o, i) => {
        const v = Math.min(o.count, progress?.[i] ?? 0);
        return (
          <li key={i} className={v >= o.count ? "done" : ""}>
            {cn(o.text)}: {progress ? `${v}/${o.count}` : o.count}
          </li>
        );
      })}
    </ul>
  );
}

/** Окно NPC: его задания — взять, сдать, отказаться */
export function QuestPanel() {
  const { t } = useTranslation();
  const ch = useUi((s) => s.character)!;
  const npc = useUi((s) => s.questNpc);
  if (!npc) return null;
  const ctx = { level: ch.form.level, form: ch.form.type };
  const list = questsOf(npc).map((q) => ({ q, ...questState(q, ch.quests, ctx) }));
  const order = { ready: 0, available: 1, active: 2, locked: 3, done: 4 };
  list.sort((a, b) => order[a.state] - order[b.state]);
  return (
    <div className="quest-panel">
      {!list.length && <p className="ritual-hint">{t("quests.none")}</p>}
      {list.map(({ q, state, reason }) => (
        <div key={q.id} className={`quest quest--${state}`}>
          <div className="quest__head">
            <b>{cn(q.name)}</b>
            <small>{{ ready: "complete", available: "new", active: "in progress", locked: "locked", done: "turned in" }[state]}</small>
          </div>
          <p>{cdesc(`quest.${q.id}`, q.description)}</p>
          <Objectives q={q} progress={ch.quests.active[q.id]} />
          <Rewards q={q} />
          {reason && <small className="quest__reason">{reasonText(reason)}</small>}
          <div className="quest__btns">
            {state === "available" && (
              <WcButton size="sm" variant="gold" onClick={() => net.questAccept(q.id)}>
                {t("quests.accept")}
              </WcButton>
            )}
            {state === "ready" && (
              <WcButton size="sm" variant="gold" onClick={() => net.questTurnIn(q.id)}>
                {t("quests.turn_in")}
              </WcButton>
            )}
            {state === "active" && (
              <WcButton size="sm" variant="stone" onClick={() => net.questAbandon(q.id)}>
                {t("quests.abandon")}
              </WcButton>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Трекер активных заданий в HUD */
export function QuestTracker() {
  const { t } = useTranslation();
  const ch = useUi((s) => s.character);
  if (!ch) return null;
  const ids = Object.keys(ch.quests.active).filter((id) => QUESTS[id]);
  if (!ids.length) return null;
  return (
    <div className="quest-tracker">
      {ids.map((id) => {
        const q = QUESTS[id];
        const prog = ch.quests.active[id];
        const ready = isReady(q, prog);
        return (
          <div key={id} className={`quest-tracker__q${ready ? " ready" : ""}`}>
            <b>{ready ? "✓ " : ""}{cn(q.name)}</b>
            {ready ? (
              <small>{t("quests.return")}</small>
            ) : (
              q.objectives.map((o, i) => (
                <small key={i}>
                  {cn(o.text)}: {Math.min(o.count, prog[i] || 0)}/{o.count}
                </small>
              ))
            )}
          </div>
        );
      })}
    </div>
  );
}
