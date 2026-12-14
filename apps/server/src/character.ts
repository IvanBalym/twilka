import { randomUUID } from "crypto";
import {
  allowedSlots,
  canPlace,
  computeDerived,
  expToNext,
  findFreeSpot,
  FORMS,
  getForm,
  hasKey,
  ITEMS,
  SKILLS,
  totalWeight,
  type CharacterView,
  type DerivedStats,
  type EquipSlot,
  type FormType,
  type Gender,
  type ItemDef,
  type ItemInstance,
  type RotationMode,
  type Stats3,
} from "@twilka/shared";

/**
 * Состояние персонажа. В MVP хранится в памяти процесса (store.ts);
 * схема для PostgreSQL лежит в prisma/schema.prisma и повторяет эти поля.
 */
export interface FormState {
  type: FormType;
  level: number;
  exp: number;
  statPoints: number;
  allocated: Stats3;
  rotationMode: RotationMode;
  rotation: string[];
  waitOnCooldown: boolean;
  equippedPassives: string[];
}

export interface Character {
  userId: string;
  name: string;
  gender: Gender;
  gold: number;
  activeForm: FormType;
  forms: Partial<Record<FormType, FormState>>;
  items: ItemInstance[];
  unlockedPassives: string[];
  hp: number | null;
  mp: number | null;
  autoAttack: boolean;
  pendingTransfer: { zoneId: string; spawnKey: string } | null;
}

export function newFormState(type: FormType): FormState {
  const def = getForm(type);
  return {
    type,
    level: 1,
    exp: 0,
    statPoints: 0,
    allocated: { str: 0, agi: 0, int: 0 },
    rotationMode: def.rotation,
    rotation: [...def.defaultRotation],
    waitOnCooldown: false,
    equippedPassives: [],
  };
}

export function createCharacter(userId: string, name: string, gender: Gender): Character {
  const ch: Character = {
    userId,
    name,
    gender,
    gold: 20,
    activeForm: "HUMAN_BASE",
    forms: { HUMAN_BASE: newFormState("HUMAN_BASE") },
    items: [],
    unlockedPassives: [],
    hp: null,
    mp: null,
    autoAttack: true,
    pendingTransfer: null,
  };
  ch.items.push({ id: randomUUID(), itemId: "rusty_sword", formId: "HUMAN_BASE", storage: "EQUIPPED", slot: "WEAPON", x: null, y: null, qty: 1 });
  addItem(ch, "health_potion", 3, true);
  return ch;
}

/** Открыть форму (если ещё нет) и сразу принять её. Стартовые предметы формы надеваются. */
export function unlockForm(ch: Character, type: FormType): { isNew: boolean } {
  if (!hasKey(FORMS, type)) throw new Error(`Unknown form: ${String(type)}`);
  const isNew = !hasKey(ch.forms, type) || !ch.forms[type];
  if (isNew) ch.forms[type] = newFormState(type);
  ch.activeForm = type;
  if (isNew) {
    for (const itemId of getForm(type).starterItems || []) {
      addItem(ch, itemId, 1, true);
      const inst = formItems(ch).find((i) => i.itemId === itemId && i.storage === "BACKPACK");
      if (inst) equipItem(ch, inst.id);
    }
  }
  return { isNew };
}

export function switchForm(ch: Character, type: unknown): InvResult {
  // type приходит от клиента: только собственные ключи, иначе "constructor" и т.п. проходят проверку
  if (!hasKey(FORMS, type) || !hasKey(ch.forms, type) || !ch.forms[type]) return { ok: false, reason: "Форма ещё не открыта" };
  ch.activeForm = type;
  return { ok: true };
}

/** id пропов в руках для отображения у других игроков */
export function heldModels(ch: Character): { w: string; o: string } {
  let w = "";
  let o = "";
  for (const it of formItems(ch)) {
    if (it.storage !== "EQUIPPED") continue;
    const m = ITEMS[it.itemId]?.model || "";
    if (it.slot === "WEAPON") w = m;
    if (it.slot === "OFFHAND") o = m;
  }
  return { w, o };
}

export function activeForm(ch: Character): FormState {
  return ch.forms[ch.activeForm]!;
}

export function formItems(ch: Character): ItemInstance[] {
  return ch.items.filter((i) => i.formId === ch.activeForm);
}

export function equippedDefs(ch: Character): ItemDef[] {
  return formItems(ch)
    .filter((i) => i.storage === "EQUIPPED")
    .map((i) => ITEMS[i.itemId])
    .filter(Boolean);
}

export function derivedOf(ch: Character): DerivedStats {
  const fs = activeForm(ch);
  return computeDerived(getForm(fs.type), fs.level, fs.allocated, equippedDefs(ch));
}

export function weightOf(ch: Character): number {
  return totalWeight(formItems(ch));
}

export type InvResult = { ok: true } | { ok: false; reason: string };

/** Добавить предмет в рюкзак активной формы: сначала в стаки, потом в свободное место */
export function addItem(ch: Character, itemId: string, qty: number, ignoreWeight = false): InvResult {
  const def = ITEMS[itemId];
  if (!def) return { ok: false, reason: "Неизвестный предмет" };
  const derived = derivedOf(ch);
  if (!ignoreWeight && weightOf(ch) + def.weight * qty > derived.maxWeight) return { ok: false, reason: "Перегруз — нельзя поднять" };

  const items = formItems(ch);
  const stack = def.stackSize || 1;
  let left = qty;
  if (stack > 1) {
    for (const it of items) {
      if (left <= 0) break;
      if (it.itemId === itemId && it.storage === "BACKPACK" && it.qty < stack) {
        const add = Math.min(stack - it.qty, left);
        it.qty += add;
        left -= add;
      }
    }
  }
  // Проверяем, что всё оставшееся поместится, прежде чем что-то добавлять
  const toPlace: number[] = [];
  while (left > 0) {
    const n = Math.min(stack, left);
    toPlace.push(n);
    left -= n;
  }
  const placed: ItemInstance[] = [];
  for (const n of toPlace) {
    const spot = findFreeSpot([...items, ...placed], itemId);
    if (!spot) return { ok: false, reason: "Рюкзак полон" };
    placed.push({ id: randomUUID(), itemId, formId: ch.activeForm, storage: "BACKPACK", slot: null, x: spot.x, y: spot.y, qty: n });
  }
  ch.items.push(...placed);
  return { ok: true };
}

export function removeItem(ch: Character, instId: string) {
  ch.items = ch.items.filter((i) => i.id !== instId);
}

function findInst(ch: Character, id: string) {
  return formItems(ch).find((i) => i.id === id);
}

/** Надеть предмет в слот (или в первый подходящий свободный) */
export function equipItem(ch: Character, instId: string, slot?: EquipSlot): InvResult {
  const inst = findInst(ch, instId);
  if (!inst) return { ok: false, reason: "Нет предмета" };
  const def = ITEMS[inst.itemId];
  const slots = allowedSlots(def);
  if (!slots.length) return { ok: false, reason: "Это нельзя надеть" };
  if (def.allowedForms && !def.allowedForms.includes(ch.activeForm)) return { ok: false, reason: "Не подходит этой форме" };
  const items = formItems(ch);
  const equipped = items.filter((i) => i.storage === "EQUIPPED");
  let target = slot && slots.includes(slot) ? slot : undefined;
  if (!target) target = slots.find((s) => !equipped.some((e) => e.slot === s)) || slots[0];

  // Двуручное оружие блокирует OFFHAND и наоборот
  const mainHand = equipped.find((e) => e.slot === "WEAPON");
  const toUnequip: ItemInstance[] = [];
  const occupant = equipped.find((e) => e.slot === target && e.id !== inst.id);
  if (occupant) toUnequip.push(occupant);
  if (target === "WEAPON" && def.hands === "TWO_HAND") {
    const off = equipped.find((e) => e.slot === "OFFHAND");
    if (off) toUnequip.push(off);
  }
  if (target === "OFFHAND" && mainHand && ITEMS[mainHand.itemId]?.hands === "TWO_HAND" && mainHand.id !== inst.id) {
    toUnequip.push(mainHand);
  }

  // Освобождаем место в рюкзаке: снимаемые вещи нужно куда-то положить
  const wasBackpack = inst.storage === "BACKPACK";
  const sim: ItemInstance[] = items.map((i) => ({ ...i }));
  const simInst = sim.find((i) => i.id === inst.id)!;
  simInst.storage = "EQUIPPED";
  simInst.x = simInst.y = null;
  const moves: { id: string; x: number; y: number }[] = [];
  for (const u of toUnequip) {
    const s = sim.find((i) => i.id === u.id)!;
    s.storage = "BACKPACK";
    s.x = s.y = null;
    const spot = findFreeSpot(sim, s.itemId, s.id);
    if (!spot) return { ok: false, reason: "Нет места в рюкзаке" };
    s.x = spot.x;
    s.y = spot.y;
    moves.push({ id: u.id, ...spot });
  }
  for (const m of moves) {
    const u = items.find((i) => i.id === m.id)!;
    u.storage = "BACKPACK";
    u.slot = null;
    u.x = m.x;
    u.y = m.y;
  }
  if (wasBackpack || inst.slot !== target) {
    inst.storage = "EQUIPPED";
    inst.slot = target;
    inst.x = inst.y = null;
  }
  return { ok: true };
}

/** Переместить в рюкзак (снять или передвинуть внутри сетки) */
export function moveToBackpack(ch: Character, instId: string, x?: number, y?: number): InvResult {
  const inst = findInst(ch, instId);
  if (!inst) return { ok: false, reason: "Нет предмета" };
  const items = formItems(ch);
  let spot: { x: number; y: number } | null = null;
  if (x != null && y != null) {
    if (!canPlace(items, inst.itemId, x, y, inst.id)) return { ok: false, reason: "Сюда не помещается" };
    spot = { x, y };
  } else {
    spot = findFreeSpot(items, inst.itemId, inst.id);
    if (!spot) return { ok: false, reason: "Нет места в рюкзаке" };
  }
  inst.storage = "BACKPACK";
  inst.slot = null;
  inst.x = spot.x;
  inst.y = spot.y;
  return { ok: true };
}

export function setRotation(ch: Character, mode: RotationMode, slots: string[], waitOnCooldown: boolean): InvResult {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  if (mode !== def.rotation) return { ok: false, reason: "Эта форма использует другой тип ротации" };
  const max = mode === "SEQUENCE" ? 6 : 12;
  const min = mode === "SEQUENCE" ? 1 : 6;
  if (!Array.isArray(slots) || slots.length < min || slots.length > max) return { ok: false, reason: `Нужно от ${min} до ${max} умений` };
  if (!slots.every((s) => typeof s === "string" && def.skills.includes(s) && SKILLS[s])) return { ok: false, reason: "Недоступное умение" };
  fs.rotation = slots;
  fs.rotationMode = mode;
  fs.waitOnCooldown = !!waitOnCooldown;
  return { ok: true };
}

/** Начислить опыт; возвращает список новых уровней */
export function grantExp(ch: Character, amount: number): number[] {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  const ups: number[] = [];
  if (fs.level >= def.maxLevel) return ups;
  fs.exp += Math.max(0, Math.round(amount));
  while (fs.level < def.maxLevel && fs.exp >= expToNext(fs.level)) {
    fs.exp -= expToNext(fs.level);
    fs.level++;
    fs.statPoints += def.statPointsPerLevel;
    ups.push(fs.level);
  }
  if (fs.level >= def.maxLevel) fs.exp = 0;
  return ups;
}

export function viewOf(ch: Character): CharacterView {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  return {
    userId: ch.userId,
    name: ch.name,
    gender: ch.gender,
    gold: ch.gold,
    forms: (Object.values(ch.forms) as FormState[]).map((f) => ({ type: f.type, name: getForm(f.type).name, level: f.level })),
    form: {
      type: fs.type,
      name: def.name,
      level: fs.level,
      exp: fs.exp,
      expNext: expToNext(fs.level),
      statPoints: fs.statPoints,
      allocated: fs.allocated,
      derived: derivedOf(ch),
      rotationMode: fs.rotationMode,
      rotation: fs.rotation,
      waitOnCooldown: fs.waitOnCooldown,
      skills: def.skills,
    },
    items: formItems(ch),
    weight: weightOf(ch),
    autoAttack: ch.autoAttack,
  };
}
