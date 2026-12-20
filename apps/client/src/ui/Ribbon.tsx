import { useEffect, useRef, useState } from "react";
import { SKILLS, skillKind, type SkillDef } from "@twilka/shared";
import { useUi } from "../state/ui";
import { HudIcon } from "./hud/hudArt";
import { SkillIcon } from "./ritual/icons";
import { useTranslation } from "react-i18next";
import i18n, { cn } from "../i18n";

const WAIT_LABEL = { range: "hud.wait.range", mana: "hud.wait.mana", cooldown: "hud.wait.cooldown" } as const;

function kindLabel(sk?: SkillDef): string {
  if (!sk) return "";
  if (sk.negative) return i18n.t("hud.kind.curse");
  if (sk.combo) return i18n.t("hud.kind.combo");
  const k = skillKind(sk);
  return i18n.t(k === "modifier" ? "hud.kind.mod" : k === "primer" ? "hud.kind.primer" : "hud.kind.skill");
}

/**
 * Лента Ритуала внизу слева (docs/HUD.md §1): активный слот с золотым контуром, который заполняется
 * до срабатывания, и следующие слоты меньше. Срабатывание — вспышка и уход влево, очередь подтягивается,
 * модификатор искрой перелетает к следующему скиллу, сгоревший — парит. Круг замкнулся — петля ↻ оборачивается.
 */
export function SequenceRibbon() {
  const { t } = useTranslation();
  const tl = useUi((s) => s.timeline);
  const shuffleAt = useUi((s) => s.shuffleAt);
  const fizzleAt = useUi((s) => s.fizzleAt);
  const seq = useUi((s) => s.character?.form.sequence);
  const [fly, setFly] = useState<{ id: string; key: number; mod: boolean } | null>(null);
  const [spin, setSpin] = useState(0);
  const prevHead = useRef<string | null>(null);
  const prevAt = useRef(0);
  const flyKey = useRef(0);

  useEffect(() => {
    if (!tl) return;
    const head = tl.queue[0]?.id ?? null;
    // пришла новая пауза — значит, скилл только что сработал
    const casted = tl.active && tl.at !== prevAt.current && tl.readyIn > 0 && Math.abs(tl.readyIn - tl.delay) < 80;
    if (casted && prevHead.current) {
      const was = prevHead.current;
      setFly({ id: was, key: ++flyKey.current, mod: skillKind(SKILLS[was]) === "modifier" });
      // круг замкнулся: ушёл последний скилл Сиквенса, следующий — первый
      if (tl.mode === "SEQUENCE" && seq?.length && was === seq[seq.length - 1] && head === seq[0]) setSpin((n) => n + 1);
    }
    prevHead.current = head;
    prevAt.current = tl.at;
  }, [tl, seq]);

  useEffect(() => {
    if (shuffleAt) setSpin((n) => n + 1);
  }, [shuffleAt]);

  if (!tl || !tl.queue.length) return null;
  const narrow = typeof window !== "undefined" && window.innerWidth < 400;
  const [head, ...rest] = tl.queue;
  const next = rest.slice(0, narrow ? 2 : 3);
  const hs = SKILLS[head.id];
  const progressFrom = tl.delay > 0 ? 1 - tl.readyIn / tl.delay : 1;
  const status = !tl.active ? t("hud.wait.paused") : tl.waiting ? t(WAIT_LABEL[tl.waiting]) : null;
  const charged = (tl.mods?.length ?? 0) > 0;
  const total = tl.mode === "DECK" ? tl.deckSize ?? 0 : seq?.length ?? 0;

  return (
    <div className={`bh-ribbon${tl.active ? "" : " bh-ribbon--idle"}`}>
      <div className="bh-ribbon__title">
        RITUAL
        <span key={spin} className={`bh-ribbon__loop${spin ? " spin" : ""}`}>
          <HudIcon name="loop" size={18} />
        </span>
        {spin > 0 && <i key={`p${spin}`} className="bh-ribbon__pulse" />}
      </div>
      <div className="bh-ribbon__track">
        {fly && SKILLS[fly.id] && (
          <div key={fly.key} className={`bh-slot bh-slot--head bh-slot--fly${SKILLS[fly.id].negative ? " neg" : ""}`}>
            <span className="bh-slot__art">
              <SkillIcon id={fly.id} />
            </span>
          </div>
        )}
        {fly?.mod && <i key={`s${fly.key}`} className="bh-ribbon__spark" />}

        <div className="bh-ribbon__cell bh-ribbon__cell--head">
          <div key={`h${tl.at}`} className={`bh-slot bh-slot--head bh-slot--enter${hs?.negative ? " neg" : ""}${head.disabled ? " off" : ""}${charged ? " charged" : ""}`}>
            <span className="bh-slot__art">
              <SkillIcon id={head.id} />
            </span>
            <svg className="bh-slot__ring" viewBox="0 0 60 60" aria-hidden>
              <rect x="2" y="2" width="56" height="56" rx="6" pathLength={100} className="bh-slot__ringbg" />
              {tl.active && !tl.waiting && tl.readyIn > 0 && (
                <rect x="2" y="2" width="56" height="56" rx="6" pathLength={100} className="bh-slot__ringfill" style={{ ["--from" as string]: (1 - progressFrom) * 100, animationDuration: `${tl.readyIn}ms` }} />
              )}
            </svg>
            {status && <em className="bh-slot__status">{status}</em>}
            {charged && (
              <span className="bh-slot__mods">
                {tl.mods!.map((m, i) => (
                  <i key={`${m}${i}`} />
                ))}
              </span>
            )}
            <span className="bh-slot__tag bh-slot__tag--active">{t("hud.active")}</span>
          </div>
          <span className="bh-slot__name">{cn(hs?.name ?? head.id)}</span>
          {fizzleAt > 0 && <i key={fizzleAt} className="bh-ribbon__steam" />}
        </div>

        {next.map((q, i) => {
          const sk = SKILLS[q.id];
          return (
            <div key={`${tl.at}-${i}`} className="bh-ribbon__cell" style={{ animationDelay: `${i * 25}ms` }}>
              <i className={`bh-ribbon__link${i === 0 ? " bh-ribbon__link--hot" : ""}`} />
              <div className={`bh-slot${sk?.negative ? " neg" : ""}${q.disabled ? " off" : ""}${skillKind(sk) === "modifier" ? " bh-slot--mod" : ""}`}>
                <span className="bh-slot__art">
                  <SkillIcon id={q.id} />
                </span>
                <span className="bh-slot__tag">{kindLabel(sk)}</span>
              </div>
              <span className="bh-slot__name">{cn(sk?.name ?? q.id)}</span>
            </div>
          );
        })}

        {tl.next?.length ? (
          <div className="bh-ribbon__next" title={t("hud.next_hand")}>
            {tl.next.slice(0, 4).map((id, i) => (
              <span key={`${id}${i}`} className={SKILLS[id]?.negative ? "neg" : ""}>
                <SkillIcon id={id} />
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <div className="bh-ribbon__foot">
        {tl.mode === "DECK" ? (
          <span key={shuffleAt} className={shuffleAt ? "bh-ribbon__shuffle" : ""}>
            {t("hud.draw", { n: tl.draw ?? 0, total })}
          </span>
        ) : (
          <span>{t("hud.slots", { count: total })}</span>
        )}
      </div>
    </div>
  );
}
