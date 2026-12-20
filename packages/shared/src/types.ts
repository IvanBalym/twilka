// ---------- Базовые перечисления ----------
export type StatKey = "str" | "agi" | "int";
export type Stats3 = Record<StatKey, number>;
export const STAT_KEYS: StatKey[] = ["str", "agi", "int"];

export type Gender = "MALE" | "FEMALE";
/**
 * Человек — стартовая форма основного героя (первая профессия); на 10 уровне квестом наставника
 * он становится Стражем (воин) или Адептом (маг) — ветка профессий, выбор один.
 * Отрекшийся — скрытая форма-сущность на Колоде.
 */
export type FormType = "ROUGHNECK" | "BREAKER" | "DISTILLER" | "SLOUGHED";
/** С чего начинается герой */
export const STARTER_CLASSES: FormType[] = ["ROUGHNECK"];
/** Дерево профессий основного героя: из какой формы в какие можно перейти */
export const PROFESSION_TREE: Partial<Record<FormType, FormType[]>> = { ROUGHNECK: ["BREAKER", "DISTILLER"] };
export type FormBranch = "HUMAN" | "ENTITY";
export type RotationMode = "SEQUENCE" | "DECK";

// ---------- Характеристики ----------
/**
 * Все статы героя — одна плоская таблица чисел. Предметы, таланты, сеты и баффы
 * дают куски этой таблицы, итог считает computeStats (formulas.ts).
 * Проценты хранятся долями: 0.1 = 10%.
 */
export type StatId =
  // атрибуты: Сила → урон (AD) и HP, Ловкость → скорость (Haste) и крит, Интеллект → магия (AP) и мана
  | "str" | "agi" | "int"
  | "hp" | "mp" | "ad" | "ap" | "armor"
  /** скорость тика: задержка скилла делится на (1 + haste) */
  | "haste"
  | "moveSpeed" | "crit" | "critDmg" | "dodge" | "hpRegen" | "mpRegen"
  | "lifesteal" | "poisonChance"
  /** потеря HP в секунду в бою (проклятия) */
  | "combatDrain"
  // процентные модификаторы итоговых значений
  | "hpPct" | "mpPct" | "adPct" | "apPct" | "moveSpeedPct"
  | "manaCostPct"
  /** задержка негативных карт */
  | "negDelayPct"
  /** урон по целям под SLOW или POISON */
  | "dmgVsSlowedPct"
  /** скорость бега в бою */
  | "combatMoveSpeedPct"
  // триггеры (значение — сила эффекта)
  /** каждый 3-й скилл ускоряет следующий тик на эту долю */
  | "rhythm"
  /** при перетасовке колоды: лечение (доля HP) и Haste на 3 с */
  | "shuffleHealPct" | "shuffleHaste"
  /** после каждого полного цикла Сиквенса / руки Колоды: лечение (доля HP) */
  | "cycleHealPct";
export type StatBlock = Partial<Record<StatId, number>>;

/** Итоговые статы, по которым идёт бой */
export interface FinalStats {
  str: number;
  agi: number;
  int: number;
  maxHp: number;
  maxMp: number;
  ad: number;
  ap: number;
  armor: number;
  haste: number;
  moveSpeed: number;
  crit: number;
  critDmg: number;
  dodge: number;
  hpRegen: number;
  mpRegen: number;
  lifesteal: number;
  poisonChance: number;
  combatDrain: number;
  manaCostPct: number;
  negDelayPct: number;
  dmgVsSlowedPct: number;
  combatMoveSpeedPct: number;
  rhythm: number;
  shuffleHealPct: number;
  shuffleHaste: number;
  cycleHealPct: number;
  maxWeight: number;
}

// ---------- Предметы ----------
export type ItemTag = "WEAPON" | "ARMOR" | "METAL" | "FIRE" | "POISON" | "BONE" | "RUNE" | "MAGIC" | "ALCHEMY" | "CURSED" | "TROPHY" | "NATURE";
export type ItemCategory = "GEAR" | "CONSUMABLE" | "MATERIAL";
export type Rarity = "common" | "uncommon" | "rare" | "legendary";

/** Звёзды синергии: клетки рядом с предметом, где должен лежать предмет с нужным тегом */
export interface SynergyRule {
  /** координаты звёзд относительно левого верхнего угла формы (до поворота) */
  offsets: { dx: number; dy: number }[];
  /** достаточно любого тега из списка */
  requiredTags: ItemTag[];
  /**
   * any — хватит одной заполненной звезды (по умолчанию);
   * all — нужны все звёзды;
   * each — бонус умножается на число разных соседей-предметов
   */
  mode?: "any" | "all" | "each";
  bonusStats?: StatBlock;
  /** снять негативные статы предмета, пока синергия активна */
  removeNegativeStats?: boolean;
  /** скилл, доступный для Сиквенса, пока синергия активна */
  grantsSkillId?: string;
  /** соседи-предметы по звёздам получают +доля к своим AD/AP */
  boostNeighborsPct?: number;
  /** подсказка игроку */
  text: string;
}

export interface VisualOverride {
  /** проп из props.glb в правую руку */
  weaponModel?: string;
  attackAnimOverride?: string;
  vfxAuraId?: string;
  attachment?: string;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity?: Rarity;
  /** форма: строки клеток, 1 — занято. [[1],[1]] — 1×2 вертикально */
  shape: number[][];
  tags?: ItemTag[];
  stats?: StatBlock;
  negativeStats?: StatBlock;
  synergy?: SynergyRule[];
  visualOverride?: VisualOverride;
  /** уровень улучшения (слияние — позже) */
  tier?: 1 | 2 | 3;
  weight: number;
  stackSize?: number;
  use?: { heal?: number; mana?: number };
  /** особая роль: ритуал у Алтаря открывает форму */
  unlocksForm?: FormType;
  price?: number;
  /** проп в руке, если это первое оружие на активном поле */
  model?: string;
  icon?: string;
  /** модель предмета на земле (props.glb); по умолчанию — model */
  dropModel?: string;
  color?: string;
  description?: string;
}

/** ACTIVE — активное поле формы (даёт статы), BACKPACK — общий рюкзак, ACCOUNT_STASH — сундук в лагере */
export type StorageType = "ACTIVE" | "BACKPACK" | "ACCOUNT_STASH";

export interface ItemInstance {
  id: string;
  itemId: string;
  /** для ACTIVE — форма-владелец; для рюкзака и сундука — null */
  formId: FormType | null;
  storage: StorageType;
  x?: number | null;
  y?: number | null;
  /** поворот: 0..3 (×90° по часовой) */
  rot?: number;
  qty: number;
  /** ранг улучшения 1..3: два одинаковых предмета одного ранга сливаются в следующий */
  tier?: number;
}

// ---------- Умения ----------
export type StatusId = "BLEED" | "POISON" | "SLOW" | "MARK" | "STUN" | "BURN" | "CHILL" | "FREEZE" | "ACID" | "OILED";

/** Стихии: статус на цели + поверхность на земле (docs/COMBAT.md §4) */
export type Element = "Fire" | "Ice" | "Acid" | "Poison" | "Seep";
/** Теги скилла: форма + стихия. Модификаторы цепляются к тегам, а не к конкретным скиллам */
export type SkillTag = "Strike" | "Throw" | "Spell" | "Self" | Element;
/** action — делает сам; modifier — правит следующий подходящий action; primer — action + мод на следующий */
export type SkillKind = "action" | "modifier" | "primer";

/** Правка, которую модификатор вносит в следующий подходящий action */
export type ModOp =
  /** несколько снарядов: основная цель + ближайшие враги рядом с ней (поверхности — под каждым) */
  | { type: "projectiles"; count: number }
  /** повтор action на pct силы */
  | { type: "repeat"; pct: number }
  /** одиночный урон бьёт по площади вокруг цели */
  | { type: "area"; radius: number }
  /** множитель урона: +pct */
  | { type: "dmgPct"; pct: number }
  /** добавить статус всем задетым */
  | { type: "addStatus"; status: StatusId; durationMs: number; stacks?: number }
  /** добавить тег (например, стихию — удар становится огненным) */
  | { type: "addTag"; tag: SkillTag }
  /** взять стихию поверхности под целью */
  | { type: "dipSurface" }
  /** action оставляет поверхность своей стихии под каждой целью */
  | { type: "leaveSurface"; radius: number; durationMs: number };

export interface ModSpec {
  /** к каким тегам цепляется; пусто — к любому action */
  appliesTo?: SkillTag[];
  mods: ModOp[];
}

export type SkillEffect =
  /** урон: доли AD и AP; ifStatus — другой множитель, если на цели статус */
  | {
      type: "damage";
      ad?: number;
      ap?: number;
      /** по площади вокруг цели (или себя для target=self / around=self) */
      radius?: number;
      around?: "self" | "target";
      /** несколько снарядов (иглы) — урон делится, статусы на каждый */
      hits?: number;
      ifStatus?: { status: StatusId; ad?: number; ap?: number; consume?: boolean; radius?: number };
      /** добивание: по цели ниже belowPct HP урон ×mult */
      execute?: { belowPct: number; mult: number };
    }
  | { type: "status"; status: StatusId; durationMs: number; stacks?: number; maxStacks?: number; pct?: number; radius?: number; around?: "self" | "target" }
  /** взорвать стаки яда: урон за стак + доля за каждый метр до цели */
  | { type: "detonate"; status: "POISON"; perStackAd?: number; perStackAp?: number; perMeterPct?: number }
  /** доля ТЕКУЩЕГО HP (отрицательная — урон по себе) */
  | { type: "selfHpPct"; pct: number }
  | { type: "selfHp"; value: number }
  | { type: "selfBuff"; stat: StatId; value: number; durationMs: number }
  | { type: "cleanseSelf" }
  | { type: "burnNextNegative" }
  | { type: "dash"; distance: number }
  | { type: "puddle"; radius: number; durationMs: number; stacks: number }
  /** поверхность стихии на земле: под целью (по умолчанию) или под собой */
  | { type: "surface"; element: Element; radius: number; durationMs: number; at?: "target" | "self" }
  /** враги в радиусе переключаются на героя */
  | { type: "taunt"; radius: number }
  /** запустить реакции на цели: за каждый стихийный статус урон (AD+AP)×perStatus, статусы снимаются */
  | { type: "catalyze"; perStatus: number }
  /** втянуть поверхности вокруг: мана и HP за каждую */
  | { type: "siphon"; radius: number; manaPer: number; healPer?: number }
  | { type: "resetNextDelay" };

export interface SkillDef {
  id: string;
  /** по умолчанию action */
  kind?: SkillKind;
  tags?: SkillTag[];
  /** modifier: что и к чему применяется */
  modifier?: ModSpec;
  /** primer: мод, который остаётся на следующий скилл после каста */
  primes?: ModSpec;
  /**
   * Комбо: если предыдущий action (модификаторы не в счёт) был с одним из тегов after
   * и прошло не больше COMBO_WINDOW_MS — к этому скиллу применяются mods.
   */
  combo?: { after: SkillTag[]; mods: ModOp[] };
  name: string;
  description: string;
  icon?: string;
  target: "enemy" | "self";
  range?: number;
  /** пауза после применения до следующего скилла очереди (до Haste) */
  delayMs: number;
  cooldownMs?: number;
  manaCost: number;
  /** негативная карта — багровая рамка, ускоряется талантом «Усмирение скверны» */
  negative?: boolean;
  /** не ждать (мана, дальность, КД), а пропустить слот */
  skipIfUnavailable?: boolean;
  /** визуальный эффект */
  vfx?: "swing" | "bolt" | "needles" | "smoke" | "nova" | "dash" | "bash" | "buff";
  effects: SkillEffect[];
  color?: string;
}

// ---------- Таланты ----------
/** Модификатор скилла от таланта (за ранг): урон, задержка, стоимость маны — доли */
export interface SkillMod {
  dmgPct?: number;
  delayPct?: number;
  manaPct?: number;
  /** радиус площади и поверхностей скилла */
  radiusPct?: number;
  /** постоянные правки скилла (как от модификатора, но всегда): поверхность, площадь, статус… */
  ops?: ModOp[];
}

/**
 * Узел дерева талантов (docs/COMBAT.md §18). Колонка = ветка, row = глубина в ветке.
 * Узел берётся за 1 очко, когда достигнут level и изучены все узлы из requires.
 * Активный узел (skillId) — сам скилл: без таланта скилла у героя нет.
 */
export interface TalentNode {
  id: string;
  /** иконка узла (эмодзи); активный узел берёт иконку скилла */
  icon?: string;
  name: string;
  description: string;
  type: "active" | "passive";
  /** ветка (колонка) и глубина (строка) */
  col: number;
  row: number;
  /** уровень формы, с которого узел доступен */
  level: number;
  /** сколько раз можно вложить очко */
  maxRank: number;
  /** узлы, которые нужно изучить раньше */
  requires?: string[];
  /** выдан сразу и бесплатно (корень первой ветки — стартовый скилл) */
  granted?: boolean;
  /** из узлов одной группы берётся только один (капстоуны) */
  group?: string;
  /** активный узел открывает скилл (Сиквенс) или карту (Колода) */
  skillId?: string;
  /** сколько копий карты даёт узел (Колода), по умолчанию 1 */
  copies?: number;
  /** ±слоты Human Memory (только скрытые формы) */
  memory?: number;
  /** статы за каждый ранг */
  stats?: StatBlock;
  /** модификаторы скиллов за каждый ранг */
  skillMods?: Record<string, SkillMod>;
  /** особые механики узла (docs/COMBAT.md §16): обрабатываются сервером по имени */
  flags?: TalentFlag[];
}

export type TalentFlag =
  // Roughneck
  | "stun_long" | "flash_big" | "cheat_death"
  // Breaker
  | "bleed_stacks" | "crush_bleed" | "hold_heals" | "axe_ricochet" | "reflect" | "bleed_heals" | "cleave_knock"
  // Distiller
  | "burn_stacks" | "freeze_at2" | "acid_long" | "frost_ice" | "poison_spread" | "spell_vs_burn" | "spell_shatter" | "acid_poison_slow" | "wellfire" | "hoarfrost" | "poison_cap8"
  // Sloughed
  | "foresight" | "hive" | "negatives_attack" | "memory_entity";

export interface TalentBranch {
  name: string;
  icon: string;
}

// ---------- Формы ----------
export interface FormDef {
  id: FormType;
  name: string;
  /** короткое описание для выбора класса */
  description?: string;
  branch: FormBranch;
  /** предмет, открывающий форму ритуалом у Алтаря */
  unlockItem?: string | null;
  rotation: RotationMode;
  /** статы на 1-м уровне (атрибуты и прибавки к HP/AD/… до пересчёта) */
  baseStats: StatBlock;
  statsPerLevel: StatBlock;
  maxLevel: number;
  /** очко таланта каждые N уровней, начиная со 2-го (по умолчанию 1 — каждый уровень) */
  pointsEvery?: number;
  /** стартовый Сиквенс / стартовая колода (скиллы корневых узлов granted) */
  starterSkills: string[];
  /** названия веток дерева (по колонкам) */
  branches: TalentBranch[];
  talents: TalentNode[];
  /** каст на бегу без замедления */
  canCastWhileMoving?: boolean;
  /** проп в руке, если на активном поле нет оружия; "builtin" — оружие уже в модели */
  defaultWeapon?: string;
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

export type InteractableType = "portal" | "dungeon_entrance" | "merchant" | "stash" | "altar" | "campfire" | "npc";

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
  /** NPC: модель персонажа (characters/*.glb) */
  model?: string;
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
  /** built by the world builder: world/instances/<world> → public/worlds/<world> (the legacy room fields are ignored) */
  world?: string;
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

/** @deprecated оставлено для совместимости старого кода — используйте FinalStats */
export type DerivedStats = FinalStats;
