// ---------- Базовые перечисления ----------
export type StatKey = "str" | "agi" | "int";
export type Stats3 = Record<StatKey, number>;
export const STAT_KEYS: StatKey[] = ["str", "agi", "int"];

export type Gender = "MALE" | "FEMALE";
export type FormType = "HUMAN_BASE" | "GUARDIAN" | "ADEPT" | "SATYR_FORM" | "SKELETON_FORM";
/** Ветка развития: HUMAN — основной персонаж и его профессии, ENTITY — сущности (сатир и т.д.) */
export type FormBranch = "HUMAN" | "ENTITY";
export type RotationMode = "SEQUENCE" | "DECK";

export type ItemCategory =
  | "WEAPON"
  | "OFFHAND"
  | "ARMOR"
  | "HELMET"
  | "SHOULDERS"
  | "BOOTS"
  | "ARTIFACT"
  | "CONSUMABLE"
  | "MATERIAL"
  | "TRANSFORMATION_ITEM";

export type EquipSlot =
  | "WEAPON"
  | "OFFHAND"
  | "HELMET"
  | "ARMOR"
  | "SHOULDERS"
  | "BOOTS"
  | "ARTIFACT_1"
  | "ARTIFACT_2"
  | "ARTIFACT_3";

export const EQUIP_SLOTS: EquipSlot[] = [
  "WEAPON",
  "OFFHAND",
  "HELMET",
  "ARMOR",
  "SHOULDERS",
  "BOOTS",
  "ARTIFACT_1",
  "ARTIFACT_2",
  "ARTIFACT_3",
];

export type StorageType = "EQUIPPED" | "BACKPACK" | "ACCOUNT_STASH";
export type Rarity = "common" | "uncommon" | "rare" | "epic";

// ---------- Предметы ----------
export interface ItemStats {
  atk?: number;
  def?: number;
  hp?: number;
  mp?: number;
  /** проценты */
  crit?: number;
  /** проценты */
  atkSpeed?: number;
  /** проценты */
  moveSpeed?: number;
  /** проценты, пассивное уклонение (механика зарезервирована) */
  dodge?: number;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity?: Rarity;
  /** Для оружия: одноручное / двуручное */
  hands?: "ONE_HAND" | "TWO_HAND";
  /** Можно надеть в OFFHAND (второе оружие в будущем) */
  offhandAllowed?: boolean;
  gridW: number;
  gridH: number;
  weight: number;
  stackSize?: number;
  stats?: ItemStats;
  weapon?: { range: number; interval: number; school?: "phys" | "magic" };
  use?: { heal?: number; mana?: number; /** поглощение: открывает и сразу принимает форму */ transform?: FormType };
  price?: number;
  /** null/undefined — доступно всем формам */
  allowedForms?: FormType[] | null;
  model?: string;
  /** значок в интерфейсе (эмодзи; позже — id иконки) */
  icon?: string;
  /** модель предмета, лежащего на земле (props.glb); по умолчанию — model */
  dropModel?: string;
  color?: string;
}

export interface ItemInstance {
  id: string;
  itemId: string;
  /** К какой форме привязан предмет; null — общий сундук аккаунта */
  formId: FormType | null;
  storage: StorageType;
  slot?: EquipSlot | null;
  x?: number | null;
  y?: number | null;
  qty: number;
}

// ---------- Умения ----------
export type SkillEffect =
  | { type: "damage"; power: number; school?: "phys" | "magic" }
  | { type: "dot"; power: number; ticks: number; intervalMs: number; school?: "phys" | "magic" }
  | { type: "buff"; stat: "atk" | "def" | "atkSpeed"; pct: number; durationMs: number }
  | { type: "heal"; pctMaxHp: number }
  | { type: "stun"; durationMs: number };

export interface SkillDef {
  id: string;
  name: string;
  description: string;
  icon?: string;
  target: "enemy" | "self";
  /** Дальность; "weapon" или не указано — дальность оружия */
  range?: number | "weapon";
  /** Если задан — эффект по площади (вокруг цели, либо вокруг героя при target=self) */
  radius?: number;
  cooldownMs: number;
  manaCost: number;
  effects: SkillEffect[];
  color?: string;
}

// ---------- Формы / профессии ----------
export interface FormDef {
  id: FormType;
  name: string;
  branch: FormBranch;
  /** Родитель в дереве профессий (для HUMAN) */
  parent?: FormType | null;
  /** Требуемый уровень родителя для открытия */
  requiredParentLevel?: number;
  /** Предмет, открывающий форму (для сущностей) */
  unlockItem?: string | null;
  rotation: RotationMode;
  baseStats: Stats3;
  statsPerLevel: Stats3;
  statPointsPerLevel: number;
  maxLevel: number;
  skills: string[];
  /** Сиквенс по умолчанию или стартовая колода */
  defaultRotation: string[];
  /** Стартовые предметы, которые надеваются при открытии формы */
  starterItems?: string[];
  /** id 3D-модели; для HUMAN-ветки можно задать по полу */
  model: string;
  modelFemale?: string;
  color: string;
}

// ---------- Мобы ----------
export type MobAbility =
  | {
      id: string;
      type: "aoe_telegraph";
      name: string;
      radius: number;
      windupMs: number;
      cooldownMs: number;
      damageMult: number;
      /** где центр: под мобом или под его целью */
      at: "self" | "target";
      hpBelowPct?: number;
    }
  | {
      id: string;
      type: "summon";
      name: string;
      mobId: string;
      count: number;
      cooldownMs: number;
      hpBelowPct?: number;
    };

export interface MobDef {
  id: string;
  name: string;
  /** id 3D-модели (apps/client/public/assets/models/characters/<model>.glb) */
  model: string;
  /** проп в правой/левой руке (props.glb) */
  weapon?: string;
  offhand?: string;
  /** оттенок модели, например для босса */
  tint?: string;
  /** дальний бой: визуальный снаряд */
  ranged?: boolean;
  color: string;
  scale: number;
  baseLevel: number;
  hp: number;
  hpPerLevel: number;
  atk: number;
  atkPerLevel: number;
  def: number;
  defPerLevel: number;
  attackRange: number;
  attackIntervalMs: number;
  moveSpeed: number;
  aggroRadius: number;
  leashRadius: number;
  exp: number;
  expPerLevel: number;
  lootTable: string;
  boss?: boolean;
  elite?: boolean;
  abilities?: MobAbility[];
}

export interface LootEntry {
  item: string;
  chance: number;
  qty?: [number, number];
}

export interface LootTable {
  gold: [number, number];
  goldChance?: number;
  drops: LootEntry[];
}

// ---------- Зоны ----------
export interface Vec2 {
  x: number;
  z: number;
}

export interface Circle {
  x: number;
  z: number;
  r: number;
}

export type InteractableType = "portal" | "dungeon_entrance" | "merchant" | "stash" | "altar" | "campfire";

export interface Interactable {
  id: string;
  type: InteractableType;
  name: string;
  /** Подпись кнопки */
  action: string;
  x: number;
  z: number;
  radius: number;
  targetZone?: string;
  targetSpawn?: string;
  shop?: string[];
}

export interface MobSpawn {
  mobId: string;
  x: number;
  z: number;
  count: number;
  radius: number;
  level?: [number, number];
  /** null — не возрождается */
  respawnMs: number | null;
}

export interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rot?: number;
  color: string;
  roof?: string;
}

export interface ForestPath {
  points: [number, number][];
  width: number;
}

export interface ForestDef {
  /** шаг сетки посадки */
  spacing: number;
  /** случайный сдвиг от узла сетки, доля шага */
  jitter: number;
  /** сажать деревья не дальше этой дистанции от проходимой области (глубже — «массив», не рисуем) */
  edgeDepth: number;
  minScale: number;
  maxScale: number;
  paths: ForestPath[];
}

export interface CameraZone {
  x: number;
  z: number;
  radius: number;
  distance: number;
  pitchDeg: number;
}

export interface ZoneDef {
  id: string;
  name: string;
  safe: boolean;
  instanced?: boolean;
  width: number;
  depth: number;
  ground: string;
  groundAlt?: string;
  fog?: { color: string; near: number; far: number };
  sky: string;
  ambient: number;
  sun: number;
  spawnPoints: Record<string, Vec2>;
  checkpoint: Vec2;
  interactables: Interactable[];
  mobSpawns: MobSpawn[];
  buildings?: Building[];
  obstacles?: Circle[];
  props: {
    seed: number;
    trees: number;
    rocks: number;
    mushrooms: number;
    borderTrees?: number;
    borderKind?: "tree" | "rock";
    clearings?: Circle[];
    /** Лес в стиле WC3: сплошные стены деревьев, в которых прорезаны тропы и поляны */
    forest?: ForestDef;
    /** Набор декора: лес (кусты, трава, мёртвые деревья), деревня (лиственные деревья), склеп (плитка, стены, колонны, факелы) */
    theme?: "forest" | "village" | "crypt";
  };
  cameraZones?: CameraZone[];
  expRules?: { softCapLevel: number; reducedMult: number };
}

// ---------- Производные характеристики ----------
export interface DerivedStats {
  str: number;
  agi: number;
  int: number;
  maxHp: number;
  maxMp: number;
  atk: number;
  spell: number;
  def: number;
  crit: number;
  dodge: number;
  attackIntervalMs: number;
  range: number;
  school: "phys" | "magic";
  moveSpeed: number;
  maxWeight: number;
  hpRegen: number;
  mpRegen: number;
}
