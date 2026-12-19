export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;
export const INPUT_RATE_HZ = 15;
export const MAX_PLAYERS_PER_ROOM = 8;

// ---- шарды, видимость, группы ----
/** игроков в одном канале открытого мира (деревня — общий хаб канала) */
export const WORLD_CHANNEL_CAP = 30;
/** игроков в инстансе подземелья */
export const INSTANCE_CAP = 4;
/** радиус видимости: что дальше — не попадает в снапшот клиента */
export const AOI_RADIUS = 42;
/** мобы без игроков в этом радиусе «спят»: не думают, преследование сбрасывается */
export const MOB_WAKE_RADIUS = 50;
/** множитель HP мобов инстанса по числу игроков (1..4) */
export const INSTANCE_HP_SCALE = [1, 1.8, 2.5, 3.2];
/** опыт за убийство получают члены группы в этом радиусе */
export const PARTY_SHARE_RADIUS = 40;
export const PARTY_MAX = 4;
export const PARTY_INVITE_TTL_MS = 30000;

export const BACKPACK_W = 6;
export const BACKPACK_H = 6;

// ---- боевой тик ----
/** нижний предел задержки между скиллами при любом Haste */
export const HASTE_MIN_DELAY_MS = 350;
/** скиллов в Сиквенсе / карт в руке Колоды */
/** жёсткий предел длины Сиквенса (мягкий — SEQ_SOFT_CAP) */
export const SEQUENCE_SLOTS = 16;
/** окно комбо: следующий action должен случиться не позже, чем через столько мс после предыдущего */
export const COMBO_WINDOW_MS = 4000;
export const HAND_SIZE = 4;
export const DECK_MIN = 8;
export const DECK_MAX = 16;
/** лимит колоды по уровню формы: 8 на старте, +1 каждые 5 уровней (docs/COMBAT.md §10) */
export function deckLimit(level: number) {
  return Math.min(DECK_MAX, DECK_MIN + Math.floor(level / 5));
}
/** размер активного поля по уровню формы: 4×4 → 5×5 (5 ур.) → 6×6 (10 ур.) */
export function activeGridSize(level: number) {
  return level >= 10 ? 6 : level >= 5 ? 5 : 4;
}
/** множитель положительных статов предмета по рангу (I, II, III); минусы не растут */
export const TIER_MULT = [1, 1.5, 2.25];
export const MAX_TIER = 3;
/** очков талантов: по одному за уровень начиная со 2-го */
export function talentPoints(level: number) {
  return Math.max(0, level - 1);
}
/** замедление героя на время каста, если форма не умеет кастовать на бегу */
export const CAST_SLOW_MULT = 0.55;
export const CAST_SLOW_MAX_MS = 600;
/** статусы: урон за тик в долях AD/AP источника */
export const STATUS_TICK_MS = 1000;
export const BLEED_TICK_AD = 0.15;
export const POISON_TICK_PER_STACK = 0.05;
export const POISON_MAX_STACKS = 5;

/** Радиус, в котором герой подсвечивает ближайшего врага (атакует только в радиусе оружия) */
export const TARGET_RADIUS = 9;
/** Радиус подбора лута «наступанием» */
export const PICKUP_RADIUS = 1.1;
export const LOOT_LIFETIME_MS = 90_000;
/** выброшенный предмет лежит дольше обычного лута */
export const DROPPED_LIFETIME_MS = 180_000;
/** торговец скупает за долю цены */
export const SELL_RATIO = 0.3;
/** базовая цена предметов без price — по редкости (для продажи) */
export const RARITY_VALUE = { common: 10, uncommon: 30, rare: 80, legendary: 200 } as const;
export const UNIT_RADIUS = 0.45;

export const BASE_MOVE_SPEED = 4.5;
/** 80–100% веса — перегруз */
export const OVERWEIGHT_THRESHOLD = 0.8;
export const OVERWEIGHT_SPEED_MULT = 0.7;

export const DEATH_EXP_PENALTY = 0.1;
export const RESPAWN_HP_PCT = 0.5;
export const OUT_OF_COMBAT_MS = 5000;

/** Базовая дистанция, под которую настроены туман и зоны камеры в данных мира */
export const CAMERA_BASE_DISTANCE = 19;
/** Камера отдалена вдвое: герой на экране в 2 раза меньше */
export const CAMERA_ZOOM = 2;
export const CAMERA_DISTANCE = CAMERA_BASE_DISTANCE * CAMERA_ZOOM;
/** Наклон камеры: 56° вниз от горизонта */
export const CAMERA_PITCH_DEG = 56;
/** Туман сдвигаем на столько же, на сколько отъехала камера */
export const FOG_OFFSET = CAMERA_DISTANCE - CAMERA_BASE_DISTANCE;
/** Смещение точки взгляда вперёд (вверх по экрану): герой чуть ниже центра, видно больше впереди */
export const CAMERA_LOOK_AHEAD = 1.5;
/** Допуск проверки скорости движения на сервере */
export const MOVE_TOLERANCE_MULT = 1.35;
export const MOVE_TOLERANCE_ABS = 0.4;

// ---------- Ритуал: модификаторы и мягкий лимит (docs/COMBAT.md §2–3) ----------
/** сколько модификаторов ждут следующий action */
export const MOD_BUFFER_MAX = 2;
/** после стольких слотов Сиквенс замедляется */
export const SEQ_SOFT_CAP = 8;
/** +4% ко всем паузам за каждый слот сверх SEQ_SOFT_CAP */
export const SEQ_OVERFLOW_DELAY = 0.04;

// ---------- Стихии ----------
export const BURN_TICK_PER = 0.12; // доля (AD+AP) за тик
export const BURN_MS = 3000;
export const CHILL_MS = 3000;
export const CHILL_SLOW_PER_STACK = 0.15;
export const CHILL_MAX_STACKS = 3;
export const FREEZE_MS = 1500;
export const ACID_MS = 4000;
/** ACID: броня цели ×0.5 */
export const ACID_ARMOR_MULT = 0.5;
export const OILED_MS = 6000;
/** иммунитет к контролю после Stun/Freeze */
export const CC_IMMUNE_MS = 4000;
/** Shatter: удар Strike по замороженной цели +50% */
export const SHATTER_MULT = 1.5;
/** Flashfire (Fire + Seep): урон (AD+AP)× по площади */
export const FLASHFIRE_DMG = 1.0;
export const FLASHFIRE_RADIUS = 2.5;
/** взрыв ядовитого облака огнём */
export const BLAST_DMG = 0.8;
