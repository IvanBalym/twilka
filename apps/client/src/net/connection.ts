import { Client, type Room } from "colyseus.js";
import {
  getZone,
  ELEMENT_COLOR,
  FORMS,
  totalPoints,
  skillElement,
  cardOf,
  INPUT_RATE_HZ,
  ITEMS,
  MOBS,
  MSG,
  SKILLS,
  type CharacterView,
  type FormType,
  type GameEvent,
  type InitMsg,
  type JoinOptions,
  type PartyInvitedMsg,
  type PartyStateMsg,
  type Snapshot,
  type TimelineMsg,
  type ToastMsg,
  type TransferMsg,
  type UiOpenMsg,
} from "@twilka/shared";
import { platform } from "../platform/PlatformService";
import { pushToast, useUi } from "../state/ui";
import { addBolt, addFloat, addReact, addVfx, applySnapshot, entityPos, resetWorld, world } from "../state/world";
import { worldClient } from "../world/worldClient";
import i18n, { cdesc, cn, interactName, reasonText, toastParams } from "../i18n";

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
    // world data (index ~10 KB) before joining, so the hero stands on the ground at once;
    // dungeon instances built by the world builder have their own (zones.json → world)
    const worldId = zoneId === OPEN_WORLD ? OPEN_WORLD : getZone(zoneId)?.world;
    if (worldId) await worldClient.init(worldId);
    const opts = instanceKey ? { ...joinOpts, instanceKey } : joinOpts;
    const r = create ? await client.create(zoneId, opts) : await client.joinOrCreate(zoneId, opts);
    room = r;
    resetWorld(zoneId);
    bind(r);
    useUi.setState({ zoneId });
  } catch (e) {
    console.error(e);
    if (!old) useUi.setState({ phase: "start", error: "Could not connect to the server. Try again." });
    else {
      useUi.setState({ phase: "game" });
      pushToast(i18n.t("toast.travel_failed"), "warn");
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
    useUi.setState({ panel: m.panel, shop: m.shop || [], ...(m.npc ? { questNpc: m.npc, questNpcName: m.npcName ? interactName(m.npc, m.npcName) : "" } : {}) });
  });
  r.onMessage(MSG.TOAST, (m: ToastMsg) => live() && pushToast(m.key === "quest_said" ? cdesc(`quest.${m.params?.id}.done`, m.text) : m.key ? i18n.t(`toast.${m.key}`, { ...toastParams(m.params), defaultValue: m.text }) : reasonText(m.text), m.kind || "info"));
  r.onMessage(MSG.TIMELINE, (m: TimelineMsg) => live() && useUi.setState({ timeline: { ...m, at: performance.now() } }));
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
    useUi.setState({ phase: "start", error: "Connection lost" });
  });
  startInputLoop();
}

/** Визуал скилла: взмах, снаряд, иглы, дым, волна */
function skillVfx(e: Extract<GameEvent, { type: "cast" }>) {
  const sk = SKILLS[e.k];
  const src = entityPos(e.s);
  if (!sk || !src) return;
  const dst = e.t ? entityPos(e.t) : null;
  // снаряд со стихией светится её цветом (свой тег или добавленный модификатором)
  const el = e.el ?? skillElement(sk);
  const color = el === "Seep" ? "#975cee" : el ? ELEMENT_COLOR[el] : sk.color || "#ffffff";
  const area = sk.effects?.find((fx) => fx.type === "damage" && fx.radius);
  const radius = area?.type === "damage" ? area.radius : undefined;
  const self = area?.type === "damage" && area.around === "self";
  const kind = /^(rough_brace|war_hold_line|sl_marrow_armor)$/.test(e.k) ? "ward" : sk.vfx || (sk.target === "self" ? "buff" : "swing");
  const caster = world.players.get(e.s);
  if (caster) caster.action = { at: performance.now(), kind, alternate: !caster.action?.alternate };
  const dur = kind === "smoke" || kind === "nova" ? 700 : kind === "bolt" || kind === "needles" ? 430 : kind === "buff" || kind === "ward" ? 760 : 370;
  addVfx({ kind, skill: e.k, radius, element: el ?? undefined, src: e.s, dst: self ? undefined : e.t,
    x: src.x, z: src.z, tx: self ? src.x : dst?.x ?? src.x, tz: self ? src.z : dst?.z ?? src.z, color, dur });
  // модификатор «снаряды»: веер дополнительных снарядов
  let count = 1;
  for (const id of e.m ?? []) for (const op of SKILLS[id]?.modifier?.mods ?? []) if (op.type === "projectiles") count = Math.max(count, op.count);
  if (count > 1 && dst && (kind === "bolt" || kind === "needles" || kind === "swing")) {
    const base = Math.atan2(dst.x - src.x, dst.z - src.z);
    const d = Math.hypot(dst.x - src.x, dst.z - src.z);
    for (let i = 1; i < count; i++) {
      const ang = base + (i % 2 ? 1 : -1) * 0.3 * Math.ceil(i / 2);
      addVfx({ kind: kind === "swing" ? "bolt" : kind, src: e.s, x: src.x, z: src.z, tx: src.x + Math.sin(ang) * d, tz: src.z + Math.cos(ang) * d, color, dur });
    }
  }
}

const REACT_LABEL: Record<Extract<GameEvent, { type: "react" }>["k"], [string, string]> = {
  flashfire: ["FLASHFIRE", "#ff8a2a"],
  blast: ["BLAST", "#9dff5a"],
  shatter: ["SHATTER", "#bdefff"],
  quench: ["QUENCH", "#cfd8e0"],
  freeze: ["FROZEN", "#7fd8ff"],
};

function pulse(id: string, kind: "impact" | "heal" | "smoke" | "buff", color: string, dur: number) {
  const p = entityPos(id);
  if (p) addVfx({ kind, src: id, x: p.x, z: p.z, tx: p.x, tz: p.z, color, dur });
}

function handleEvent(e: GameEvent) {
  const me = world.selfId;
  switch (e.type) {
    case "hit": {
      const pos = entityPos(e.t);
      if (!pos) break;
      const src = world.mobs.get(e.s);
      // снаряды мобов-магов; снаряды героев рисует cast
      if (src && MOBS[src.key]?.ranged) addBolt(src.x, src.z, pos.x, pos.z, "#9a7cff");
      const target = world.players.get(e.t) || world.mobs.get(e.t);
      if (target && e.k !== "dodge") target.hitAt = performance.now();
      const toMe = e.t === me;
      // белые — обычный урон, жёлтые — крит, зелёные — яд/кровотечение, красные — по вам
      if (e.k === "dodge") addFloat(pos.x, pos.z, "dodge", "#9cf");
      else addFloat(pos.x, pos.z, String(e.d), toMe ? "#ff5050" : e.c ? "#ffd23f" : e.k === "poison" ? "#7dff6a" : e.k === "bleed" ? "#ff8a7a" : e.k === "burn" || e.k === "flashfire" ? "#ffa04a" : e.k === "blast" ? "#b6ff6a" : "#ffffff", e.c);
      if (e.c || e.k === "aoe") pulse(e.t, "impact", e.c ? "#ffdd72" : "#ff6633", 320);
      if (toMe && e.k === "aoe") platform.haptic("heavy");
      break;
    }
    case "react": {
      addReact({ x: e.x, z: e.z, r: e.r, k: e.k });
      const [label, color] = REACT_LABEL[e.k];
      addFloat(e.x, e.z, label, color, true);
      if (e.k === "flashfire" || e.k === "blast") platform.haptic("medium");
      break;
    }
    case "fizzle": {
      // модификатор сгорел: следующий скилл не подошёл по тегам
      if (e.t !== me) break;
      pulse(me, "smoke", "#9393c2", 510);
      useUi.setState({ fizzleAt: performance.now() });
      const pos = entityPos(me);
      if (pos) addFloat(pos.x, pos.z, i18n.t("toast.fizzled", { name: cn(SKILLS[e.k]?.name ?? e.k) }), "#8a8f99");
      break;
    }
    case "self_hurt": {
      // урон по себе от негативных карт — фиолетовый
      const pos = entityPos(e.t);
      if (pos) addFloat(pos.x, pos.z, `−${e.v}`, "#c070ff");
      break;
    }
    case "heal": {
      pulse(e.t, "heal", "#63ff9a", 750);
      const pos = entityPos(e.t);
      if (pos) addFloat(pos.x, pos.z, `+${e.v}`, "#5f5");
      break;
    }
    case "cast": {
      skillVfx(e);
      if (e.s !== me) break;
      const sk = SKILLS[e.k];
      if (e.c) {
        const pos = entityPos(e.s);
        if (pos) addFloat(pos.x, pos.z, "Combo!", "#ffd23f");
      }
      if (sk?.negative) {
        const pos = entityPos(e.s);
        if (pos) addFloat(pos.x, pos.z, cn(sk.name), "#c070ff");
        platform.haptic("light");
      }
      break;
    }
    case "shuffle":
      if (e.t === me) useUi.setState({ shuffleAt: performance.now() });
      break;
    case "card":
      if (e.t === me) pushToast(i18n.t("toast.card_burned", { name: cn(SKILLS[e.k]?.name ?? e.k) }), "info");
      break;
    case "exp":
      if (e.t === me) {
        const pos = entityPos(me);
        if (pos) addFloat(pos.x, pos.z, `+${e.v} exp`, "#b48cff");
      }
      break;
    case "levelup":
      pulse(e.t, "buff", "#ffca4c", 1050);
      if (e.t === me) {
        const ch = useUi.getState().character;
        const def = ch ? FORMS[ch.form.type] : undefined;
        pushToast(i18n.t("toast.level_up", { lv: e.lv }), "good");
        if (def && totalPoints(def, e.lv) > totalPoints(def, e.lv - 1)) pushToast(i18n.t("toast.talent_point"), "good");
        platform.haptic("success");
      }
      break;
    case "player_death":
      if (e.t === me) {
        pushToast(i18n.t("toast.died", { exp: e.expLost }), "warn");
        platform.haptic("error");
        world.self.ready = false;
      }
      break;
    case "pickup":
      if (e.t === me) {
        const card = cardOf(e.i);
        const name = e.i === "gold" ? i18n.t("toast.gold") : card ? i18n.t("toast.card", { name: cn(SKILLS[card]?.name ?? card) }) : cn(ITEMS[e.i]?.name ?? e.i);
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
  setSequence(slots: string[]) {
    room?.send(MSG.SET_SEQUENCE, { slots });
  },
  setDeck(cards: string[]) {
    room?.send(MSG.SET_DECK, { cards });
  },
  moveItem(itemId: string, to: "ACTIVE" | "BACKPACK", x?: number, y?: number, rot?: number) {
    room?.send(MSG.INV_MOVE, { itemId, to, x, y, rot });
  },
  mergeItems(from: string, into: string) {
    room?.send(MSG.INV_MERGE, { from, into });
  },
  use(itemId: string) {
    room?.send(MSG.INV_USE, { itemId });
  },
  buy(itemId: string) {
    room?.send(MSG.SHOP_BUY, { itemId });
  },
  sell(instId: string, qty?: number) {
    room?.send(MSG.SHOP_SELL, { instId, qty });
  },
  drop(instId: string) {
    room?.send(MSG.INV_DROP, { instId });
  },
  learnTalent(id: string) {
    room?.send(MSG.TALENT_LEARN, { id });
  },
  resetTalents() {
    room?.send(MSG.TALENT_RESET, {});
  },
  applyTalents(form: FormType, learned: Record<string, number>) {
    room?.send(MSG.TALENT_APPLY, { form, learned });
  },
  switchForm(form: FormType) {
    room?.send(MSG.FORM_SWITCH, { form });
  },
  ritual(form: FormType) {
    room?.send(MSG.ALTAR_RITUAL, { form });
  },
  questAccept(id: string) {
    room?.send(MSG.QUEST_ACCEPT, { id });
  },
  questTurnIn(id: string) {
    room?.send(MSG.QUEST_TURNIN, { id });
  },
  questAbandon(id: string) {
    room?.send(MSG.QUEST_ABANDON, { id });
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
