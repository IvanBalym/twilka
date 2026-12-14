import type { CSSProperties, ReactNode } from "react";
import { ItemTooltip } from "../containers/ItemTooltip";
import { cx, rarityClass, type Rarity } from "../utils";

export type PaperdollSlot = "WEAPON" | "OFFHAND" | "HELMET" | "ARMOR" | "SHOULDERS" | "BOOTS" | "ARTIFACT_1" | "ARTIFACT_2" | "ARTIFACT_3";

export interface PaperdollItem {
  id: string;
  name: string;
  rarity?: Rarity;
  icon?: ReactNode;
  tooltip?: ReactNode;
}

const LABEL: Record<PaperdollSlot, string> = {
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

function Silhouette() {
  return (
    <svg viewBox="0 0 100 200" aria-hidden>
      <path
        d="M50 8c9 0 15 7 15 16s-6 17-15 17-15-8-15-17 6-16 15-16zM30 46h40c8 0 13 5 15 12l8 40c1 5-6 7-8 2L76 70v44l-6 78h-13l-4-62h-6l-4 62H30l-6-78V70l-9 28c-2 5-9 3-8-2l8-40c2-7 7-12 15-12z"
        fill="#0d0e10"
        fillOpacity=".55"
      />
    </svg>
  );
}

export interface EquipmentPaperdollProps {
  slots: Partial<Record<PaperdollSlot, PaperdollItem | null>>;
  /** слоты, куда можно положить выбранный предмет (подсветка зелёным) */
  dropTargets?: PaperdollSlot[];
  selectedSlot?: PaperdollSlot | null;
  onSlotClick?: (slot: PaperdollSlot, item: PaperdollItem | null) => void;
  /** центр куклы — силуэт или 3D-превью персонажа */
  figure?: ReactNode;
  slotSize?: number;
}

const AREA: Record<PaperdollSlot, string> = {
  HELMET: "helmet",
  WEAPON: "weapon",
  ARMOR: "armor",
  SHOULDERS: "shoulders",
  OFFHAND: "off",
  BOOTS: "boots",
  ARTIFACT_1: "art1",
  ARTIFACT_2: "art2",
  ARTIFACT_3: "art3",
};

/** Кукла героя: силуэт и слоты вокруг него (шлем, оружие, броня, наплечники, левая рука, сапоги) + 3 артефакта */
export function EquipmentPaperdoll({ slots, dropTargets = [], selectedSlot, onSlotClick, figure, slotSize = 64 }: EquipmentPaperdollProps) {
  const slot = (s: PaperdollSlot) => {
    const it = slots[s] ?? null;
    const btn = (
      <button
        type="button"
        className={cx(
          "wc-slot wc-equip-slot",
          it && "wc-equip-slot--filled",
          it && rarityClass(it.rarity),
          dropTargets.includes(s) && "wc-equip-slot--drop",
          selectedSlot === s && "wc-equip-slot--selected",
        )}
        onClick={() => onSlotClick?.(s, it)}
        aria-label={LABEL[s]}
        title={it?.name}
      >
        {it ? it.icon ?? <span>{it.name}</span> : <span className="wc-equip-slot__ph">—</span>}
      </button>
    );
    return (
      <div key={s} className="wc-paperdoll__cell" style={{ gridArea: AREA[s] }}>
        <span className="wc-label">{LABEL[s]}</span>
        {it?.tooltip ? <ItemTooltip content={it.tooltip}>{btn}</ItemTooltip> : btn}
      </div>
    );
  };
  return (
    <div className="wc-paperdoll" style={{ "--cell-l": `${slotSize}px` } as CSSProperties}>
      <div className="wc-paperdoll__figure">{figure ?? <Silhouette />}</div>
      {(Object.keys(AREA) as PaperdollSlot[]).map(slot)}
    </div>
  );
}
