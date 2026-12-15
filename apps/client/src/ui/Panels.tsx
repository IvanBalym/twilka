import { useEffect, useMemo, useState } from "react";
import {
  ChainedModal,
  CurrencyPill,
  ItemTooltip,
  MetalTabs,
  ShapeGrid,
  StoneDrawer,
  WcButton,
  WcDivider,
  WcLevel,
  WcProgressBar,
  type ShapeGridItem,
} from "@twilka/ui";
import {
  BACKPACK_GRID,
  canPlace,
  computeGrid,
  FORMS,
  isGear,
  ITEMS,
  SEQUENCE_SLOTS,
  shapeCells,
  SKILLS,
  starCells,
  OVERWEIGHT_THRESHOLD,
  type GridSpec,
  type ItemInstance,
} from "@twilka/shared";
import { net } from "../net/connection";
import { pushToast, useUi } from "../state/ui";
import { ItemIcon, itemCard, itemRarity, statLines } from "./itemVisual";
import { PartyPanel } from "./Party";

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

// ---------------- Инвентарь: активное поле + рюкзак ----------------

/** Предметы → фигуры для сетки (со звёздами и подсветкой активной синергии) */
function toShapes(items: ItemInstance[], storage: "ACTIVE" | "BACKPACK", activeSyn: Set<string>, starsFor: (it: ItemInstance) => ShapeGridItem["stars"]): ShapeGridItem[] {
  return items
    .filter((i) => i.storage === storage && i.x != null && i.y != null && ITEMS[i.itemId])
    .map((i) => {
      const def = ITEMS[i.itemId];
      return {
        id: i.id,
        cells: shapeCells(i.itemId, i.rot || 0).map(([x, y]) => [i.x! + x, i.y! + y] as [number, number]),
        name: def.name,
        rarity: itemRarity(def),
        qty: i.qty,
        icon: <ItemIcon def={def} size={22} />,
        glow: storage === "ACTIVE" && activeSyn.has(i.id),
        stars: starsFor(i),
      };
    });
}

/** Первая клетка формы (по строкам) — она встаёт в клетку, по которой тапнули */
function originFor(itemId: string, rot: number, tx: number, ty: number) {
  const [c0] = [...shapeCells(itemId, rot)].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return { x: tx - c0[0], y: ty - c0[1] };
}

const KEY_STATS: { k: keyof import("@twilka/shared").FinalStats; label: string; pct?: boolean }[] = [
  { k: "maxHp", label: "HP" },
  { k: "maxMp", label: "Мана" },
  { k: "ad", label: "Атака (AD)" },
  { k: "ap", label: "Магия (AP)" },
  { k: "haste", label: "Haste", pct: true },
  { k: "moveSpeed", label: "Скорость" },
  { k: "str", label: "Сила" },
  { k: "agi", label: "Ловкость" },
  { k: "int", label: "Интеллект" },
  { k: "armor", label: "Броня" },
  { k: "crit", label: "Крит", pct: true },
  { k: "dodge", label: "Уклонение", pct: true },
];

function InventoryBody() {
  const ch = useUi((s) => s.character)!;
  const [sel, setSel] = useState<string | null>(null);
  const vw = useViewport();
  const n = ch.form.gridSize;
  const cell = Math.max(36, Math.min(52, Math.floor((Math.min(vw, 480) - 60) / 6)));
  const active: GridSpec = { storage: "ACTIVE", w: n, h: n };
  const items = ch.items;
  const grid = useMemo(() => computeGrid(items.filter((i) => i.storage === "ACTIVE")), [items]);
  const activeSyn = new Set<string>(grid.synergies.filter((s) => s.active).map((s) => s.instId));
  const selected = items.find((i) => i.id === sel) ?? null;
  const selDef = selected ? ITEMS[selected.itemId] : undefined;

  const starsFor = (it: ItemInstance) =>
    (ITEMS[it.itemId].synergy || []).flatMap((_, ri) => {
      const st = grid.synergies.find((s) => s.instId === it.id && s.ruleIdx === ri);
      return starCells(it.itemId, ri, it.rot || 0).map(([sx, sy], k) => ({ x: it.x! + sx, y: it.y! + sy, filled: !!st?.stars[k]?.filledBy }));
    });

  const place = (to: "ACTIVE" | "BACKPACK", tx: number, ty: number) => {
    if (!selected || !selDef) return;
    if (to === "ACTIVE" && !isGear(selDef)) return pushToast("На активное поле кладут только снаряжение", "warn");
    const rot = selected.rot || 0;
    const o = originFor(selected.itemId, rot, tx, ty);
    const spec = to === "ACTIVE" ? active : BACKPACK_GRID;
    const pool = items.filter((i) => i.storage === to);
    if (!canPlace(pool, selected.itemId, o.x, o.y, rot, spec, selected.id)) return pushToast("Сюда не помещается", "warn");
    net.moveItem(selected.id, to, o.x, o.y, rot);
  };

  const rotate = () => {
    if (!selected || selected.x == null) return;
    const rot = ((selected.rot || 0) + 1) % 4;
    const to = selected.storage === "ACTIVE" ? "ACTIVE" : "BACKPACK";
    const spec = to === "ACTIVE" ? active : BACKPACK_GRID;
    const pool = items.filter((i) => i.storage === to);
    // пробуем повернуть на месте, иначе — сдвинуть внутри сетки
    for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1], [1, 0], [0, 1]]) {
      if (canPlace(pool, selected.itemId, selected.x + dx, selected.y! + dy, rot, spec, selected.id)) return net.moveItem(selected.id, to, selected.x + dx, selected.y! + dy, rot);
    }
    pushToast("Нет места для поворота — переложите соседей", "warn");
  };

  const st = ch.form.stats;
  const over = ch.weight > st.maxWeight * OVERWEIGHT_THRESHOLD;
  return (
    <div className="inv2">
      <div className="inv2-head">
        <span className="wc-label">Активное поле · {n}×{n}</span>
        <small>предметы здесь дают статы и синергии</small>
      </div>
      <div className="inv2-grid">
        <ShapeGrid
          cols={n}
          rows={n}
          cell={cell}
          items={toShapes(items, "ACTIVE", activeSyn, starsFor)}
          selectedId={sel}
          onSelect={setSel}
          onCellTap={(x, y) => place("ACTIVE", x, y)}
        />
      </div>

      {selected && selDef && (
        <div className="inv2-sel">
          {itemCard(selected)}
          <div className="inv2-sel__btns">
            {isGear(selDef) && (
              <WcButton size="sm" variant="stone" onClick={rotate}>
                ⟳ Повернуть
              </WcButton>
            )}
            {selected.storage === "BACKPACK" && isGear(selDef) && (
              <WcButton size="sm" variant="gold" onClick={() => net.moveItem(selected.id, "ACTIVE")}>
                На поле
              </WcButton>
            )}
            {selected.storage === "ACTIVE" && (
              <WcButton size="sm" variant="stone" onClick={() => net.moveItem(selected.id, "BACKPACK")}>
                В рюкзак
              </WcButton>
            )}
            {selDef.use && (
              <WcButton size="sm" variant="primary" onClick={() => net.use(selected.id)}>
                Использовать
              </WcButton>
            )}
          </div>
          <small className="inv2-hint">Тап по клетке любой сетки — переложить сюда (первая клетка предмета встанет в неё).</small>
        </div>
      )}

      <div className="inv2-head">
        <span className="wc-label">Рюкзак</span>
        <small>хранилище: статов не даёт, но весит</small>
      </div>
      <div className="inv2-grid">
        <ShapeGrid
          cols={BACKPACK_GRID.w}
          rows={BACKPACK_GRID.h}
          cell={cell}
          items={toShapes(items, "BACKPACK", activeSyn, () => [])}
          selectedId={sel}
          onSelect={setSel}
          onCellTap={(x, y) => place("BACKPACK", x, y)}
        />
      </div>
      <WcProgressBar value={ch.weight} max={st.maxWeight} kind={over ? "danger" : "weight"} label height={10} />

      <WcDivider />
      <div className="inv2-stats">
        {KEY_STATS.map((s) => (
          <div key={s.k} className="inv2-stat">
            <span>{s.label}</span>
            <b>{s.pct ? `${Math.round((st[s.k] as number) * 1000) / 10}%` : Math.round((st[s.k] as number) * 10) / 10}</b>
          </div>
        ))}
      </div>
      {grid.sets.some((x) => x.have > 0) && (
        <div className="inv2-sets">
          {grid.sets
            .filter((x) => x.have > 0)
            .map((x) => (
              <div key={x.tag} className={x.active ? "on" : ""}>
                {x.active ? "✦" : "◇"} {x.text} <small>({x.have}/{x.need})</small>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Боевой Ритуал: Сиквенс / Колода / Таланты ----------------

function SkillChip({ id, onClick, count, disabled, dim }: { id: string; onClick?: () => void; count?: string; disabled?: boolean; dim?: boolean }) {
  const sk = SKILLS[id];
  if (!sk) return null;
  return (
    <button className={`skill-chip${sk.negative ? " neg" : ""}${disabled ? " off" : ""}${dim ? " dim" : ""}`} onClick={onClick} title={sk.description}>
      <span className="skill-chip__ico">{sk.icon || "✦"}</span>
      <span className="skill-chip__body">
        <b>{sk.name}</b>
        <small>
          {(sk.delayMs / 1000).toFixed(1)} с{sk.manaCost ? ` · ${sk.manaCost} маны` : ""}
          {sk.range ? ` · ${sk.range} м` : ""}
          {sk.cooldownMs ? ` · КД ${sk.cooldownMs / 1000} с` : ""}
        </small>
        <small className="skill-chip__desc">{sk.description}</small>
      </span>
      {count && <span className="skill-chip__count">{count}</span>}
    </button>
  );
}

function SequenceEditor() {
  const ch = useUi((s) => s.character)!;
  const [slots, setSlots] = useState<string[]>(ch.form.sequence);
  useEffect(() => setSlots(ch.form.sequence), [ch.form.sequence]);
  const pool = ch.form.skillPool;
  const avail = new Set<string>(pool.filter((p) => p.available).map((p) => p.id));
  return (
    <>
      <p className="ritual-hint">Скиллы срабатывают по кругу слева направо. Если цель далеко, не хватает маны или идёт КД — очередь ждёт. Скилл от предмета со сломанной синергией пропускается.</p>
      <div className="seq-slots">
        {Array.from({ length: SEQUENCE_SLOTS }, (_, i) => (
          <div key={i} className="seq-slot" onClick={() => slots[i] && setSlots(slots.filter((_, k) => k !== i))}>
            <span className="seq-slot__n">{i + 1}</span>
            {slots[i] ? <SkillChip id={slots[i]} disabled={!avail.has(slots[i])} /> : <span className="seq-slot__empty">пусто</span>}
          </div>
        ))}
      </div>
      <div className="wc-label" style={{ margin: "12px 0 6px" }}>
        Доступные скиллы
      </div>
      <div className="skill-pool">
        {pool.map((p) => (
          <SkillChip
            key={p.id}
            id={p.id}
            disabled={!p.available}
            count={p.source === "item" ? "предмет" : p.source === "talent" ? "талант" : undefined}
            onClick={() => p.available && slots.length < SEQUENCE_SLOTS && setSlots([...slots, p.id])}
          />
        ))}
      </div>
      <div className="ritual-save">
        <WcButton block disabled={!slots.length} onClick={() => net.setSequence(slots)}>
          Сохранить Ритуал
        </WcButton>
      </div>
    </>
  );
}

function DeckEditor() {
  const ch = useUi((s) => s.character)!;
  const [deck, setDeck] = useState<string[]>(ch.form.deck);
  useEffect(() => setDeck(ch.form.deck), [ch.form.deck]);
  const count = (id: string) => deck.filter((d) => d === id).length;
  const ids = Object.keys(ch.cards).filter((id) => SKILLS[id]).sort((a, b) => Number(!!SKILLS[a].negative) - Number(!!SKILLS[b].negative));
  return (
    <>
      <p className="ritual-hint">Колода тасуется, в руку берутся 4 карты и играются слева направо. Рука отыграна — добор следующих 4; кончилась колода — перетасовка. Чем меньше колода, тем чаще перетасовка.</p>
      <div className="deck-count">
        В колоде: <b>{deck.length}</b> / {ch.form.deckLimit} <small>(минимум 4)</small>
      </div>
      <div className="skill-pool">
        {ids.map((id) => (
          <div key={id} className="deck-row">
            <SkillChip id={id} count={`${count(id)}/${ch.cards[id]}`} dim={!count(id)} />
            <div className="deck-row__btns">
              <WcButton size="sm" variant="stone" disabled={!count(id)} onClick={() => setDeck(deck.filter((d, i) => !(d === id && i === deck.lastIndexOf(id))))}>
                −
              </WcButton>
              <WcButton size="sm" variant="gold" disabled={count(id) >= ch.cards[id] || deck.length >= ch.form.deckLimit} onClick={() => setDeck([...deck, id])}>
                +
              </WcButton>
            </div>
          </div>
        ))}
      </div>
      <div className="ritual-save">
        <WcButton block disabled={deck.length < 4} onClick={() => net.setDeck(deck)}>
          Сохранить колоду
        </WcButton>
      </div>
    </>
  );
}

function TalentsBody() {
  const ch = useUi((s) => s.character)!;
  const def = FORMS[ch.form.type];
  return (
    <>
      <p className="ritual-hint">
        Свободных очков: <b>{ch.form.talentPoints}</b>. Очко даётся за каждый уровень. Дерево талантов — пока заглушка: по 4 узла на форму.
      </p>
      <div className="talents">
        {def.talents.map((t) => {
          const learned = ch.form.talents.includes(t.id);
          const locked = ch.form.level < t.level;
          return (
            <div key={t.id} className={`talent${learned ? " on" : ""}${locked ? " locked" : ""}`}>
              <div className="talent__head">
                <b>{t.name}</b>
                <small>
                  {t.type === "active" ? "Активный" : "Пассивный"} · {t.level} ур.
                </small>
              </div>
              <small>{t.description}</small>
              {t.stats && (
                <small className="talent__stats">
                  {statLines(t.stats)
                    .map((l) => `${l.label} ${l.value}`)
                    .join(", ")}
                </small>
              )}
              {!learned && (
                <WcButton size="sm" variant="gold" disabled={locked || ch.form.talentPoints <= 0} onClick={() => net.learnTalent(t.id)}>
                  Изучить
                </WcButton>
              )}
            </div>
          );
        })}
      </div>
      {ch.form.talents.length > 0 && (
        <WcButton size="sm" variant="stone" onClick={() => net.resetTalents()}>
          Сбросить таланты
        </WcButton>
      )}
    </>
  );
}

function RitualBody() {
  const ch = useUi((s) => s.character)!;
  return (
    <MetalTabs
      tabs={[
        { id: "ritual", label: ch.form.mode === "SEQUENCE" ? "Сиквенс" : "Колода", content: ch.form.mode === "SEQUENCE" ? <SequenceEditor /> : <DeckEditor /> },
        { id: "talents", label: ch.form.talentPoints > 0 ? `Таланты (+${ch.form.talentPoints})` : "Таланты", content: <TalentsBody /> },
      ]}
    />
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
        return (
          <div key={id} className="shop-row wc-slot">
            <ItemTooltip content={itemCard({ itemId: id })}>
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
      <p style={{ marginTop: 0 }}>Сосуд хранит отпечатки сущностей. У каждой формы свой уровень, таланты, активное поле и Ритуал; рюкзак общий.</p>
      {ch.ritualForms.map((f) => (
        <div key={f} className="altar-ritual wc-slot">
          <span className="altar-face">🐐</span>
          <div className="altar-info">
            <b>Ритуал: {FORMS[f].name}</b>
            <span className="wc-muted">{FORMS[f].description}</span>
          </div>
          <WcButton size="sm" variant="gold" onClick={() => net.ritual(f)}>
            Провести
          </WcButton>
        </div>
      ))}
      <div className="altar-forms">
        {ch.forms.map((f) => (
          <div key={f.type} className="altar-form wc-slot">
            <span className="altar-face">{f.type === "FORSAKEN" ? "💀" : f.type === "ADEPT" ? "🧙" : "🛡️"}</span>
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
    </>
  );
}

export function Panels() {
  const panel = useUi((s) => s.panel);
  const ch = useUi((s) => s.character);
  if (!ch) return null;
  return (
    <>
      <ChainedModal open={panel === "inventory"} onClose={close} title={`Снаряжение · ${ch.form.name}`} width={520}>
        <InventoryBody />
      </ChainedModal>
      <StoneDrawer open={panel === "ritual"} onClose={close} title="Боевой Ритуал">
        <RitualBody />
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
        <p style={{ margin: 0 }}>Скоро: общий склад аккаунта.</p>
      </ChainedModal>
    </>
  );
}
