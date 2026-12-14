import type { ReactNode } from "react";
import { WcProgressBar } from "../primitives/WcProgressBar";
import { WcLevel } from "../primitives/WcBadge";
import { cx } from "../utils";

export interface PartyMember {
  id: string;
  name: string;
  level: number;
  /** «Человек», «Страж», «Скелет»… */
  form: string;
  hp: number;
  maxHp: number;
  mp?: number;
  maxMp?: number;
  portrait?: ReactNode;
  isSelf?: boolean;
  isLeader?: boolean;
}

/** Компактные рамки группы (до 8 человек) */
export function PartyHudList({ members, onSelect }: { members: PartyMember[]; onSelect?: (id: string) => void }) {
  return (
    <div className="wc-party">
      {members.map((m) => (
        <div
          key={m.id}
          className={cx("wc-party__member", m.isSelf && "wc-party__member--self", m.hp <= 0 && "wc-party__member--dead")}
          onClick={() => onSelect?.(m.id)}
        >
          <div className="wc-party__portrait">
            {m.portrait ?? m.name.slice(0, 1).toUpperCase()}
            <WcLevel level={m.level} />
          </div>
          <div>
            <div className="wc-party__name">
              <span>
                {m.isLeader ? "👑 " : ""}
                {m.name}
              </span>
              <span className="wc-party__form">{m.form}</span>
            </div>
            <WcProgressBar value={m.hp} max={m.maxHp} height={9} />
            {m.maxMp ? <WcProgressBar value={m.mp ?? 0} max={m.maxMp} kind="mana" height={5} style={{ marginTop: 2 }} /> : null}
          </div>
        </div>
      ))}
    </div>
  );
}
