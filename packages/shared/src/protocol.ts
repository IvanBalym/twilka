import type { Element, FinalStats, FormType, Gender, ItemInstance, RotationMode, StatusId } from "./types";
import type { QuestLog } from "./quests";

/** Имена сообщений (Colyseus room.send / onMessage) */
export const MSG = {
  // клиент -> сервер
  INPUT: "input",
  AUTO_ATTACK: "auto_attack",
  INTERACT: "interact",
  SET_SEQUENCE: "set_sequence",
  SET_DECK: "set_deck",
  INV_MOVE: "inv_move",
  INV_USE: "inv_use",
  SHOP_BUY: "shop_buy",
  SHOP_SELL: "shop_sell",
  INV_DROP: "inv_drop",
  TALENT_LEARN: "talent_learn",
  INV_MERGE: "inv_merge",
  TALENT_RESET: "talent_reset",
  /** заменить набор талантов формы целиком (черновик → Apply, перераспределение предка) */
  TALENT_APPLY: "talent_apply",
  FORM_SWITCH: "form_switch",
  ALTAR_RITUAL: "altar_ritual",
  PARTY_INVITE: "party_invite",
  PARTY_RESPOND: "party_respond",
  PARTY_LEAVE: "party_leave",
  PARTY_KICK: "party_kick",
  QUEST_ACCEPT: "quest_accept",
  QUEST_TURNIN: "quest_turnin",
  QUEST_ABANDON: "quest_abandon",
  // сервер -> клиент
  INIT: "init",
  SNAPSHOT: "snap",
  EVENTS: "ev",
  CHARACTER: "char",
  TRANSFER: "transfer",
  UI_OPEN: "ui_open",
  TOAST: "toast",
  /** состояние очереди «Боевого Ритуала» своего героя */
  TIMELINE: "timeline",
  PARTY_INVITED: "party_invited",
  PARTY_STATE: "party_state",
} as const;

export interface JoinOptions {
  platform: "telegram" | "web";
  initData?: string;
  guestId?: string;
  name?: string;
  gender?: Gender;
  /** класс при создании героя (Страж / Адепт) */
  cls?: FormType;
  /** ключ инстанса подземелья (группа или соло) — выдаёт сервер в TRANSFER */
  instanceKey?: string;
}

// ---- клиент -> сервер ----
/** Клиент присылает направление и свою позицию; сервер проверяет скорость/коллизии и либо принимает, либо поправляет */
export interface InputMsg {
  dx: number;
  dz: number;
  x: number;
  z: number;
  seq: number;
}
export interface AutoAttackMsg {
  on: boolean;
}
export interface InteractMsg {
  id: string;
}
export interface SetSequenceMsg {
  slots: string[];
}
export interface SetDeckMsg {
  cards: string[];
}
/** Переместить предмет: в активное поле формы или в рюкзак, в клетку (x, y) с поворотом */
export interface InvMoveMsg {
  itemId: string;
  to: "ACTIVE" | "BACKPACK";
  x?: number;
  y?: number;
  rot?: number;
}
export interface TalentLearnMsg {
  id: string;
}
/** Применить черновик: полный набор изученных узлов формы (текущей или предка по профессии) */
export interface TalentApplyMsg {
  form: FormType;
  learned: Record<string, number>;
}
/** Слить предмет from в одинаковый предмет into (ранг +1) */
export interface InvMergeMsg {
  from: string;
  into: string;
}
export interface InvUseMsg {
  itemId: string;
}
export interface ShopBuyMsg {
  itemId: string;
}
/** Продать экземпляр торговцу; qty — для стаков (по умолчанию весь стак) */
export interface ShopSellMsg {
  instId: string;
  qty?: number;
}
/** Выбросить экземпляр на землю под ноги */
export interface InvDropMsg {
  instId: string;
}
export interface FormSwitchMsg {
  form: FormType;
}

// ---- сервер -> клиент ----
export type Anim = "idle" | "run" | "attack" | "cast" | "dead";

export interface PlayerSnap {
  id: string;
  n: string;
  x: number;
  z: number;
  r: number;
  hp: number;
  mhp: number;
  mp: number;
  mmp: number;
  lv: number;
  g: Gender;
  f: FormType;
  a: Anim;
  tg: string | null;
  seq: number;
  /** счётчик принудительных телепортов (респаун/коррекция) — клиент при смене прыгает в серверную позицию */
  fs: number;
  /** проп оружия в правой руке и в левой (id из props.glb или "") */
  w: string;
  o: string;
  /** ауры редких предметов */
  au?: string[];
  /** статусы героя: стихии + баффы (HASTE, SPEED, CAST_SLOW) */
  st?: string[];
  /** множитель скорости бега сейчас (замедления, каст) — только для своего героя */
  sm?: number;
}

export interface MobSnap {
  id: string;
  k: string;
  x: number;
  z: number;
  r: number;
  hp: number;
  mhp: number;
  lv: number;
  a: Anim;
  /** статусы на мобе */
  st?: StatusId[];
}

export interface LootSnap {
  id: string;
  i: string; // itemId или "gold"
  q: number;
  x: number;
  z: number;
}

export interface TelegraphSnap {
  id: string;
  x: number;
  z: number;
  rad: number;
  /** мс до срабатывания */
  left: number;
  dur: number;
}

export interface Snapshot {
  t: number;
  p: PlayerSnap[];
  m: MobSnap[];
  l: LootSnap[];
  tg: TelegraphSnap[];
  /** поверхности стихий на земле */
  sf?: SurfaceSnap[];
}

export interface SurfaceSnap {
  id: string;
  e: Element;
  x: number;
  z: number;
  r: number;
  /** мс до исчезновения */
  left: number;
}

export type GameEvent =
  | { type: "hit"; s: string; t: string; k: string; d: number; c: boolean }
  | { type: "heal"; t: string; v: number }
  | { type: "death"; t: string }
  | { type: "player_death"; t: string; expLost: number }
  | { type: "levelup"; t: string; lv: number }
  | { type: "exp"; t: string; v: number }
  | { type: "pickup"; t: string; i: string; q: number }
  | { type: "cast"; s: string; k: string; t?: string; x?: number; z?: number; /** применённые модификаторы */ m?: string[]; /** сработало комбо */ c?: 1; /** стихия, добавленная модом */ el?: Element }
  /** урон по себе (негативные карты, проклятия) */
  | { type: "self_hurt"; t: string; v: number }
  | { type: "shuffle"; t: string }
  | { type: "card"; t: string; k: string }
  /** реакция стихий: вспышка на земле */
  | { type: "react"; x: number; z: number; r: number; k: "flashfire" | "shatter" | "quench" | "blast" | "freeze" }
  /** модификатор сгорел: следующий action не подошёл по тегам */
  | { type: "fizzle"; t: string; k: string };

/** Скилл в пуле Сиквенса */
export interface SkillPoolEntry {
  id: string;
  source: "base" | "talent" | "item" | "legacy";
  /** false — источник пропал (например, синергия предмета сломана); слот в Сиквенсе будет пропускаться */
  available: boolean;
}

export interface FormView {
  type: FormType;
  name: string;
  mode: RotationMode;
  level: number;
  exp: number;
  expNext: number;
  stats: FinalStats;
  talentPoints: number;
  /** изученные таланты: id → ранг */
  talents: Record<string, number>;
  /** Сиквенс (Страж, Адепт) */
  sequence: string[];
  skillPool: SkillPoolEntry[];
  /** колода (Отрекшийся) */
  deck: string[];
  deckLimit: number;
  /** минимум карт (Hive — 6) */
  deckMin: number;
  /** Human Memory: скиллы человека, которые можно положить в колоду, и сколько их можно */
  memory: string[];
  memoryLimit: number;
  gridSize: number;
  canCastWhileMoving: boolean;
}

/** Очередь «Боевого Ритуала» в HUD */
export interface TimelineMsg {
  mode: RotationMode;
  active: boolean;
  /** текущий и следующие скиллы */
  queue: { id: string; disabled?: boolean }[];
  /** когда сработает текущий (мс от отправки) и полная длина текущей паузы */
  readyIn: number;
  delay: number;
  /** что ждём: дальность, мана, кулдаун */
  waiting?: "range" | "mana" | "cooldown" | null;
  draw?: number;
  discard?: number;
  deckSize?: number;
  shuffles?: number;
  /** Foresight: следующая рука колоды */
  next?: string[];
  /** модификаторы, ждущие следующий action (id скиллов) */
  mods?: string[];
  /** длина Сиквенса сверх мягкого лимита (замедление пауз) */
  overflow?: number;
}

export interface CharacterView {
  userId: string;
  name: string;
  gender: Gender;
  gold: number;
  form: FormView;
  /** все открытые формы аккаунта (таланты — для просмотра дерева неактивной формы) */
  forms: { type: FormType; name: string; level: number; talents: Record<string, number> }[];
  /** прошлые профессии (предки по ветке HUMAN): их дерево можно докачать и перераспределить */
  ancestors: { type: FormType; name: string; level: number; talents: Record<string, number> }[];
  /** активное поле этой формы + общий рюкзак */
  items: ItemInstance[];
  weight: number;
  autoAttack: boolean;
  /** коллекция карт Колоды: id → сколько копий */
  cards: Record<string, number>;
  /** у Алтаря доступен ритуал (есть трофей, форма ещё не открыта) */
  ritualForms: FormType[];
  /** журнал квестов */
  quests: QuestLog;
}

export interface InitMsg {
  selfId: string;
  zoneId: string;
  character: CharacterView;
  /** номер канала открытого мира (для инстансов — null) */
  channel: number | null;
}

export interface TransferMsg {
  zoneId: string;
  create: boolean;
  instanceKey?: string;
}

// ---- группа ----
/** пригласить игрока (sessionId в той же комнате) */
export interface PartyInviteMsg {
  targetId: string;
}
export interface PartyRespondMsg {
  inviteId: string;
  accept: boolean;
}
export interface PartyKickMsg {
  userId: string;
}
export interface PartyInvitedMsg {
  inviteId: string;
  fromName: string;
  expiresInMs: number;
}
export interface PartyMemberView {
  userId: string;
  name: string;
  form: string;
  level: number;
  hp: number;
  mhp: number;
  mp: number;
  mmp: number;
  /** где сейчас: "world" / "dungeon" / null — не в игре */
  zone: string | null;
  /** sessionId в комнате получателя, если вы в одной комнате */
  sid: string | null;
  leader: boolean;
}
export interface PartyStateMsg {
  partyId: string | null;
  members: PartyMemberView[];
}

export interface UiOpenMsg {
  panel: "shop" | "stash" | "altar" | "quests";
  shop?: string[];
  /** NPC, чьи квесты показать */
  npc?: string;
  npcName?: string;
}
export interface QuestMsg {
  id: string;
}

export interface ToastMsg {
  /** English text (fallback) */
  text: string;
  /** client locale key under toast.* with interpolation params (apps/client/src/i18n) */
  key?: string;
  params?: Record<string, string | number>;
  kind?: "info" | "warn" | "good";
}
