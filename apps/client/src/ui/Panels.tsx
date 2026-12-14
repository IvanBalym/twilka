import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  allowedSlots,
  BACKPACK_H,
  BACKPACK_W,
  canPlace,
  EQUIP_SLOTS,
  ITEMS,
  SKILLS,
  STAT_KEYS,
  type EquipSlot,
  type ItemDef,
  type ItemInstance,
} from "@twilka/shared";
import { net } from "../net/connection";
import { useUi } from "../state/ui";

const SLOT_LABEL: Record<EquipSlot, string> = {
  WEAPON: "Оружие",
  OFFHAND: "Левая рука",
  HELMET: "Шлем",
  ARMOR: "Броня",
  SHOULDERS: "Наплечники",
  BOOTS: "Сапоги",
  ARTIFACT_1: "Артефакт",
  ARTIFACT_2: "Артефакт",
  ARTIFACT_3: "Артефакт",
};
const STAT_LABEL = { str: "Сила", agi: "Ловкость", int: "Интеллект" } as const;
const RARITY = { common: "#d8d8d8", uncommon: "#4fdc5a", rare: "#4aa3ff", epic: "#c070ff" } as const;

function close() {
  useUi.setState({ panel: null });
}

function Sheet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet">
        <div className="sheet-head">
          <span>{title}</span>
          <button className="close-btn" onClick={close}>
            ✕
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

function statsLine(def: ItemDef) {
  const s = def.stats || {};
  const parts: string[] = [];
  if (s.atk) parts.push(`Атака +${s.atk}`);
  if (s.def) parts.push(`Защита +${s.def}`);
  if (s.hp) parts.push(`HP +${s.hp}`);
  if (s.mp) parts.push(`MP +${s.mp}`);
  if (s.crit) parts.push(`Крит +${s.crit}%`);
  if (s.atkSpeed) parts.push(`Скор. атаки +${s.atkSpeed}%`);
  if (s.moveSpeed) parts.push(`Скор. бега +${s.moveSpeed}%`);
  if (def.use?.heal) parts.push(`Лечит ${def.use.heal}`);
  if (def.use?.mana) parts.push(`Мана +${def.use.mana}`);
  if (def.hands === "TWO_HAND") parts.push("Двуручное");
  parts.push(`Вес ${def.weight}`);
  return parts.join(" · ");
}

function ItemChip({ inst, cell, selected, onClick }: { inst: ItemInstance; cell: number; selected: boolean; onClick: () => void }) {
  const def = ITEMS[inst.itemId];
  return (
    <div
      className={`inv-item ${selected ? "sel" : ""}`}
      style={{
        left: (inst.x ?? 0) * cell,
        top: (inst.y ?? 0) * cell,
        width: def.gridW * cell,
        height: def.gridH * cell,
        borderColor: RARITY[def.rarity || "common"],
        background: `${def.color || "#777"}55`,
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <span className="inv-item-name">{def.name}</span>
      {inst.qty > 1 && <span className="inv-qty">{inst.qty}</span>}
    </div>
  );
}

export function InventoryPanel() {
  const ch = useUi((s) => s.character);
  const [sel, setSel] = useState<string | null>(null);
  const cell = Math.floor(Math.min(42, (Math.min(window.innerWidth, 480) - 48) / BACKPACK_W));
  const items = ch?.items ?? [];
  const selected = items.find((i) => i.id === sel) || null;
  useEffect(() => {
    if (sel && !selected) setSel(null);
  }, [sel, selected]);

  const validity = useMemo(() => {
    if (!selected) return null;
    const v: boolean[] = [];
    for (let y = 0; y < BACKPACK_H; y++) for (let x = 0; x < BACKPACK_W; x++) v.push(canPlace(items, selected.itemId, x, y, selected.id));
    return v;
  }, [selected, items]);

  if (!ch) return null;
  const d = ch.form.derived;
  const equipped = items.filter((i) => i.storage === "EQUIPPED");
  const backpack = items.filter((i) => i.storage === "BACKPACK");
  const selDef = selected ? ITEMS[selected.itemId] : null;

  return (
    <Sheet title="Персонаж и инвентарь">
      <div className="equip-grid">
        {EQUIP_SLOTS.map((slot) => {
          const it = equipped.find((e) => e.slot === slot);
          const def = it ? ITEMS[it.itemId] : null;
          const canDrop = !!selDef && allowedSlots(selDef).includes(slot);
          return (
            <div
              key={slot}
              className={`equip-slot ${it && it.id === sel ? "sel" : ""} ${canDrop ? "drop" : ""}`}
              style={def ? { borderColor: RARITY[def.rarity || "common"] } : undefined}
              onClick={() => {
                if (selected && canDrop && selected.id !== it?.id) {
                  net.equip(selected.id, slot);
                  setSel(null);
                } else if (it) setSel(it.id === sel ? null : it.id);
              }}
            >
              <div className="equip-label">{SLOT_LABEL[slot]}</div>
              <div className="equip-item">{def ? def.name : "—"}</div>
            </div>
          );
        })}
      </div>

      {selected && selDef && (
        <div className="item-card">
          <div className="item-card-name" style={{ color: RARITY[selDef.rarity || "common"] }}>
            {selDef.name}
          </div>
          <div className="item-card-stats">{statsLine(selDef)}</div>
          <div className="row">
            {selected.storage === "BACKPACK" && allowedSlots(selDef).length > 0 && (
              <button
                onClick={() => {
                  net.equip(selected.id);
                  setSel(null);
                }}
              >
                Надеть
              </button>
            )}
            {selected.storage === "EQUIPPED" && (
              <button
                onClick={() => {
                  net.toBackpack(selected.id);
                  setSel(null);
                }}
              >
                Снять
              </button>
            )}
            {selDef.use && (
              <button onClick={() => net.use(selected.id)}>{selDef.use.transform ? "Поглотить" : "Использовать"}</button>
            )}
            <button className="ghost" onClick={() => setSel(null)}>
              Отмена
            </button>
          </div>
          <div className="hint">Нажмите на клетку рюкзака, чтобы переложить (зелёные — свободно)</div>
        </div>
      )}

      <div className="section-title">
        Рюкзак · вес {ch.weight}/{d.maxWeight}
      </div>
      <div
        className="backpack"
        style={{ width: cell * BACKPACK_W, height: cell * BACKPACK_H }}
      >
        {Array.from({ length: BACKPACK_W * BACKPACK_H }, (_, i) => {
          const x = i % BACKPACK_W;
          const y = Math.floor(i / BACKPACK_W);
          const ok = validity ? validity[i] : null;
          return (
            <div
              key={i}
              className={`bp-cell ${ok === true ? "ok" : ok === false ? "bad" : ""}`}
              style={{ left: x * cell, top: y * cell, width: cell, height: cell }}
              onClick={() => {
                if (!selected) return;
                if (ok) {
                  net.toBackpack(selected.id, x, y);
                  setSel(null);
                }
              }}
            />
          );
        })}
        {backpack.map((it) => (
          <ItemChip key={it.id} inst={it} cell={cell} selected={it.id === sel} onClick={() => setSel(it.id === sel ? null : it.id)} />
        ))}
      </div>

      <div className="section-title">
        Характеристики {ch.form.statPoints > 0 && <span className="accent">· очков: {ch.form.statPoints}</span>}
      </div>
      <div className="stats">
        {STAT_KEYS.map((k) => (
          <div key={k} className="stat-row">
            <span>{STAT_LABEL[k]}</span>
            <b>{d[k]}</b>
            {ch.form.statPoints > 0 && (
              <button className="plus" onClick={() => net.addStat(k)}>
                +
              </button>
            )}
          </div>
        ))}
        <div className="derived">
          <span>HP {d.maxHp}</span>
          <span>MP {d.maxMp}</span>
          <span>Атака {d.atk}</span>
          <span>Магия {d.spell}</span>
          <span>Защита {d.def}</span>
          <span>Крит {(d.crit * 100).toFixed(1)}%</span>
          <span>Удар раз в {(d.attackIntervalMs / 1000).toFixed(2)} с</span>
          <span>Дальность {d.range}</span>
        </div>
        <div className="hint">
          Опыт: {ch.form.exp}/{ch.form.expNext}
        </div>
      </div>
    </Sheet>
  );
}

export function RotationPanel() {
  const ch = useUi((s) => s.character);
  const [slots, setSlots] = useState<string[]>(ch?.form.rotation ?? []);
  const [wait, setWait] = useState<boolean>(ch?.form.waitOnCooldown ?? false);
  if (!ch) return null;
  const mode = ch.form.rotationMode;
  const max = mode === "SEQUENCE" ? 6 : 12;
  return (
    <Sheet title={mode === "SEQUENCE" ? "Сиквенс умений" : "Колода умений"}>
      <div className="hint">
        {mode === "SEQUENCE"
          ? "Герой применяет умения по кругу слева направо. Если умение не готово — бьёт обычной атакой."
          : "Колода тасуется, герой тянет карту каждый удар."}
      </div>
      <div className="section-title">
        Цепочка ({slots.length}/{max})
      </div>
      <div className="slots">
        {slots.map((s, i) => (
          <button key={i} className="slot-chip" onClick={() => setSlots(slots.filter((_, j) => j !== i))}>
            <span>{SKILLS[s]?.icon}</span> {SKILLS[s]?.name} <i>✕</i>
          </button>
        ))}
        {!slots.length && <div className="hint">Пусто — только обычные атаки</div>}
      </div>
      <div className="section-title">Умения формы «{ch.form.name}»</div>
      <div className="skills">
        {ch.form.skills.map((id) => {
          const sk = SKILLS[id];
          if (!sk) return null;
          return (
            <button key={id} className="skill-card" disabled={slots.length >= max} onClick={() => setSlots([...slots, id])}>
              <div className="skill-head">
                <span className="skill-icon">{sk.icon}</span>
                <b>{sk.name}</b>
              </div>
              <div className="skill-desc">{sk.description}</div>
              <div className="skill-meta">
                КД {sk.cooldownMs / 1000}с · Мана {sk.manaCost}
              </div>
            </button>
          );
        })}
      </div>
      {mode === "SEQUENCE" && (
        <label className="toggle">
          <input type="checkbox" checked={wait} onChange={(e) => setWait(e.target.checked)} />
          Ждать перезарядки (иначе пропускать к следующему)
        </label>
      )}
      <button
        className="primary wide"
        onClick={() => {
          net.setRotation(mode, slots, wait);
          close();
        }}
      >
        Сохранить
      </button>
    </Sheet>
  );
}

export function ShopPanel() {
  const ch = useUi((s) => s.character);
  const shop = useUi((s) => s.shop);
  if (!ch) return null;
  return (
    <Sheet title={`Торговец · 🪙 ${ch.gold}`}>
      <div className="shop">
        {shop.map((id) => {
          const def = ITEMS[id];
          if (!def) return null;
          return (
            <div key={id} className="shop-row">
              <div>
                <div style={{ color: RARITY[def.rarity || "common"] }}>{def.name}</div>
                <div className="skill-desc">{statsLine(def)}</div>
              </div>
              <button disabled={ch.gold < (def.price || 0)} onClick={() => net.buy(id)}>
                🪙 {def.price}
              </button>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

export function AltarPanel() {
  const ch = useUi((s) => s.character);
  if (!ch) return null;
  return (
    <Sheet title="Алтарь Отражений">
      <div className="hint">Сосуд хранит отпечатки всех поглощённых сущностей. У каждой формы свой уровень, умения и снаряжение.</div>
      <div className="shop">
        {ch.forms.map((f) => (
          <div key={f.type} className="shop-row">
            <div>
              <div>{f.name}</div>
              <div className="skill-desc">Уровень {f.level}</div>
            </div>
            {f.type === ch.form.type ? (
              <span className="accent">Текущая</span>
            ) : (
              <button onClick={() => net.switchForm(f.type)}>Принять облик</button>
            )}
          </div>
        ))}
      </div>
      <div className="hint">Скоро: выбор профессии на 10 уровне, пассивки и очистка колоды.</div>
    </Sheet>
  );
}

export function StubPanel({ kind }: { kind: "stash" | "altar" }) {
  return (
    <Sheet title={kind === "stash" ? "Общий сундук" : "Алтарь Отражений"}>
      <div className="hint">
        {kind === "stash"
          ? "Скоро: общий склад аккаунта для передачи предметов между формами."
          : "Скоро: смена форм, выбор профессии на 10 уровне, поглощение Головы Сатира, пассивки и очистка колоды."}
      </div>
    </Sheet>
  );
}

export function Panels() {
  const panel = useUi((s) => s.panel);
  switch (panel) {
    case "inventory":
      return <InventoryPanel />;
    case "rotation":
      return <RotationPanel />;
    case "shop":
      return <ShopPanel />;
    case "altar":
      return <AltarPanel />;
    case "stash":
      return <StubPanel kind={panel} />;
    default:
      return null;
  }
}
