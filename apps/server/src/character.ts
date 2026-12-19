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
  learnedSkills,
  talentsValid,
  emptySkillMod,
  type SkillModTotal,
  SKILLS,
  STARTER_CLASSES,
  talentState,
  talentStatBlocks,
  talentSkillMods,
  talentFlags,
  picksInBranch,
  humanMemoryLimit,
  type FormDef,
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
  /** уровень прошлой профессии на момент смены (для очков её дерева) */
  legacyLevels?: Partial<Record<FormType, number>>;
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
    legacyLevels: {},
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
  for (const id of learnedSkills(oldDef, old.talents)) if (!ch.legacy.includes(id)) ch.legacy.push(id);
  ch.legacyTalents[from] = { ...old.talents };
  (ch.legacyLevels ??= {})[from] = old.level;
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
export function allSkillMods(ch: Character): Record<string, SkillModTotal> {
  const out: Record<string, SkillModTotal> = {};
  for (const t of activeTalentSets(ch)) {
    for (const [id, m] of Object.entries(talentSkillMods(t.form, t.learned))) {
      const cur = (out[id] ??= emptySkillMod());
      cur.dmgPct += m.dmgPct;
      cur.delayPct += m.delayPct;
      cur.manaPct += m.manaPct;
      cur.radiusPct += m.radiusPct;
      cur.ops.push(...m.ops);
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
    for (const id of learnedSkills(d, st.talents)) ids.add(id);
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
  // скиллы есть только через таланты: изученные — доступны, остальные показаны серыми
  const known = new Set(learnedSkills(def, fs.talents));
  const out: SkillPoolEntry[] = [];
  for (const t of def.talents) if (t.skillId && !out.some((o) => o.id === t.skillId)) out.push({ id: t.skillId, source: t.granted ? "base" : "talent", available: known.has(t.skillId) });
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
  if (st.state === "maxed") return { ok: false, reason: "Already learned" };
  if (st.state !== "available") return { ok: false, reason: st.reason ?? "Unavailable" };
  const first = !fs.talents[id];
  fs.talents[id] = (fs.talents[id] || 0) + 1;
  if (first && node.skillId) grantTalentSkill(ch, fs, def, node.skillId, node.copies ?? 1);
  return { ok: true };
}

/** новый скилл из таланта — сразу в Сиквенс (пока не превышен мягкий лимит) или картами в коллекцию и колоду */
function grantTalentSkill(ch: Character, fs: FormState, def: FormDef, skillId: string, copies: number) {
  if (def.rotation === "SEQUENCE") {
    if (!fs.sequence.includes(skillId) && fs.sequence.length < SEQ_SOFT_CAP) fs.sequence.push(skillId);
    return;
  }
  ch.cards[skillId] = (ch.cards[skillId] || 0) + copies;
  for (let i = 0; i < copies && fs.deck.length < deckLimit(fs.level); i++) fs.deck.push(skillId);
}

export function resetTalents(ch: Character): InvResult {
  const fs = activeForm(ch);
  const def = getForm(fs.type);
  const lostNodes = def.talents.filter((t) => fs.talents[t.id] && !t.granted && t.skillId);
  const keep = new Set(learnedSkills(def, {}));
  fs.talents = {};
  if (def.rotation === "SEQUENCE") {
    const lost = new Set(lostNodes.map((t) => t.skillId!).filter((s) => !keep.has(s)));
    fs.sequence = fs.sequence.filter((s) => !lost.has(s));
    if (!fs.sequence.length) fs.sequence = [...def.starterSkills];
  } else {
    // карты из талантов уходят из коллекции и колоды
    for (const t of lostNodes) {
      const id = t.skillId!;
      ch.cards[id] = Math.max(0, (ch.cards[id] || 0) - (t.copies ?? 1));
      if (!ch.cards[id]) delete ch.cards[id];
      let extra = fs.deck.filter((c) => c === id).length - (ch.cards[id] || 0);
      fs.deck = fs.deck.filter((c) => c !== id || extra-- <= 0);
    }
    if (fs.deck.length < DECK_MIN) fs.deck = [...def.starterSkills];
  }
  return { ok: true };
}

/** Скиллы наследия = скиллы, изученные в деревьях прошлых профессий */
function recomputeLegacy(ch: Character) {
  const ids = new Set<string>();
  for (const [f, learned] of Object.entries(ch.legacyTalents ?? {})) if (learned) for (const id of learnedSkills(getForm(f as FormType), learned)) ids.add(id);
  ch.legacy = [...ids];
}

/** Прошлые профессии с уровнем и деревом */
export function ancestorsOf(ch: Character): { type: FormType; level: number; talents: Record<string, number> }[] {
  return (Object.keys(ch.legacyTalents ?? {}) as FormType[]).map((type) => ({ type, level: ch.legacyLevels?.[type] ?? getForm(type).maxLevel, talents: ch.legacyTalents[type] ?? {} }));
}

/**
 * Заменить набор талантов формы целиком: черновик из окна талантов (текущая форма)
 * или перераспределение прошлой профессии. Скиллы, которых больше нет, уходят из Сиквенса и Колоды.
 */
export function applyTalents(ch: Character, form: FormType, learned: Record<string, number>): InvResult {
  if (!learned || typeof learned !== "object") return { ok: false, reason: "Bad talents" };
  const def = getForm(form);
  if (!def) return { ok: false, reason: "Unknown form" };
  const clean: Record<string, number> = {};
  for (const [id, r] of Object.entries(learned)) {
    const n = def.talents.find((t) => t.id === id);
    if (n && !n.granted && r > 0) clean[id] = Math.min(n.maxRank, Math.floor(r));
  }
  const fs = ch.forms[form];
  const isAncestor = !fs && ch.legacyTalents?.[form] != null;
  if (!fs && !isAncestor) return { ok: false, reason: "Form not unlocked" };
  const level = fs ? fs.level : (ch.legacyLevels?.[form] ?? def.maxLevel);
  if (!talentsValid(def, level, clean)) return { ok: false, reason: "These talents don't fit the tree" };

  if (isAncestor) {
    ch.legacyTalents[form] = clean;
    recomputeLegacy(ch);
    // скиллы наследия, которых больше нет, — из Сиквенса активной профессии
    const cur = activeForm(ch);
    const known = new Set([...ch.legacy, ...learnedSkills(getForm(cur.type), cur.talents)]);
    if (getForm(cur.type).rotation === "SEQUENCE") cur.sequence = cur.sequence.filter((s) => known.has(s) || !isTalentSkill(s));
    return { ok: true };
  }

  // текущая или другая открытая форма: сначала снять всё, потом выдать заново (карты и слоты)
  const was = ch.activeForm;
  ch.activeForm = form;
  const before = new Set(learnedSkills(def, fs!.talents));
  const seqBefore = [...fs!.sequence];
  resetTalents(ch);
  for (const t of def.talents) {
    if (!clean[t.id]) continue;
    fs!.talents[t.id] = clean[t.id];
    if (t.skillId) {
      if (def.rotation === "SEQUENCE") continue;
      grantTalentSkill(ch, fs!, def, t.skillId, t.copies ?? 1);
    }
  }
  if (def.rotation === "SEQUENCE") {
    // порядок игрока сохраняется; новые скиллы — в конец, пока не превышен мягкий лимит
    const after = new Set(learnedSkills(def, fs!.talents));
    const keep = seqBefore.filter((s) => after.has(s) || !before.has(s));
    for (const id of after) if (!before.has(id) && !keep.includes(id) && keep.length < SEQ_SOFT_CAP) keep.push(id);
    fs!.sequence = keep.length ? keep : [...def.starterSkills];
  }
  ch.activeForm = was;
  return { ok: true };
}

/** скилл выдаётся каким-нибудь деревом талантов (а не предметом) */
function isTalentSkill(id: string): boolean {
  return Object.values(FORMS).some((f) => f.talents.some((t) => t.skillId === id));
}

/** Старые сохранения после смены деревьев: неверный набор талантов сбрасывается */
export function sanitizeTalents(ch: Character) {
  for (const fs of Object.values(ch.forms) as FormState[]) {
    const def = getForm(fs.type);
    if (talentsValid(def, fs.level, fs.talents)) continue;
    const was = ch.activeForm;
    ch.activeForm = fs.type;
    resetTalents(ch);
    ch.activeForm = was;
  }
  let legacyChanged = false;
  for (const a of ancestorsOf(ch)) {
    if (talentsValid(getForm(a.type), a.level, a.talents)) continue;
    ch.legacyTalents[a.type] = {};
    legacyChanged = true;
  }
  if (legacyChanged) recomputeLegacy(ch);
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
    forms: (Object.values(ch.forms) as FormState[]).map((f) => ({ type: f.type, name: getForm(f.type).name, level: f.level, talents: f.talents })),
    ancestors: ancestorsOf(ch).map((a) => ({ ...a, name: getForm(a.type).name })),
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
