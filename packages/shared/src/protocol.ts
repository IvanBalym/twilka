import type {
  DerivedStats,
  EquipSlot,
  FormType,
  Gender,
  ItemInstance,
  RotationMode,
  Stats3,
  StatKey,
} from "./types";

/** Имена сообщений (Colyseus room.send / onMessage) */
export const MSG = {
  // клиент -> сервер
  INPUT: "input",
  AUTO_ATTACK: "auto_attack",
  INTERACT: "interact",
  SET_ROTATION: "set_rotation",
  INV_MOVE: "inv_move",
  INV_USE: "inv_use",
  SHOP_BUY: "shop_buy",
  STAT_ADD: "stat_add",
  FORM_SWITCH: "form_switch",
  PARTY_INVITE: "party_invite",
  PARTY_RESPOND: "party_respond",
  PARTY_LEAVE: "party_leave",
  PARTY_KICK: "party_kick",
  // сервер -> клиент
  INIT: "init",
  SNAPSHOT: "snap",
  EVENTS: "ev",
  CHARACTER: "char",
  TRANSFER: "transfer",
  UI_OPEN: "ui_open",
  TOAST: "toast",
  PARTY_INVITED: "party_invited",
  PARTY_STATE: "party_state",
} as const;

export interface JoinOptions {
  platform: "telegram" | "web";
  initData?: string;
  guestId?: string;
  name?: string;
  gender?: Gender;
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
export interface SetRotationMsg {
  mode: RotationMode;
  slots: string[];
  waitOnCooldown: boolean;
}
export interface InvMoveMsg {
  itemId: string;
  to: "EQUIPPED" | "BACKPACK";
  slot?: EquipSlot;
  x?: number;
  y?: number;
}
export interface InvUseMsg {
  itemId: string;
}
export interface ShopBuyMsg {
  itemId: string;
}
export interface StatAddMsg {
  stat: StatKey;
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
}

export type GameEvent =
  | { type: "hit"; s: string; t: string; k: string; d: number; c: boolean }
  | { type: "heal"; t: string; v: number }
  | { type: "death"; t: string }
  | { type: "player_death"; t: string; expLost: number }
  | { type: "levelup"; t: string; lv: number }
  | { type: "exp"; t: string; v: number }
  | { type: "pickup"; t: string; i: string; q: number }
  | { type: "cast"; s: string; k: string };

export interface FormView {
  type: FormType;
  name: string;
  level: number;
  exp: number;
  expNext: number;
  statPoints: number;
  allocated: Stats3;
  derived: DerivedStats;
  rotationMode: RotationMode;
  rotation: string[];
  waitOnCooldown: boolean;
  skills: string[];
}

export interface CharacterView {
  userId: string;
  name: string;
  gender: Gender;
  gold: number;
  form: FormView;
  /** все открытые формы аккаунта */
  forms: { type: FormType; name: string; level: number }[];
  items: ItemInstance[];
  weight: number;
  autoAttack: boolean;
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
  panel: "shop" | "stash" | "altar";
  shop?: string[];
}

export interface ToastMsg {
  text: string;
  kind?: "info" | "warn" | "good";
}
