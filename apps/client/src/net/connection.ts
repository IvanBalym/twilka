import { Client, type Room } from "colyseus.js";
import {
  INPUT_RATE_HZ,
  ITEMS,
  MOBS,
  type FormType,
  MSG,
  SKILLS,
  type CharacterView,
  type EquipSlot,
  type GameEvent,
  type InitMsg,
  type PartyInvitedMsg,
  type PartyStateMsg,
  type JoinOptions,
  type RotationMode,
  type Snapshot,
  type StatKey,
  type ToastMsg,
  type TransferMsg,
  type UiOpenMsg,
} from "@twilka/shared";
import { platform } from "../platform/PlatformService";
import { pushToast, useUi } from "../state/ui";
import { addBolt, addFloat, applySnapshot, entityPos, resetWorld, world } from "../state/world";
import { worldClient } from "../world/worldClient";

/** Комната открытого мира (деревня, лес, подход к склепу — без загрузок между ними) */
export const OPEN_WORLD = "world";

function serverUrl() {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;
}

const client = new Client(serverUrl());
let room: Room | null = null;
let joinOpts: JoinOptions | null = null;
let leaving = false;
let inputTimer: number | undefined;
let lastSent = { dx: 0, dz: 0, x: 0, z: 0 };
let seq = 0;

export async function connect(opts: JoinOptions) {
  joinOpts = opts;
  await enterZone(OPEN_WORLD, false);
}

let transferring = false;

/**
 * Переход между зонами: сначала входим в новую комнату (старая ещё жива и рисуется),
 * потом сразу переключаем мир и тихо выходим из старой. Canvas и модели не пересоздаются.
 */
async function enterZone(zoneId: string, create: boolean, instanceKey?: string) {
  if (!joinOpts || transferring) return;
  transferring = true;
  useUi.setState({ phase: "connecting", panel: null, error: null });
  const old = room;
  try {
    // данные открытого мира (индекс ~10 КБ) — до входа, чтобы герой сразу стоял на земле
    if (zoneId === OPEN_WORLD) await worldClient.init();
    const opts = instanceKey ? { ...joinOpts, instanceKey } : joinOpts;
    const r = create ? await client.create(zoneId, opts) : await client.joinOrCreate(zoneId, opts);
    room = r;
    resetWorld(zoneId);
    bind(r);
    useUi.setState({ zoneId });
  } catch (e) {
    console.error(e);
    if (!old) useUi.setState({ phase: "start", error: "Не удалось подключиться к серверу. Попробуйте ещё раз." });
    else {
      useUi.setState({ phase: "game" });
      pushToast("Не удалось перейти, попробуйте ещё раз", "warn");
    }
  } finally {
    transferring = false;
  }
  if (old && old !== room) {
    leaving = true;
    old.leave(true).catch(() => undefined).finally(() => (leaving = false));
  }
}

function bind(r: Room) {
  lastSent = { dx: 0, dz: 0, x: 0, z: 0 };
  // сообщения от старой комнаты во время перехода игнорируем
  const live = () => room === r;
  r.onMessage(MSG.INIT, (m: InitMsg) => {
    if (!live()) return;
    world.selfId = m.selfId;
    world.autoAttack = m.character.autoAttack;
    useUi.setState({ phase: "game", character: m.character, zoneId: m.zoneId, channel: m.channel ?? null });
  });
  r.onMessage(MSG.SNAPSHOT, (s: Snapshot) => live() && applySnapshot(s));
  r.onMessage(MSG.EVENTS, (evs: GameEvent[]) => live() && evs.forEach(handleEvent));
  r.onMessage(MSG.CHARACTER, (c: CharacterView) => {
    if (!live()) return;
    world.autoAttack = c.autoAttack;
    useUi.setState({ character: c });
  });
  r.onMessage(MSG.TRANSFER, (m: TransferMsg) => {
    if (live()) void enterZone(m.zoneId, m.create, m.instanceKey);
  });
  r.onMessage(MSG.UI_OPEN, (m: UiOpenMsg) => {
    useUi.setState({ panel: m.panel, shop: m.shop || [] });
  });
  r.onMessage(MSG.TOAST, (m: ToastMsg) => live() && pushToast(m.text, m.kind || "info"));
  // группа живёт между комнатами: состояние берём только от текущей
  r.onMessage(MSG.PARTY_STATE, (m: PartyStateMsg) => live() && useUi.setState({ party: m.members }));
  r.onMessage(MSG.PARTY_INVITED, (m: PartyInvitedMsg) => {
    if (!live()) return;
    useUi.setState({ partyInvite: { ...m, at: Date.now() } });
    platform.haptic("medium");
  });
  r.onLeave(() => {
    if (leaving || !live()) return;
    room = null;
    useUi.setState({ phase: "start", error: "Соединение потеряно" });
  });
  startInputLoop();
}

function handleEvent(e: GameEvent) {
  const me = world.selfId;
  switch (e.type) {
    case "hit": {
      const pos = entityPos(e.t);
      if (!pos) break;
      const src = world.mobs.get(e.s) || world.players.get(e.s);
      const ranged = src && (src.kind === "mob" ? MOBS[src.key]?.ranged : src.w.includes("staff"));
      if (src && ranged && e.k !== "dot") addBolt(src.x, src.z, pos.x, pos.z, src.kind === "mob" ? "#9a7cff" : "#ffb347");
      const target = world.players.get(e.t) || world.mobs.get(e.t);
      if (target) target.hitAt = performance.now();
      const toMe = e.t === me;
      if (e.k === "dodge") addFloat(pos.x, pos.z, "уклон", "#9cf");
      else addFloat(pos.x, pos.z, String(e.d), toMe ? "#ff5050" : e.c ? "#ffd23f" : "#ffffff", e.c);
      if (toMe && e.k === "aoe") platform.haptic("heavy");
      break;
    }
    case "heal": {
      const pos = entityPos(e.t);
      if (pos) addFloat(pos.x, pos.z, `+${e.v}`, "#5f5");
      break;
    }
    case "cast": {
      if (e.s !== me) break;
      const sk = SKILLS[e.k];
      const pos = entityPos(e.s);
      if (sk && pos) addFloat(pos.x, pos.z, sk.name, sk.color || "#ffd27a");
      break;
    }
    case "exp":
      if (e.t === me) {
        const pos = entityPos(me);
        if (pos) addFloat(pos.x, pos.z, `+${e.v} опыта`, "#b48cff");
      }
      break;
    case "levelup":
      if (e.t === me) {
        pushToast(`Новый уровень: ${e.lv}!`, "good");
        platform.haptic("success");
      }
      break;
    case "player_death":
      if (e.t === me) {
        pushToast(`Вы погибли. Потеряно опыта: ${e.expLost}`, "warn");
        platform.haptic("error");
        world.self.ready = false;
      }
      break;
    case "pickup":
      if (e.t === me) {
        const name = e.i === "gold" ? "Золото" : ITEMS[e.i]?.name ?? e.i;
        pushToast(`+ ${name}${e.q > 1 ? ` ×${e.q}` : ""}`, "good");
        platform.haptic("light");
      }
      break;
    case "death":
      break;
  }
}

function startInputLoop() {
  if (inputTimer) return;
  inputTimer = window.setInterval(() => {
    if (!room || !world.self.ready) return;
    const dx = Math.round(world.input.dx * 100) / 100;
    const dz = Math.round(world.input.dz * 100) / 100;
    const x = Math.round(world.self.x * 100) / 100;
    const z = Math.round(world.self.z * 100) / 100;
    const moved = Math.abs(x - lastSent.x) > 0.005 || Math.abs(z - lastSent.z) > 0.005;
    const dirChanged = Math.abs(dx - lastSent.dx) > 0.04 || Math.abs(dz - lastSent.dz) > 0.04;
    if (!moved && !dirChanged) return;
    lastSent = { dx, dz, x, z };
    room.send(MSG.INPUT, { dx, dz, x, z, seq: ++seq });
  }, 1000 / INPUT_RATE_HZ);
}

// ---------- Команды для UI ----------
export const net = {
  setAutoAttack(on: boolean) {
    world.autoAttack = on;
    room?.send(MSG.AUTO_ATTACK, { on });
  },
  interact(id: string) {
    room?.send(MSG.INTERACT, { id });
  },
  setRotation(mode: RotationMode, slots: string[], waitOnCooldown: boolean) {
    room?.send(MSG.SET_ROTATION, { mode, slots, waitOnCooldown });
  },
  equip(itemId: string, slot?: EquipSlot) {
    room?.send(MSG.INV_MOVE, { itemId, to: "EQUIPPED", slot });
  },
  toBackpack(itemId: string, x?: number, y?: number) {
    room?.send(MSG.INV_MOVE, { itemId, to: "BACKPACK", x, y });
  },
  use(itemId: string) {
    room?.send(MSG.INV_USE, { itemId });
  },
  buy(itemId: string) {
    room?.send(MSG.SHOP_BUY, { itemId });
  },
  addStat(stat: StatKey) {
    room?.send(MSG.STAT_ADD, { stat });
  },
  switchForm(form: FormType) {
    room?.send(MSG.FORM_SWITCH, { form });
  },
  partyInvite(targetId: string) {
    room?.send(MSG.PARTY_INVITE, { targetId });
  },
  partyRespond(inviteId: string, accept: boolean) {
    room?.send(MSG.PARTY_RESPOND, { inviteId, accept });
    useUi.setState({ partyInvite: null });
  },
  partyLeave() {
    room?.send(MSG.PARTY_LEAVE, {});
  },
  partyKick(userId: string) {
    room?.send(MSG.PARTY_KICK, { userId });
  },
};
