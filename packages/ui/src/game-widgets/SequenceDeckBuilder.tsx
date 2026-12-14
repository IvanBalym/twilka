import { Fragment, type ReactNode } from "react";
import { ItemTooltip, ItemCard } from "../containers/ItemTooltip";
import { cx } from "../utils";

export interface SkillCardDef {
  id: string;
  name: string;
  icon?: ReactNode;
  description?: string;
  manaCost?: number;
  cooldownMs?: number;
}

export interface SequenceDeckBuilderProps {
  /** sequence — цепочка по кругу (человеческие формы), deck — колода карт (сущности) */
  mode: "sequence" | "deck";
  pool: SkillCardDef[];
  value: string[];
  onChange: (next: string[]) => void;
  max?: number;
  /** подсветка текущего шага в бою */
  activeIndex?: number;
  waitOnCooldown?: boolean;
  onWaitChange?: (v: boolean) => void;
}

function SkillSlot({ skill, index, active, onClick }: { skill?: SkillCardDef; index: number; active?: boolean; onClick?: () => void }) {
  const btn = (
    <button type="button" className={cx("wc-skill", !skill && "wc-skill--empty", active && "wc-skill--active")} onClick={onClick} aria-label={skill?.name ?? "Пустой слот"}>
      {skill ? skill.icon ?? skill.name.slice(0, 2) : "+"}
      {skill?.manaCost ? <span className="wc-skill__cost">{skill.manaCost}</span> : null}
      <span className="wc-skill__idx">{index + 1}</span>
    </button>
  );
  if (!skill) return btn;
  return (
    <ItemTooltip
      content={
        <ItemCard
          name={skill.name}
          rarity="rare"
          icon={<span style={{ fontSize: 20 }}>{skill.icon}</span>}
          kind="Умение"
          description={skill.description}
          stats={[
            { label: "Мана", value: skill.manaCost ?? 0 },
            { label: "Перезарядка", value: `${(skill.cooldownMs ?? 0) / 1000} с` },
          ]}
        />
      }
    >
      {btn}
    </ItemTooltip>
  );
}

/**
 * Конструктор боевой ротации.
 * Сиквенс: слоты, соединённые звеньями; тап по слоту — убрать. Колода: пул карт со счётчиками.
 */
export function SequenceDeckBuilder({ mode, pool, value, onChange, max, activeIndex, waitOnCooldown, onWaitChange }: SequenceDeckBuilderProps) {
  const limit = max ?? (mode === "sequence" ? 6 : 12);
  const byId = new Map(pool.map((s) => [s.id, s]));
  const counts = value.reduce<Record<string, number>>((acc, id) => ((acc[id] = (acc[id] || 0) + 1), acc), {});
  const remove = (i: number) => onChange(value.filter((_, j) => j !== i));
  const add = (id: string) => value.length < limit && onChange([...value, id]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div className="wc-title" style={{ fontSize: 12, marginBottom: 6 }}>
          {mode === "sequence" ? "Цепочка" : "Колода"} · {value.length}/{limit}
        </div>
        <div className="wc-seq">
          {mode === "sequence"
            ? Array.from({ length: limit }, (_, i) => (
                <Fragment key={i}>
                  {i > 0 && <span className="wc-seq__link" aria-hidden />}
                  <SkillSlot skill={value[i] ? byId.get(value[i]) : undefined} index={i} active={activeIndex === i} onClick={() => value[i] && remove(i)} />
                </Fragment>
              ))
            : value.map((id, i) => <SkillSlot key={i} skill={byId.get(id)} index={i} active={activeIndex === i} onClick={() => remove(i)} />)}
        </div>
      </div>

      <div>
        <div className="wc-title" style={{ fontSize: 12, marginBottom: 6 }}>
          Умения формы
        </div>
        <div className="wc-card-pool">
          {pool.map((s) => (
            <button key={s.id} type="button" className="wc-card" disabled={value.length >= limit} onClick={() => add(s.id)}>
              <span className="wc-card__head">
                <span className="wc-card__icon">{s.icon}</span>
                {s.name}
                {mode === "deck" && counts[s.id] ? <span className="wc-card__count">×{counts[s.id]}</span> : null}
              </span>
              {s.description && <span className="wc-card__desc">{s.description}</span>}
              <span className="wc-card__meta">
                <span>Мана {s.manaCost ?? 0}</span>
                {mode === "sequence" && <span>КД {(s.cooldownMs ?? 0) / 1000} с</span>}
              </span>
            </button>
          ))}
        </div>
      </div>

      {mode === "sequence" && onWaitChange && (
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
          <input type="checkbox" checked={!!waitOnCooldown} onChange={(e) => onWaitChange(e.target.checked)} />
          Ждать перезарядки (иначе — пропускать к следующему)
        </label>
      )}
    </div>
  );
}
