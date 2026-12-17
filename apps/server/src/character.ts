import { randomUUID } from "crypto";
import {
  activeGridSize,
  BACKPACK_GRID,
  canPlace,
  computeGrid,
  computeStats,
  deckLimit,
  DECK_MIN,
  expToNext,
  findFreeSpot,
  FORMS,
  formStatsAt,
  getForm,
  isGear,
  newQuestLog,
  PROFESSION_TREE,
  type QuestLog,
  ITEMS,
  SEQUENCE_SLOTS,
  SEQ_SOFT_CAP,
  unlockedSkills,
  unlocksAt,
  SKILLS,
  STARTER_CLASSES,
  talentPoints,
  talentState,
  talentStatBlocks,
  talentSkillMods,
  talentFlags,
  picksInBranch,
  humanMemoryLimit,
  type FormDef,
  type SkillMod,
  type TalentFlag,
  freePoints,
  canMerge,
  MAX_TIER,
  tierOf,
  totalWeight,
  type CharacterView,
  type FinalStats,
  type FormType,
  type Gender,
  type GridResult,
  type GridSpec,
  type ItemInstance,
  type SkillPoolEntry,
  type StatBlock,
} from "@twilka/shared";

/**
 * Состояние персонажа. В MVP хранится в памяти процесса (store.ts);
 * схема для PostgreSQL лежит в prisma/schema.prisma и повторяет эти поля.
 *
 * Сосуд: имя, золото, рюкзак, сундук и коллекция карт — общие для аккаунта;
 * у каждой формы свои уровень, таланты, активное поле и Ритуал (Сиквенс или колода).
 */
export interface FormState {
  type: FormType;
  level: number;
  exp: number;
  /** изученные таланты: id → ранг */
  talents: Record<string, number>;
  sequence: string[];
  deck: string[];
}

export interface Character {
  userId: string;
  name: string;
  gender: Gender;
  gold: number;
  activeForm: FormType;
  forms: Partial<Record<FormType, FormState>>;
  items: ItemInstance[];
  /** коллекция карт: id → копий */
  cards: Record<string, number>;
  /** наследие: скиллы прошлых профессий, доступные в Сиквенсе любого класса (docs/COMBAT.md §5) */
  legacy: string[];
  /** наследие: выбранные таланты прошлых профессий (форма → узлы); действуют во всех формах ветки HUMAN */
  legacyTalents: Partial<Record<FormType, Record<string, number>>>;
  hp: number | null;
  mp: number | null;
  autoAttack: boolean;
  pendingTransfer: { zoneId: string; spawnKey: string } | null;
  /** последний костёр/алтарь, у которого отдыхал герой */
  checkpoint: { zoneId: string; x: number; z: number } | null;
  /** журнал квестов */
  quests: QuestLog;
}

export type InvResult = { ok: true } | { ok: false; reason: string };

export function newFormState(type: FormType): FormState {
  const def = getForm(type);
  return {
    type,
    level: 1,
    exp: 0,
    talents: {},
    sequence: def.rotation === "SEQUENCE" ? [...def.starterSkills] : [],
    deck: def.rotation === "DECK" ? [...def.starterSkills] : [],
  };
}

/** Стартовое оружие класса кладётся сразу на активное поле */
const STARTER_GEAR: Partial<Record<FormType, string>> = {
  ROUGHNECK: "item_rusty_cleaver",
  SLOUGHED: "item_bone_dagger",
};

/** Герой всегда начинает Человеком; класс (Страж/Адепт) берётся квестом наставника на 10 уровне */
export function createCharacter(userId: string, name: string, gender: Gender, _cls?: FormType): Character {
  const start = STARTER_CLASSES[0];
  const ch: Character = {
    userId,
    name,
    gender,
    gold: 20,
    activeForm: start,
    forms: {},
    items: [],
    cards: {},
    legacy: [],
    legacyTalents: {},
    hp: null,
    mp: null,
    autoAttack: true,
    pendingTransfer: null,
    checkpoint: null,
    quests: newQuestLog(),
  };
  unlockForm(ch, start);
  addItem(ch, "health_potion", 3, true);
  return ch;
}

/** Открыть форму (если ещё нет) и принять её. Стартовый предмет — на активное поле, карты — в коллекцию. */
export function unlockForm(ch: Character, type: FormType): { isNew: boolean } {
  const isNew = !ch.forms[type];
  if (isNew) {
    ch.forms[type] = newFormState(type);
    const def = getForm(type);
    if (def.rotation === "DECK") for (const c of def.starterSkills) ch.cards[c] = Math.max(ch.cards[c] || 0, def.starterSkills.filter((x) => x === c).length);
    const gear = STARTER_GEAR[type];
    if (gear) ch.items.push({ id: randomUUID(), itemId: gear, formId: type, storage: "ACTIVE", x: 0, y: 0, rot: 0, qty: 1 });
  }
  ch.activeForm = type;
  return { isNew };
}

/**
 * Смена профессии основного героя (ветка HUMAN): форма-предок заменяется новой, уровень с 1-го,
 * предметы с активного поля переезжают (что не влезло в меньшее поле — в рюкзак).
 * Выбор один: вторая профессия ветки после этого недоступна.
 */
export function changeProfession(ch: Character, to: FormType): InvResult {
  const from = (Object.keys(PROFESSION_TREE) as FormType[]).find((f) => ch.forms[f] && PROFESSION_TREE[f]!.includes(to));
  if (!from) return { ok: false, reason: "This profession is not available to you" };
  const wasActive = ch.activeForm === from;
  // скиллы прошлой профессии остаются навсегда
  const old = ch.forms[from]!;
  const oldDef = getForm(from);
  for (const id of [...oldDef.starterSkills, ...unlockedSkills(oldDef, old.level)]) if (!ch.legacy.includes(id)) ch.legacy.push(id);
  if (Object.keys(old.talents).length) ch.legacyTalents[from] = { ...old.talents };
  delete ch.forms[from];
  ch.forms[to] = newFormState(to);
  const n = activeGridSize(1);
  const grid: GridSpec = { storage: "ACTIVE", w: n, h: n };
  const moved = ch.items.filter((i) => i.storage === "ACTIVE" && i.formId === from);
  const placed: ItemInstance[] = [];
  for (const it of moved) {
    it.formId = to;
    if (it.x != null && it.y != null && canPlace(placed, it.itemId, it.x, it.y, it.rot || 0, grid)) {
      placed.push(it);
      continue;
    }
    const spot = findFreeSpot(placed, it.itemId, grid);
    if (spot) {
      Object.assign(it, spot);
      placed.push(it);
      continue;
    }
    const bag = findFreeSpot(ch.items.filter((i) => i.storage === "BACKPACK"), it.itemId, BACKPACK_GRID);
    Object.assign(it, { storage: "BACKPACK", formId: null, ...(bag ?? { x: null, y: null, rot: 0 }) });
  }
  if (wasActive) ch.activeForm = to;
  ch.hp = null;
  ch.mp = null;
  return { ok: true };
}

export function switchForm(ch: Character, type: FormType): InvResult {
  if (!ch.forms[type]) return { ok: false, reason: "Form not unlocked yet" };
  ch.activeForm = type;
  return { ok: true };
}

export function activeForm(ch: Character): FormState {
  return ch.forms[ch.activeForm]!;
}

export function activeGridOf(ch: Character): GridSpec {
  const n = activeGridSize(activeForm(ch).level);
  return { storage: "ACTIVE", w: n, h: n };
}

/** Предметы, видимые активной форме: её активное поле + общий рюкзак */
export function formItems(ch: Character): ItemInstance[] {
  return ch.items.filter((i) => (i.storage === "ACTIVE" && i.formId === ch.activeForm) || i.storage === "BACKPACK");
}

export function activeItems(ch: Character): ItemInstance[] {
  return ch.items.filter((i) => i.storage === "ACTIVE" && i.formId === ch.activeForm);
}

export function gridOf(ch: Character): GridResult {
  return computeGrid(activeItems(ch));
}

/** таланты, действующие сейчас: активной формы + наследие прошлых профессий (только для ветки HUMAN) */
export function activeTalentSets(ch: Character): { form: FormDef; learned: Record<string, number> }[] {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  const out = [{ form: def, learned: fs.talents }];
  if (def.branch === "HUMAN") for (const [f, learned] of Object.entries(ch.legacyTalents ?? {})) if (learned && f !== fs.type) out.push({ form: getForm(f as FormType), learned });
  return out;
}

export function talentStats(ch: Character): StatBlock[] {
  return activeTalentSets(ch).flatMap((t) => talentStatBlocks(t.form, t.learned));
}

/** модификаторы скиллов от всех действующих талантов */
export function allSkillMods(ch: Character): Record<string, Required<SkillMod>> {
  const out: Record<string, Required<SkillMod>> = {};
  for (const t of activeTalentSets(ch)) {
    for (const [id, m] of Object.entries(talentSkillMods(t.form, t.learned))) {
      const cur = (out[id] ??= { dmgPct: 0, delayPct: 0, manaPct: 0, radiusPct: 0 });
      cur.dmgPct += m.dmgPct;
      cur.delayPct += m.delayPct;
      cur.manaPct += m.manaPct;
      cur.radiusPct += m.radiusPct;
    }
  }
  return out;
}

/** особые механики всех действующих талантов */
export function allTalentFlags(ch: Character): Set<TalentFlag> {
  const out = new Set<TalentFlag>();
  for (const t of activeTalentSets(ch)) for (const f of talentFlags(t.form, t.learned)) out.add(f);
  return out;
}

/** Human Memory: скиллы человеческой ветки (наследие + открытые в формах HUMAN), доступные как карты */
export function memoryCards(ch: Character): string[] {
  const ids = new Set<string>(ch.legacy ?? []);
  for (const [f, st] of Object.entries(ch.forms)) {
    const d = getForm(f as FormType);
    if (d.branch !== "HUMAN" || !st) continue;
    for (const id of [...d.starterSkills, ...unlockedSkills(d, st.level)]) ids.add(id);
  }
  return [...ids].filter((id) => SKILLS[id]);
}

/** Итоговые статы без временных баффов */
export function statsOf(ch: Character, grid = gridOf(ch), extra: StatBlock[] = []): FinalStats {
  const fs = activeForm(ch);
  return computeStats(formStatsAt(getForm(fs.type), fs.level), ...talentStats(ch), grid.stats, ...extra);
}

/** Пул Сиквенса: стартовые + из талантов + от синергий предметов */
export function skillPool(ch: Character, grid = gridOf(ch)): SkillPoolEntry[] {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  if (def.rotation !== "SEQUENCE") return [];
  const out: SkillPoolEntry[] = [...new Set([...def.starterSkills, ...unlockedSkills(def, fs.level)])].map((id) => ({ id, source: "base", available: true }));
  for (const t of def.talents) if (t.skillId) out.push({ id: t.skillId, source: "talent", available: !!fs.talents[t.id] });
  for (const id of ch.legacy ?? []) if (SKILLS[id] && !out.some((o) => o.id === id)) out.push({ id, source: "legacy", available: true });
  const granted = new Set(grid.grantedSkills.map((g) => g.skillId));
  // скиллы от предметов: доступные сейчас + те, что стоят в Сиквенсе, но синергия сломана
  for (const id of new Set([...granted, ...fs.sequence.filter((s) => !out.some((o) => o.id === s))])) {
    if (SKILLS[id] && !out.some((o) => o.id === id)) out.push({ id, source: "item", available: granted.has(id) });
  }
  return out;
}

/** Оружие в руке: легендарный оверрайд → первое оружие на поле → оружие формы */
export function heldModels(ch: Character, grid = gridOf(ch)): { w: string; o: string; auras: string[] } {
  const def = getForm(ch.activeForm);
  const fallback = def.defaultWeapon && def.defaultWeapon !== "builtin" ? def.defaultWeapon : "";
  // Embrace: чем глубже в ветку, тем сильнее видна трансформация
  const auras = [...grid.auras];
  if (def.branch === "ENTITY") {
    const deep = picksInBranch(def, activeForm(ch).talents, 0);
    if (deep >= 1 && !auras.includes("shadow_horns_aura")) auras.push("shadow_horns_aura");
    if (deep >= 3 && !auras.includes("red_blade_glow")) auras.push("red_blade_glow");
  }
  return { w: grid.overrideWeapon ?? grid.weaponModel ?? fallback, o: "", auras };
}

export function weightOf(ch: Character): number {
  return totalWeight(formItems(ch));
}

// ---------------------------------------------------------------- инвентарь

/** Добавить предмет в рюкзак: сначала в стаки, потом в свободное место */
export function addItem(ch: Character, itemId: string, qty: number, ignoreWeight = false, tier = 1): InvResult {
  const def = ITEMS[itemId];
  if (!def) return { ok: false, reason: "Unknown item" };
  if (!ignoreWeight && weightOf(ch) + def.weight * qty > statsOf(ch).maxWeight) return { ok: false, reason: "Overloaded — can't pick up" };
  const stack = def.stackSize || 1;
  let left = qty;
  const bag = ch.items.filter((i) => i.storage === "BACKPACK");
  if (stack > 1) {
    for (const it of bag) {
      if (left <= 0) break;
      if (it.itemId === itemId && it.qty < stack) {
        const add = Math.min(stack - it.qty, left);
        it.qty += add;
        left -= add;
      }
    }
  }
  const placed: ItemInstance[] = [];
  while (left > 0) {
    const n = Math.min(stack, left);
    const spot = findFreeSpot([...bag, ...placed], itemId, BACKPACK_GRID);
    if (!spot) return { ok: false, reason: "Backpack is full" };
    placed.push({ id: randomUUID(), itemId, formId: null, storage: "BACKPACK", x: spot.x, y: spot.y, rot: spot.rot, qty: n, ...(tier > 1 ? { tier } : {}) });
    left -= n;
  }
  ch.items.push(...placed);
  return { ok: true };
}

export function removeItem(ch: Character, instId: string) {
  ch.items = ch.items.filter((i) => i.id !== instId);
}

/**
 * Переложить предмет: на активное поле формы или в рюкзак, в клетку (x, y) с поворотом.
 * Без координат — в первое свободное место.
 */
export function moveItem(ch: Character, instId: string, to: "ACTIVE" | "BACKPACK", x?: number, y?: number, rot?: number): InvResult {
  const inst = formItems(ch).find((i) => i.id === instId);
  if (!inst) return { ok: false, reason: "No such item" };
  const def = ITEMS[inst.itemId];
  if (to === "ACTIVE" && !isGear(def)) return { ok: false, reason: "Only gear goes on the active grid" };
  const grid = to === "ACTIVE" ? activeGridOf(ch) : BACKPACK_GRID;
  const pool = to === "ACTIVE" ? activeItems(ch) : ch.items.filter((i) => i.storage === "BACKPACK");
  const r = (((rot ?? inst.rot ?? 0) % 4) + 4) % 4;
  let spot: { x: number; y: number; rot: number } | null;
  if (x != null && y != null) {
    if (!canPlace(pool, inst.itemId, x, y, r, grid, inst.id)) return { ok: false, reason: "Doesn't fit here" };
    spot = { x, y, rot: r };
  } else {
    spot = findFreeSpot(pool, inst.itemId, grid, inst.id);
    if (!spot) return { ok: false, reason: to === "ACTIVE" ? "Active grid is full" : "Backpack is full" };
  }
  inst.storage = to;
  inst.formId = to === "ACTIVE" ? ch.activeForm : null;
  inst.x = spot.x;
  inst.y = spot.y;
  inst.rot = spot.rot;
  return { ok: true };
}

// ---------------------------------------------------------------- Ритуал и таланты

export function setSequence(ch: Character, slots: string[]): InvResult {
  const fs = activeForm(ch);
  if (getForm(fs.type).rotation !== "SEQUENCE") return { ok: false, reason: "This form plays a Deck" };
  if (!Array.isArray(slots) || slots.length < 1 || slots.length > SEQUENCE_SLOTS) return { ok: false, reason: `A Sequence holds 1–${SEQUENCE_SLOTS} skills` };
  const pool = skillPool(ch);
  // недоступный (сломанная синергия) скилл ставить можно — он просто будет пропускаться
  if (!slots.every((s) => pool.some((p) => p.id === s && (p.available || p.source === "item")))) return { ok: false, reason: "Skill not learned" };
  fs.sequence = [...slots];
  return { ok: true };
}

export function setDeck(ch: Character, cards: string[]): InvResult {
  const fs = activeForm(ch);
  if (getForm(fs.type).rotation !== "DECK") return { ok: false, reason: "This form plays a Sequence" };
  const def = getForm(fs.type);
  const limit = deckLimit(fs.level);
  const min = talentFlags(def, fs.talents).has("hive") ? 6 : DECK_MIN;
  if (!Array.isArray(cards) || cards.length < min || cards.length > limit) return { ok: false, reason: `A deck holds ${min}–${limit} cards` };
  const count = new Map<string, number>();
  for (const c of cards) count.set(c, (count.get(c) || 0) + 1);
  // Human Memory: копии сверх коллекции — из памяти человека, не больше лимита ветки
  const memory = new Set(memoryCards(ch));
  let memoryUsed = 0;
  for (const [c, n] of count) {
    if (!SKILLS[c]) return { ok: false, reason: "Unknown card" };
    const owned = ch.cards[c] || 0;
    if (n <= owned) continue;
    if (!memory.has(c)) return { ok: false, reason: `Not enough copies: ${SKILLS[c].name}` };
    memoryUsed += n - owned;
  }
  const memLimit = humanMemoryLimit(def, fs.talents);
  if (memoryUsed > memLimit) return { ok: false, reason: `Human Memory: ${memLimit} card(s) max` };
  fs.deck = [...cards];
  return { ok: true };
}

export function learnTalent(ch: Character, id: string): InvResult {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  const node = def.talents.find((t) => t.id === id);
  if (!node) return { ok: false, reason: "No such talent" };
  const st = talentState(node, def, fs.talents, fs.level);
  if (st.state === "maxed") return { ok: false, reason: "Already chosen" };
  if (st.state === "locked") return { ok: false, reason: st.reason ?? "Unavailable" };
  const first = !fs.talents[id];
  fs.talents[id] = (fs.talents[id] || 0) + 1;
  // новый активный скилл — сразу в свободный слот Сиквенса
  if (first && node.skillId && def.rotation === "SEQUENCE" && fs.sequence.length < SEQUENCE_SLOTS) fs.sequence.push(node.skillId);
  return { ok: true };
}

export function resetTalents(ch: Character): InvResult {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  const lost = new Set(def.talents.filter((t) => fs.talents[t.id] && t.skillId).map((t) => t.skillId!));
  fs.talents = {};
  fs.sequence = fs.sequence.filter((s) => !lost.has(s));
  if (!fs.sequence.length && def.rotation === "SEQUENCE") fs.sequence = [...def.starterSkills];
  return { ok: true };
}

/** Слить предмет from в такой же into: ранг +1, from исчезает */
export function mergeItems(ch: Character, from: string, into: string): InvResult {
  const pool = formItems(ch);
  const a = pool.find((i) => i.id === from);
  const b = pool.find((i) => i.id === into);
  if (!a || !b) return { ok: false, reason: "No such item" };
  if (!canMerge(a, b)) return { ok: false, reason: tierOf(b) >= MAX_TIER ? "Already max tier" : "Only identical items of the same tier merge" };
  b.tier = tierOf(b) + 1;
  removeItem(ch, a.id);
  return { ok: true };
}

/** Формы, которые можно открыть ритуалом (трофей есть в инвентаре, формы ещё нет) */
export function ritualForms(ch: Character): FormType[] {
  const out: FormType[] = [];
  for (const def of Object.values(FORMS)) {
    if (!def.unlockItem || ch.forms[def.id]) continue;
    if (ch.items.some((i) => i.itemId === def.unlockItem && i.storage !== "ACCOUNT_STASH")) out.push(def.id);
  }
  return out;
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
    ups.push(fs.level);
    // новые скиллы уровня: в Сиквенс (пока не превышен мягкий лимит) или картой в коллекцию и колоду
    for (const id of unlocksAt(def, fs.level)) {
      if (def.rotation === "SEQUENCE") {
        if (!fs.sequence.includes(id) && fs.sequence.length < SEQ_SOFT_CAP) fs.sequence.push(id);
      } else {
        ch.cards[id] = (ch.cards[id] || 0) + 1;
        if (fs.deck.length < deckLimit(fs.level)) fs.deck.push(id);
      }
    }
  }
  if (fs.level >= def.maxLevel) fs.exp = 0;
  return ups;
}

export function viewOf(ch: Character): CharacterView {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  const grid = gridOf(ch);
  return {
    userId: ch.userId,
    name: ch.name,
    gender: ch.gender,
    gold: ch.gold,
    forms: (Object.values(ch.forms) as FormState[]).map((f) => ({ type: f.type, name: getForm(f.type).name, level: f.level })),
    form: {
      type: fs.type,
      name: def.name,
      mode: def.rotation,
      level: fs.level,
      exp: fs.exp,
      expNext: expToNext(fs.level),
      stats: statsOf(ch, grid),
      talentPoints: freePoints(getForm(fs.type), fs.level, fs.talents),
      talents: fs.talents,
      sequence: fs.sequence,
      skillPool: skillPool(ch, grid),
      deck: fs.deck,
      deckLimit: deckLimit(fs.level),
      deckMin: talentFlags(def, fs.talents).has("hive") ? 6 : DECK_MIN,
      memory: def.rotation === "DECK" ? memoryCards(ch) : [],
      memoryLimit: humanMemoryLimit(def, fs.talents),
      gridSize: activeGridSize(fs.level),
      canCastWhileMoving: !!def.canCastWhileMoving,
    },
    items: formItems(ch),
    weight: weightOf(ch),
    autoAttack: ch.autoAttack,
    cards: { ...ch.cards },
    ritualForms: ritualForms(ch),
    quests: ch.quests,
  };
}
