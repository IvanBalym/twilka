import { useEffect, useMemo, useState } from "react";
import {
  ChainedModal,
  CurrencyPill,
  EquipmentPaperdoll,
  ItemTooltip,
  MetalTabs,
  SequenceDeckBuilder,
  StoneDrawer,
  TetrisInventoryGrid,
  WcButton,
  WcDivider,
  WcLevel,
  type GridItem,
  type PaperdollItem,
  type PaperdollSlot,
} from "@twilka/ui";
import { allowedSlots, canPlace, ITEMS, SKILLS, STAT_KEYS } from "@twilka/shared";
import { net } from "../net/connection";
import { useUi } from "../state/ui";
import { ItemIcon, itemCard, itemRarity } from "./itemVisual";
import { PartyPanel } from "./Party";

const STAT_LABEL = { str: "Сила", agi: "Ловкость", int: "Интеллект" } as const;

function close() {
  useUi.setState({ panel: null });
}

function useViewport() {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return w;
}

// ---------------- Инвентарь и форма ----------------

function InventoryBody() {
  const ch = useUi((s) => s.character)!;
  const [sel, setSel] = useState<string | null>(null);
  const vw = useViewport();
  const wide = vw >= 760;
  const cell = wide ? 46 : Math.max(34, Math.min(46, Math.floor((Math.min(vw, 520) - 70) / 6)));
  const slotSize = wide ? 62 : Math.max(50, Math.min(62, Math.floor((Math.min(vw, 520) - 120) / 4)));

  const items = ch.items;
  const equipped = items.filter((i) => i.storage === "EQUIPPED");
  const selected = items.find((i) => i.id === sel) || null;
  const selDef = selected ? ITEMS[selected.itemId] : null;
  useEffect(() => {
    if (sel && !selected) setSel(null);
  }, [sel, selected]);

  const gridItems: GridItem[] = useMemo(
    () =>
      items
        .filter((i) => i.storage === "BACKPACK" && i.x != null && i.y != null)
        .map((i) => {
          const def = ITEMS[i.itemId];
          return {
            id: i.id,
            x: i.x!,
            y: i.y!,
            w: def.gridW,
            h: def.gridH,
            name: def.gridW * def.gridH > 1 ? def.name : "",
            rarity: itemRarity(def),
            qty: i.qty,
            icon: <ItemIcon def={def} size={Math.round(cell * (def.gridW * def.gridH > 1 ? 0.62 : 0.55))} />,
            tooltip: itemCard(i, equipped),
          };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, cell],
  );

  const slots: Partial<Record<PaperdollSlot, PaperdollItem>> = {};
  for (const e of equipped) {
    if (!e.slot) continue;
    const def = ITEMS[e.itemId];
    slots[e.slot] = { id: e.id, name: def.name, rarity: itemRarity(def), icon: <ItemIcon def={def} size={Math.round(slotSize * 0.5)} />, tooltip: itemCard(e) };
  }
  const dropTargets: PaperdollSlot[] = selected?.storage === "BACKPACK" && selDef ? allowedSlots(selDef) : [];
  const placing = selected?.storage === "EQUIPPED" && selDef ? { id: selected.id, w: selDef.gridW, h: selDef.gridH } : null;

  const d = ch.form.derived;
  const actions = selected && selDef && (
    <div className="inv-actions">
      <span className="inv-actions-name">{selDef.name}</span>
      {selected.storage === "BACKPACK" && allowedSlots(selDef).length > 0 && (
        <WcButton
          size="sm"
          onClick={() => {
            net.equip(selected.id);
            setSel(null);
          }}
        >
          Надеть
        </WcButton>
      )}
      {selected.storage === "EQUIPPED" && (
        <WcButton
          size="sm"
          variant="stone"
          onClick={() => {
            net.toBackpack(selected.id);
            setSel(null);
          }}
        >
          Снять
        </WcButton>
      )}
      {selDef.use && (
        <WcButton size="sm" variant={selDef.use.transform ? "gold" : "primary"} onClick={() => net.use(selected.id)}>
          {selDef.use.transform ? "Поглотить" : "Выпить"}
        </WcButton>
      )}
    </div>
  );

  return (
    <MetalTabs
      tabs={[
        {
          id: "gear",
          label: "Снаряжение",
          content: (
            <div className="inv-body">
              <div className={wide ? "inv-layout wide" : "inv-layout"}>
                <EquipmentPaperdoll
                  slotSize={slotSize}
                  slots={slots}
                  dropTargets={dropTargets}
                  selectedSlot={selected?.storage === "EQUIPPED" ? selected.slot ?? null : null}
                  onSlotClick={(slot, it) => {
                    if (selected?.storage === "BACKPACK" && dropTargets.includes(slot)) {
                      net.equip(selected.id, slot);
                      setSel(null);
                    } else if (it) setSel(it.id === sel ? null : it.id);
                    else setSel(null);
                  }}
                />
                <TetrisInventoryGrid
                  items={gridItems}
                  cell={cell}
                  selectedId={selected?.storage === "BACKPACK" ? sel : null}
                  onSelect={setSel}
                  onMove={(id, x, y) => {
                    net.toBackpack(id, x, y);
                    setSel(null);
                  }}
                  placing={placing}
                  onPlace={(id, x, y) => {
                    net.toBackpack(id, x, y);
                    setSel(null);
                  }}
                  canPlace={(it, x, y) => {
                    const inst = items.find((i) => i.id === it.id);
                    return !!inst && canPlace(items, inst.itemId, x, y, inst.id);
                  }}
                  weight={{ current: ch.weight, max: d.maxWeight }}
                />
              </div>
              {actions}
              {!selected && <div className="inv-hint wc-muted">Тап — выбрать предмет. Долгий тап — подробности. Зелёные клетки и слоты — куда можно положить.</div>}
            </div>
          ),
        },
        {
          id: "stats",
          label: ch.form.statPoints > 0 ? `Статы (+${ch.form.statPoints})` : "Статы",
          content: (
            <div className="inv-body stats-body">
              {STAT_KEYS.map((k) => (
                <div key={k} className="stat-row">
                  <span className="wc-label">{STAT_LABEL[k]}</span>
                  <b>{d[k]}</b>
                  {ch.form.statPoints > 0 && (
                    <WcButton icon round iconSize={34} variant="gold" onClick={() => net.addStat(k)} aria-label={`Повысить: ${STAT_LABEL[k]}`}>
                      +
                    </WcButton>
                  )}
                </div>
              ))}
              <WcDivider />
              <div className="derived">
                <span>Здоровье <b>{d.maxHp}</b></span>
                <span>Мана <b>{d.maxMp}</b></span>
                <span>Атака <b>{d.atk}</b></span>
                <span>Магия <b>{d.spell}</b></span>
                <span>Защита <b>{d.def}</b></span>
                <span>Крит <b>{(d.crit * 100).toFixed(1)}%</b></span>
                <span>Удар раз в <b>{(d.attackIntervalMs / 1000).toFixed(2)} с</b></span>
                <span>Дальность <b>{d.range}</b></span>
              </div>
              <div className="wc-muted" style={{ fontSize: 12, marginTop: 8 }}>
                Опыт: {ch.form.exp} / {ch.form.expNext}
              </div>
            </div>
          ),
        },
      ]}
    />
  );
}

// ---------------- Ротация ----------------

function RotationBody() {
  const ch = useUi((s) => s.character)!;
  const [slots, setSlots] = useState<string[]>(ch.form.rotation);
  const [wait, setWait] = useState(ch.form.waitOnCooldown);
  const mode = ch.form.rotationMode;
  const pool = ch.form.skills
    .map((id) => SKILLS[id])
    .filter(Boolean)
    .map((s) => ({ id: s.id, name: s.name, icon: s.icon, description: s.description, manaCost: s.manaCost, cooldownMs: s.cooldownMs }));
  return (
    <>
      <div className="wc-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
        {mode === "SEQUENCE"
          ? "Герой применяет умения по кругу. Если умение не готово — бьёт обычной атакой. Тап по слоту убирает умение."
          : "Колода тасуется, каждый удар герой тянет карту. Тап по карте в колоде убирает её."}
      </div>
      <SequenceDeckBuilder mode={mode === "SEQUENCE" ? "sequence" : "deck"} pool={pool} value={slots} onChange={setSlots} waitOnCooldown={wait} onWaitChange={setWait} />
      <div style={{ marginTop: 14 }}>
        <WcButton
          block
          onClick={() => {
            net.setRotation(mode, slots, wait);
            close();
          }}
        >
          Сохранить
        </WcButton>
      </div>
    </>
  );
}

// ---------------- Торговец / Алтарь / Сундук ----------------

function ShopBody() {
  const ch = useUi((s) => s.character)!;
  const shop = useUi((s) => s.shop);
  return (
    <div className="shop">
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <CurrencyPill amount={ch.gold} />
      </div>
      {shop.map((id) => {
        const def = ITEMS[id];
        if (!def) return null;
        const fake = { id, itemId: id, formId: null, storage: "BACKPACK" as const, qty: 1 };
        return (
          <div key={id} className="shop-row wc-slot">
            <ItemTooltip content={itemCard(fake, ch.items.filter((i) => i.storage === "EQUIPPED"))}>
              <span className="shop-item">
                <ItemIcon def={def} size={24} />
                <span>{def.name}</span>
              </span>
            </ItemTooltip>
            <WcButton size="sm" variant={ch.gold >= (def.price || 0) ? "primary" : "stone"} disabled={ch.gold < (def.price || 0)} onClick={() => net.buy(id)}>
              🪙 {def.price}
            </WcButton>
          </div>
        );
      })}
    </div>
  );
}

function AltarBody() {
  const ch = useUi((s) => s.character)!;
  return (
    <>
      <p style={{ marginTop: 0 }}>Сосуд хранит отпечатки поглощённых сущностей. У каждой формы свой уровень, умения и снаряжение.</p>
      <div className="altar-forms">
        {ch.forms.map((f) => (
          <div key={f.type} className="altar-form wc-slot">
            <span className="altar-face">{f.type === "SKELETON_FORM" ? "💀" : "🧑"}</span>
            <div className="altar-info">
              <b>{f.name}</b>
              <span className="wc-muted">
                <WcLevel level={f.level} /> уровень
              </span>
            </div>
            {f.type === ch.form.type ? (
              <span className="wc-label">Текущая</span>
            ) : (
              <WcButton size="sm" variant="gold" onClick={() => net.switchForm(f.type)}>
                Принять
              </WcButton>
            )}
          </div>
        ))}
      </div>
      <div className="wc-muted" style={{ fontSize: 12, marginTop: 10 }}>
        Скоро: выбор профессии на 10 уровне, пассивки и очистка колоды.
      </div>
    </>
  );
}

export function Panels() {
  const panel = useUi((s) => s.panel);
  const ch = useUi((s) => s.character);
  if (!ch) return null;
  return (
    <>
      <ChainedModal open={panel === "inventory"} onClose={close} title="Инвентарь и форма" width={860}>
        <InventoryBody />
      </ChainedModal>
      <StoneDrawer open={panel === "rotation"} onClose={close} title={ch.form.rotationMode === "SEQUENCE" ? "Сиквенс умений" : "Колода умений"}>
        <RotationBody />
      </StoneDrawer>
      <ChainedModal open={panel === "shop"} onClose={close} title="Торговец" width={460}>
        <ShopBody />
      </ChainedModal>
      <ChainedModal open={panel === "altar"} onClose={close} title="Алтарь Отражений" gold width={460}>
        <AltarBody />
      </ChainedModal>
      <ChainedModal open={panel === "party"} onClose={close} title="Группа" width={420}>
        <PartyPanel />
      </ChainedModal>
      <ChainedModal open={panel === "stash"} onClose={close} title="Общий сундук" width={420} footer={<WcButton onClick={close}>Закрыть</WcButton>}>
        <p style={{ margin: 0 }}>Скоро: общий склад аккаунта для передачи предметов между формами.</p>
      </ChainedModal>
    </>
  );
}
