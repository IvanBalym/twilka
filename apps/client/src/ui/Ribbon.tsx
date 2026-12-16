import { useEffect, useRef, useState } from "react";
import { SKILLS } from "@twilka/shared";
import { useUi } from "../state/ui";

const WAIT_LABEL = { range: "too far", mana: "mana", cooldown: "CD" } as const;

/**
 * Лента «Боевого Ритуала» внизу экрана: текущий скилл (крупнее, с полосой до срабатывания)
 * и три следующих. Негативные карты — в багровой рамке с трещинами, сломанные слоты — красные.
 * У Колоды слева стопка: сколько карт осталось до перетасовки.
 */
export function SequenceRibbon() {
  const tl = useUi((s) => s.timeline);
  const shuffleAt = useUi((s) => s.shuffleAt);
  const [fly, setFly] = useState<{ id: string; key: number } | null>(null);
  const prevHead = useRef<string | null>(null);
  const prevAt = useRef(0);
  const flyKey = useRef(0);

  // скилл сработал (пришла новая пауза) — старая голова «улетает»
  useEffect(() => {
    if (!tl) return;
    const head = tl.queue[0]?.id ?? null;
    const casted = tl.active && tl.readyIn > 0 && Math.abs(tl.readyIn - tl.delay) < 80 && tl.at !== prevAt.current;
    if (casted && prevHead.current) setFly({ id: prevHead.current, key: ++flyKey.current });
    prevHead.current = head;
    prevAt.current = tl.at;
  }, [tl]);

  if (!tl || !tl.queue.length) return null;
  const [head, ...rest] = tl.queue;
  const hs = SKILLS[head.id];
  const progressFrom = tl.delay > 0 ? 1 - tl.readyIn / tl.delay : 1;
  const status = !tl.active ? "no target" : tl.waiting ? WAIT_LABEL[tl.waiting] : null;

  return (
    <div className={`ribbon${tl.active ? "" : " ribbon--idle"}`}>
      {tl.mode === "DECK" && (
        <div key={shuffleAt} className={`ribbon__pile${shuffleAt ? " ribbon__pile--shuffle" : ""}`} title="Cards until reshuffle">
          <span>🂠</span>
          <b>
            {tl.draw ?? 0}/{tl.deckSize ?? 0}
          </b>
        </div>
      )}
      {!!tl.mods?.length && (
        <div className="ribbon__mods" title="Charged modifiers: empower the next matching skill">
          {tl.mods.map((id, i) => (
            <span key={`${id}${i}`}>{SKILLS[id]?.icon ?? "✦"}</span>
          ))}
        </div>
      )}
      <div className="ribbon__track">
        {fly && SKILLS[fly.id] && (
          <div key={fly.key} className={`ribbon__slot ribbon__slot--head ribbon__fly${SKILLS[fly.id].negative ? " neg" : ""}`}>
            <span>{SKILLS[fly.id].icon}</span>
          </div>
        )}
        <div key={`h${tl.at}`} className={`ribbon__slot ribbon__slot--head${hs?.negative ? " neg" : ""}${head.disabled ? " off" : ""}`} title={hs?.name}>
          <span>{hs?.icon ?? "✦"}</span>
          {tl.active && !tl.waiting && (
            <i className="ribbon__fill" style={{ ["--from" as string]: progressFrom, animationDuration: `${Math.max(0, tl.readyIn)}ms` }} />
          )}
          {status && <em>{status}</em>}
        </div>
        {rest.map((q, i) => {
          const sk = SKILLS[q.id];
          return (
            <div key={`${tl.at}-${i}`} className={`ribbon__slot ribbon__slide${sk?.negative ? " neg" : ""}${q.disabled ? " off" : ""}`} title={sk?.name} style={{ animationDelay: `${i * 30}ms` }}>
              <span>{sk?.icon ?? "✦"}</span>
            </div>
          );
        })}
        {/* Foresight: следующая рука колоды — приглушённо */}
        {tl.next?.map((id, i) => (
          <div key={`n${tl.at}-${i}`} className={`ribbon__slot ribbon__slot--next${SKILLS[id]?.negative ? " neg" : ""}`} title={`Next hand: ${SKILLS[id]?.name ?? id}`}>
            <span>{SKILLS[id]?.icon ?? "✦"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
