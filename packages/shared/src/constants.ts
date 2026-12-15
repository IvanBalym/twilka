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
export const BACKPACK_H = 8;

/** Радиус, в котором герой подсвечивает ближайшего врага (атакует только в радиусе оружия) */
export const TARGET_RADIUS = 7;
/** Радиус подбора лута «наступанием» */
export const PICKUP_RADIUS = 1.1;
export const LOOT_LIFETIME_MS = 90_000;
export const UNIT_RADIUS = 0.45;

export const BASE_MOVE_SPEED = 5;
/** 80–100% веса — перегруз */
export const OVERWEIGHT_THRESHOLD = 0.8;
export const OVERWEIGHT_SPEED_MULT = 0.7;

export const DEATH_EXP_PENALTY = 0.1;
export const RESPAWN_HP_PCT = 0.5;
export const OUT_OF_COMBAT_MS = 5000;

export const CAMERA_DISTANCE = 19;
export const CAMERA_PITCH_DEG = 52;
/** Смещение точки взгляда вперёд (вверх по экрану): герой чуть ниже центра, видно больше впереди */
export const CAMERA_LOOK_AHEAD = 1.5;
/** Допуск проверки скорости движения на сервере */
export const MOVE_TOLERANCE_MULT = 1.35;
export const MOVE_TOLERANCE_ABS = 0.4;
