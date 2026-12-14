import type { IncomingMessage } from "http";
import { Room, type Client } from "colyseus";
import {
  dist2,
  getMob,
  getZone,
  hasKey,
  ITEMS,
  LOOT,
  LOOT_LIFETIME_MS,
  MAX_PLAYERS_PER_ROOM,
  MSG,
  OUT_OF_COMBAT_MS,
  OVERWEIGHT_SPEED_MULT,
  OVERWEIGHT_THRESHOLD,
  PICKUP_RADIUS,
  RESPAWN_HP_PCT,
  DEATH_EXP_PENALTY,
  SKILLS,
  START_ZONE_ID,
  STAT_KEYS,
  TARGET_RADIUS,
  TICK_MS,
  UNIT_RADIUS,
  levelDiffExpMult,
  mitigate,
  mobStatsAt,
  moveWithCollision,
  type Anim,
  type AutoAttackMsg,
  type DerivedStats,
  type FormSwitchMsg,
  type GameEvent,
  type InteractMsg,
  type InputMsg,
  type InvMoveMsg,
  type InvUseMsg,
  type JoinOptions,
  type MobDef,
  type MobSpawn,
  type SetRotationMsg,
  type ShopBuyMsg,
  type SkillDef,
  type Snapshot,
  type StatAddMsg,
  type ToastMsg,
  type ZoneDef,
} from "@twilka/shared";
import { authenticate, type AuthResult } from "../auth";
import { store } from "../store";
import { clientIp, isBool, isInt, isObj, isStr, KeyedRateLimiter, RateLimiter } from "../guard";
import { applyClientMove, moveBudgetCap } from "../movement";
import { claimSession, isActiveSession, releaseSession, type SessionOwner } from "../sessions";
import {
  activeForm,
  addItem,
  derivedOf,
  equipItem,
  formItems,
  grantExp,
  heldModels,
  moveToBackpack,
  switchForm,
  unlockForm,
  removeItem,
  setRotation,
  viewOf,
  weightOf,
  type Character,
} from "../character";

interface Buff {
  stat: "atk" | "def" | "atkSpeed";
  pct: number;
  until: number;
}
interface Dot {
  sourceId: string;
  perTick: number;
  ticksLeft: number;
  nextAt: number;
  intervalMs: number;
}

interface PlayerEnt {
  id: string;
  client: Client;
  ch: Character;
  x: number;
  z: number;
  rot: number;
  dx: number;
  dz: number;
  seq: number;
  /** счётчик принудительных телепортов */
  forceSeq: number;
  lastMoveAt: number;
  /** бюджет пути для проверки движения (см. movement.ts) */
  moveBudget: number;
  /** ограничение частоты сообщений от этого клиента */
  msgLimiter: RateLimiter;
  hp: number;
  mp: number;
  derived: DerivedStats;
  weight: number;
  held: { w: string; o: string };
  targetId: string | null;
  nextAttackAt: number;
  cooldowns: Map<string, number>;
  seqIndex: number;
  deck: string[];
  discard: string[];
  buffs: Buff[];
  anim: Anim;
  animUntil: number;
  lastCombatAt: number;
  dirty: boolean;
  lastPotionAt: number;
  lootToastAt: Map<string, number>;
}

interface MobEnt {
  id: string;
  def: MobDef;
  level: number;
  x: number;
  z: number;
  rot: number;
  spawn: MobSpawn | null;
  homeX: number;
  homeZ: number;
  hp: number;
  maxHp: number;
  atk: number;
  defense: number;
  exp: number;
  state: "idle" | "chase" | "return";
  targetId: string | null;
  threat: Map<string, number>;
  nextAttackAt: number;
  stunUntil: number;
  dots: Dot[];
  abilityReadyAt: Map<string, number>;
  castingUntil: number;
  dead: boolean;
  respawnAt: number | null;
  removeAt: number | null;
  anim: Anim;
  animUntil: number;
  summoned: boolean;
}

interface LootEnt {
  id: string;
  itemId: string; // или "gold"
  qty: number;
  x: number;
  z: number;
  expiresAt: number;
}

interface TelegraphEnt {
  id: string;
  x: number;
  z: number;
  radius: number;
  start: number;
  dur: number;
  dmg: number;
  sourceId: string;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1));
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

interface AuthData {
  auth: AuthResult;
  ch: Character;
}

/** Сообщений в секунду от одного клиента: всплеск и устойчивая частота (клиент шлёт ввод 15 раз/с) */
const MSG_BURST = 60;
const MSG_PER_SEC = 30;
/** Код закрытия для вытесненной сессии (вход с другого устройства) */
export const CLOSE_SESSION_REPLACED = 4001;

/** Входы в комнаты с одного IP: всплеск 10, затем 1 в секунду (на все комнаты процесса) */
const joinLimiter = new KeyedRateLimiter(10, 1);

const EQUIP_TARGETS = ["EQUIPPED", "BACKPACK"] as const;

export class ZoneRoom extends Room implements SessionOwner {
  zone!: ZoneDef;
  players = new Map<string, PlayerEnt>();
  mobs = new Map<string, MobEnt>();
  loot = new Map<string, LootEnt>();
  telegraphs = new Map<string, TelegraphEnt>();
  events: GameEvent[] = [];
  private idSeq = 0;

  private nextId(prefix: string) {
    return `${prefix}${++this.idSeq}`;
  }

  onCreate(options: { zoneId: string }) {
    const zone = getZone(options.zoneId);
    if (!zone) throw new Error(`Unknown zone ${options.zoneId}`);
    this.zone = zone;
    this.maxClients = MAX_PLAYERS_PER_ROOM;
    this.setMetadata({ zoneId: zone.id });

    for (const sp of zone.mobSpawns) {
      for (let i = 0; i < sp.count; i++) this.spawnMob(getMob(sp.mobId), sp, null);
    }

    this.handle(MSG.INPUT, (c, p, m) => this.onInput(c, p, m as unknown as InputMsg));
    this.handle(MSG.AUTO_ATTACK, (_c, p, m) => {
      p.ch.autoAttack = !!(m as Partial<AutoAttackMsg>).on;
      p.dirty = true;
    });
    this.handle(MSG.INTERACT, (c, p, m) => {
      if (isStr(m.id)) this.onInteract(c, p, m as unknown as InteractMsg);
    });
    this.handle(MSG.SET_ROTATION, (c, p, m) => {
      const msg = m as Partial<SetRotationMsg>;
      if (!isStr(msg.mode) || !Array.isArray(msg.slots)) return;
      const res = setRotation(p.ch, msg.mode, msg.slots, !!msg.waitOnCooldown);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.resetRotationState(p);
      p.dirty = true;
      this.toast(c, "Ротация сохранена", "good");
    });
    this.handle(MSG.INV_MOVE, (c, p, m) => {
      const msg = m as Partial<InvMoveMsg>;
      if (!isStr(msg.itemId) || !EQUIP_TARGETS.includes(msg.to as (typeof EQUIP_TARGETS)[number])) return;
      if (msg.slot != null && !isStr(msg.slot, 16)) return;
      if ((msg.x != null && !isInt(msg.x)) || (msg.y != null && !isInt(msg.y))) return;
      const res = msg.to === "EQUIPPED" ? equipItem(p.ch, msg.itemId, msg.slot) : moveToBackpack(p.ch, msg.itemId, msg.x, msg.y);
      if (!res.ok) this.toast(c, res.reason, "warn");
      this.refreshDerived(p);
      p.dirty = true;
    });
    this.handle(MSG.INV_USE, (c, p, m) => {
      if (isStr(m.itemId)) this.onUseItem(c, p, m as unknown as InvUseMsg);
    });
    this.handle(MSG.SHOP_BUY, (c, p, m) => {
      if (isStr(m.itemId)) this.onShopBuy(c, p, m as unknown as ShopBuyMsg);
    });
    this.handle(MSG.STAT_ADD, (_c, p, m) => {
      const stat = (m as Partial<StatAddMsg>).stat;
      if (!stat || !STAT_KEYS.includes(stat)) return;
      const fs = activeForm(p.ch);
      if (fs.statPoints <= 0) return;
      fs.statPoints--;
      fs.allocated[stat] = (fs.allocated[stat] || 0) + 1;
      this.refreshDerived(p);
      p.dirty = true;
    });
    this.handle(MSG.FORM_SWITCH, (c, p, m) => {
      const altar = this.zone.interactables.find((i) => i.type === "altar" && dist2(p.x, p.z, i.x, i.z) <= (i.radius + 1.5) ** 2);
      if (!altar) return this.toast(c, "Сменить облик можно только у Алтаря Отражений", "warn");
      const res = switchForm(p.ch, (m as Partial<FormSwitchMsg>).form);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.onFormChanged(p);
      this.toast(c, `Облик: ${viewOf(p.ch).form.name}`, "good");
    });

    this.setSimulationInterval((dt) => {
      try {
        this.tick(dt);
      } catch (e) {
        // ошибка в одном тике не должна ронять процесс со всеми зонами
        console.error(`[zone ${this.zone.id}] tick error`, e);
      }
    }, TICK_MS);
  }

  /**
   * Регистрация обработчика сообщения: проверяет, что игрок в комнате и сообщение — объект,
   * ограничивает частоту и ловит исключения. Один сбойный обработчик не роняет сервер.
   */
  private handle(type: string, fn: (c: Client, p: PlayerEnt, m: Record<string, unknown>) => void) {
    this.onMessage(type, (c: Client, m: unknown) => {
      const p = this.players.get(c.sessionId);
      if (!p || !isObj(m)) return;
      if (!p.msgLimiter.take()) return;
      try {
        fn(c, p, m);
      } catch (e) {
        console.error(`[zone ${this.zone.id}] message "${type}" from ${p.ch.userId} failed`, e);
      }
    });
  }

  onAuth(_client: Client, options: JoinOptions, request?: IncomingMessage): AuthData | false {
    const ip = clientIp(request);
    if (!joinLimiter.take(ip)) return false;
    const auth = authenticate(isObj(options) ? options : ({} as JoinOptions));
    if (!auth) return false;
    const ch = store.getOrCreate(auth, options?.gender, ip);
    if (!ch) return false;
    // В стартовую зону можно всегда, в остальные — только по переходу через портал/вход в данж
    if (this.zone.id !== START_ZONE_ID && ch.pendingTransfer?.zoneId !== this.zone.id) return false;
    return { auth, ch };
  }

  onJoin(client: Client, _options: JoinOptions, data: AuthData) {
    const ch = data.ch;
    let pos = this.zone.spawnPoints.default;
    if (ch.pendingTransfer && ch.pendingTransfer.zoneId === this.zone.id) {
      pos = this.zone.spawnPoints[ch.pendingTransfer.spawnKey] || pos;
    }
    ch.pendingTransfer = null;
    const derived = derivedOf(ch);
    const start = moveWithCollision(this.zone, pos.x + rand(-1, 1), pos.z + rand(-1, 1), 0, 0, 0);
    let hp = ch.hp ?? derived.maxHp;
    if (hp <= 0) hp = derived.maxHp * RESPAWN_HP_PCT;
    const now = Date.now();
    const p: PlayerEnt = {
      id: client.sessionId,
      client,
      ch,
      x: start.x,
      z: start.z,
      rot: Math.PI,
      dx: 0,
      dz: 0,
      seq: 0,
      forceSeq: 0,
      lastMoveAt: now,
      moveBudget: moveBudgetCap(derived.moveSpeed),
      msgLimiter: new RateLimiter(MSG_BURST, MSG_PER_SEC, now),
      hp: Math.min(hp, derived.maxHp),
      mp: Math.min(ch.mp ?? derived.maxMp, derived.maxMp),
      derived,
      weight: weightOf(ch),
      held: heldModels(ch),
      targetId: null,
      nextAttackAt: 0,
      cooldowns: new Map(),
      seqIndex: 0,
      deck: [],
      discard: [],
      buffs: [],
      anim: "idle",
      animUntil: 0,
      lastCombatAt: 0,
      dirty: false,
      lastPotionAt: 0,
      lootToastAt: new Map(),
    };
    this.resetRotationState(p);
    // Один аккаунт — одна сущность в мире: прежняя (другая зона, вторая вкладка) убирается из симуляции
    claimSession(ch.userId, this, client.sessionId);
    this.players.set(client.sessionId, p);
    client.send(MSG.INIT, { selfId: client.sessionId, zoneId: this.zone.id, character: viewOf(ch) });
  }

  onLeave(client: Client) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    // HP/MP сохраняем, только если эта сессия всё ещё основная (иначе перезапишем свежие данные старыми)
    if (isActiveSession(p.ch.userId, client.sessionId)) {
      p.ch.hp = p.hp;
      p.ch.mp = p.mp;
    }
    releaseSession(p.ch.userId, client.sessionId);
    store.touch(p.ch.userId);
    this.players.delete(client.sessionId);
    this.forgetPlayer(p.id);
  }

  /** Аккаунт вошёл в другом месте: убираем сущность сразу, соединение закрываем чуть позже */
  detachSession(sessionId: string) {
    const p = this.players.get(sessionId);
    if (!p) return;
    this.players.delete(sessionId);
    this.forgetPlayer(p.id);
    const client = p.client;
    // при переходе между зонами клиент сам выйдет из старой комнаты; если нет — закрываем
    this.clock.setTimeout(() => {
      if (this.clients.includes(client)) client.leave(CLOSE_SESSION_REPLACED);
    }, 5000);
  }

  // ---------------- Сообщения ----------------

  private toast(c: Client, text: string, kind: ToastMsg["kind"] = "info") {
    c.send(MSG.TOAST, { text, kind } satisfies ToastMsg);
  }

  private onInput(_c: Client, p: PlayerEnt, m: InputMsg) {
    let dx = Number(m.dx) || 0;
    let dz = Number(m.dz) || 0;
    const len = Math.hypot(dx, dz);
    if (len < 0.15) {
      dx = 0;
      dz = 0;
    } else if (len > 1) {
      dx /= len;
      dz /= len;
    }
    p.dx = dx;
    p.dz = dz;
    p.seq = Number(m.seq) || p.seq;

    // Позиция от клиента: принимаем в пределах бюджета пути и без прохода сквозь препятствия, иначе — коррекция
    const px = p.x;
    const pz = p.z;
    const res = applyClientMove(this.zone, p, m.x, m.z, this.moveSpeed(p), Date.now());
    if (res === "accepted") p.rot = Math.atan2(p.x - px, p.z - pz);
    else if (res === "rejected") p.forceSeq++;
  }

  private moveSpeed(p: PlayerEnt) {
    const overweight = p.weight > p.derived.maxWeight * OVERWEIGHT_THRESHOLD;
    return p.derived.moveSpeed * (overweight ? OVERWEIGHT_SPEED_MULT : 1);
  }

  private onInteract(c: Client, p: PlayerEnt, m: InteractMsg) {
    const it = this.zone.interactables.find((i) => i.id === m.id);
    if (!it) return;
    if (dist2(p.x, p.z, it.x, it.z) > (it.radius + 1) ** 2) return this.toast(c, "Слишком далеко", "warn");
    const now = Date.now();
    switch (it.type) {
      case "campfire":
        if (now - p.lastCombatAt < OUT_OF_COMBAT_MS) return this.toast(c, "Нельзя отдыхать в бою", "warn");
        p.hp = p.derived.maxHp;
        p.mp = p.derived.maxMp;
        this.toast(c, "Силы восстановлены. Точка возрождения сохранена", "good");
        break;
      case "portal":
      case "dungeon_entrance": {
        const target = it.targetZone ? getZone(it.targetZone) : undefined;
        if (!target) return;
        p.ch.pendingTransfer = { zoneId: target.id, spawnKey: it.targetSpawn || "default" };
        p.ch.hp = p.hp;
        p.ch.mp = p.mp;
        c.send(MSG.TRANSFER, { zoneId: target.id, create: !!target.instanced });
        break;
      }
      case "merchant":
        c.send(MSG.UI_OPEN, { panel: "shop", shop: it.shop || [] });
        break;
      case "stash":
        c.send(MSG.UI_OPEN, { panel: "stash" });
        break;
      case "altar":
        c.send(MSG.UI_OPEN, { panel: "altar" });
        break;
    }
  }

  private onUseItem(c: Client, p: PlayerEnt, m: InvUseMsg) {
    if (p.hp <= 0) return;
    const inst = formItems(p.ch).find((i) => i.id === m.itemId);
    if (!inst) return;
    const def = hasKey(ITEMS, inst.itemId) ? ITEMS[inst.itemId] : undefined;
    if (!def?.use) return this.toast(c, "Этот предмет нельзя использовать", "warn");
    if (def.use.transform) {
      // Поглощение сущности: предмет исчезает, форма открывается и сразу принимается
      inst.qty -= 1;
      if (inst.qty <= 0) removeItem(p.ch, inst.id);
      const { isNew } = unlockForm(p.ch, def.use.transform);
      this.onFormChanged(p);
      this.toast(c, isNew ? `Сосуд поглотил сущность: вы — ${viewOf(p.ch).form.name}! Вернуть облик можно у Алтаря Отражений` : `Облик: ${viewOf(p.ch).form.name}`, "good");
      return;
    }
    const now = Date.now();
    if (now - p.lastPotionAt < 1000) return;
    p.lastPotionAt = now;
    if (def.use.heal) {
      p.hp = Math.min(p.derived.maxHp, p.hp + def.use.heal);
      this.events.push({ type: "heal", t: p.id, v: def.use.heal });
    }
    if (def.use.mana) p.mp = Math.min(p.derived.maxMp, p.mp + def.use.mana);
    inst.qty -= 1;
    if (inst.qty <= 0) removeItem(p.ch, inst.id);
    this.refreshDerived(p);
    p.dirty = true;
  }

  private onShopBuy(c: Client, p: PlayerEnt, m: ShopBuyMsg) {
    const merchant = this.zone.interactables.find(
      (i) => i.type === "merchant" && dist2(p.x, p.z, i.x, i.z) <= (i.radius + 1.5) ** 2,
    );
    if (!merchant || !merchant.shop?.includes(m.itemId)) return this.toast(c, "Торговец далеко", "warn");
    const def = hasKey(ITEMS, m.itemId) ? ITEMS[m.itemId] : undefined;
    const price = def?.price ?? 0;
    if (!def || price <= 0) return;
    if (p.ch.gold < price) return this.toast(c, "Не хватает золота", "warn");
    const res = addItem(p.ch, m.itemId, 1);
    if (!res.ok) return this.toast(c, res.reason, "warn");
    p.ch.gold -= price;
    this.refreshDerived(p);
    p.dirty = true;
    this.toast(c, `Куплено: ${def.name}`, "good");
  }

  // ---------------- Вспомогательное ----------------

  private onFormChanged(p: PlayerEnt) {
    this.refreshDerived(p);
    p.hp = p.derived.maxHp;
    p.mp = p.derived.maxMp;
    p.buffs = [];
    p.cooldowns.clear();
    this.resetRotationState(p);
    p.dirty = true;
  }

  private resetRotationState(p: PlayerEnt) {
    const fs = activeForm(p.ch);
    p.seqIndex = 0;
    p.deck = fs.rotationMode === "DECK" ? shuffle(fs.rotation) : [];
    p.discard = [];
  }

  private refreshDerived(p: PlayerEnt) {
    p.derived = derivedOf(p.ch);
    p.weight = weightOf(p.ch);
    p.held = heldModels(p.ch);
    p.hp = Math.min(p.hp, p.derived.maxHp);
    p.mp = Math.min(p.mp, p.derived.maxMp);
  }

  private buffPct(p: PlayerEnt, stat: Buff["stat"]) {
    let s = 0;
    for (const b of p.buffs) if (b.stat === stat) s += b.pct;
    return s;
  }

  private forgetPlayer(id: string) {
    for (const m of this.mobs.values()) {
      m.threat.delete(id);
      if (m.targetId === id) m.targetId = null;
    }
  }

  private spawnMob(def: MobDef, spawn: MobSpawn | null, near: { x: number; z: number } | null, summoned = false, levelOverride?: number) {
    const cx = near?.x ?? spawn?.x ?? 0;
    const cz = near?.z ?? spawn?.z ?? 0;
    const rad = near ? 2 : spawn?.radius ?? 0;
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * rad;
    const pos = moveWithCollision(this.zone, cx + Math.cos(a) * d, cz + Math.sin(a) * d, 0, 0, 0, 0.45 * def.scale);
    const lvRange = spawn?.level ?? [def.baseLevel, def.baseLevel];
    const level = levelOverride ?? randInt(lvRange[0], lvRange[1]);
    const st = mobStatsAt(def, level);
    const now = Date.now();
    const m: MobEnt = {
      id: this.nextId("m"),
      def,
      level,
      x: pos.x,
      z: pos.z,
      rot: Math.random() * Math.PI * 2,
      spawn,
      homeX: pos.x,
      homeZ: pos.z,
      hp: st.maxHp,
      maxHp: st.maxHp,
      atk: st.atk,
      defense: st.def,
      exp: st.exp,
      state: "idle",
      targetId: null,
      threat: new Map(),
      nextAttackAt: 0,
      stunUntil: 0,
      dots: [],
      abilityReadyAt: new Map((def.abilities || []).map((ab) => [ab.id, now + ab.cooldownMs * 0.5])),
      castingUntil: 0,
      dead: false,
      respawnAt: null,
      removeAt: null,
      anim: "idle",
      animUntil: 0,
      summoned,
    };
    this.mobs.set(m.id, m);
    return m;
  }

  private respawnMob(m: MobEnt) {
    this.mobs.delete(m.id);
    if (m.spawn) this.spawnMob(m.def, m.spawn, null);
  }

  // ---------------- Игровой цикл ----------------

  private tick(dtMs: number) {
    const dt = Math.min(dtMs, 200) / 1000;
    const now = Date.now();

    for (const p of this.players.values()) this.updatePlayer(p, dt, now);
    for (const m of this.mobs.values()) this.updateMob(m, dt, now);
    this.updateTelegraphs(now);
    this.updateLoot(now);

    const snap: Snapshot = {
      t: now,
      p: [...this.players.values()].map((p) => ({
        id: p.id,
        n: p.ch.name,
        x: r2(p.x),
        z: r2(p.z),
        r: r2(p.rot),
        hp: Math.ceil(p.hp),
        mhp: p.derived.maxHp,
        mp: Math.floor(p.mp),
        mmp: p.derived.maxMp,
        lv: activeForm(p.ch).level,
        g: p.ch.gender,
        f: p.ch.activeForm,
        a: p.anim,
        tg: p.targetId,
        seq: p.seq,
        fs: p.forceSeq,
        w: p.held.w,
        o: p.held.o,
      })),
      m: [...this.mobs.values()].map((m) => ({
        id: m.id,
        k: m.def.id,
        x: r2(m.x),
        z: r2(m.z),
        r: r2(m.rot),
        hp: Math.max(0, Math.ceil(m.hp)),
        mhp: m.maxHp,
        lv: m.level,
        a: m.anim,
      })),
      l: [...this.loot.values()].map((l) => ({ id: l.id, i: l.itemId, q: l.qty, x: r2(l.x), z: r2(l.z) })),
      tg: [...this.telegraphs.values()].map((t) => ({
        id: t.id,
        x: r2(t.x),
        z: r2(t.z),
        rad: t.radius,
        left: Math.max(0, t.start + t.dur - now),
        dur: t.dur,
      })),
    };
    this.broadcast(MSG.SNAPSHOT, snap);
    if (this.events.length) {
      this.broadcast(MSG.EVENTS, this.events);
      this.events = [];
    }
    for (const p of this.players.values()) {
      if (p.dirty) {
        p.dirty = false;
        p.client.send(MSG.CHARACTER, viewOf(p.ch));
      }
    }
  }

  private nearestMob(x: number, z: number, radius: number): MobEnt | null {
    let best: MobEnt | null = null;
    let bd = radius * radius;
    for (const m of this.mobs.values()) {
      if (m.dead) continue;
      const d = dist2(x, z, m.x, m.z);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  private updatePlayer(p: PlayerEnt, dt: number, now: number) {
    if (p.buffs.length) p.buffs = p.buffs.filter((b) => b.until > now);
    const inCombat = now - p.lastCombatAt < OUT_OF_COMBAT_MS;
    p.hp = Math.min(p.derived.maxHp, p.hp + p.derived.hpRegen * dt * (inCombat ? 0.25 : 2));
    p.mp = Math.min(p.derived.maxMp, p.mp + p.derived.mpRegen * dt);

    // Движение считает клиент (см. onInput), здесь только анимация
    const moving = p.dx !== 0 || p.dz !== 0;
    if (moving) {
      p.rot = Math.atan2(p.dx, p.dz);
      p.anim = "run";
    } else if (p.animUntil < now) {
      p.anim = "idle";
    }

    if (this.zone.safe) {
      p.targetId = null;
      return;
    }

    // Цель: в радиусе оружия — атакуем (если включён автобой), иначе только подсвечиваем ближайшего.
    // Герой сам к монстрам не бежит.
    const reachOf = (m: MobEnt) => p.derived.range + 0.45 * m.def.scale;
    let inReach: MobEnt | null = null;
    let inReachD = Infinity;
    const cur = p.targetId ? this.mobs.get(p.targetId) : undefined;
    for (const m of this.mobs.values()) {
      if (m.dead) continue;
      const d = Math.sqrt(dist2(p.x, p.z, m.x, m.z));
      if (d <= reachOf(m) && (d < inReachD || m === cur)) {
        inReach = m;
        inReachD = m === cur ? -1 : d;
      }
    }
    const target = inReach ?? this.nearestMob(p.x, p.z, TARGET_RADIUS);
    p.targetId = target ? target.id : null;
    if (!inReach || moving || !p.ch.autoAttack) return;

    const d = Math.sqrt(dist2(p.x, p.z, inReach.x, inReach.z));
    p.rot = Math.atan2(inReach.x - p.x, inReach.z - p.z);
    if (now >= p.nextAttackAt) {
      this.playerAct(p, inReach, now, d);
      const interval = p.derived.attackIntervalMs / (1 + this.buffPct(p, "atkSpeed"));
      p.nextAttackAt = now + interval;
      p.lastCombatAt = now;
    }
  }

  /** Выбор действия: сиквенс или колода */
  private pickAction(p: PlayerEnt, now: number, dist: number, target: MobEnt): string {
    const fs = activeForm(p.ch);
    const ready = (sk: SkillDef | undefined) => {
      if (!sk) return false;
      if ((p.cooldowns.get(sk.id) || 0) > now) return false;
      if (p.mp < sk.manaCost) return false;
      if (sk.target === "enemy") {
        const range = typeof sk.range === "number" ? sk.range : p.derived.range;
        if (dist > range + 0.45 * target.def.scale) return false;
      }
      return true;
    };
    if (fs.rotationMode === "DECK") {
      if (!p.deck.length) {
        p.deck = shuffle(p.discard.length ? p.discard : fs.rotation);
        p.discard = [];
      }
      const card = p.deck.pop();
      if (!card) return "basic";
      p.discard.push(card);
      const sk = SKILLS[card];
      return sk && p.mp >= sk.manaCost ? card : "basic";
    }
    const slots = fs.rotation;
    if (!slots.length) return "basic";
    for (let i = 0; i < slots.length; i++) {
      const idx = (p.seqIndex + i) % slots.length;
      if (ready(SKILLS[slots[idx]])) {
        p.seqIndex = (idx + 1) % slots.length;
        return slots[idx];
      }
      if (i === 0 && fs.waitOnCooldown) return "basic";
    }
    return "basic";
  }

  private playerAct(p: PlayerEnt, target: MobEnt, now: number, dist: number) {
    const action = this.pickAction(p, now, dist, target);
    const atkMult = 1 + this.buffPct(p, "atk");
    const baseFor = (school: "phys" | "magic" | undefined) =>
      (school === "magic" ? p.derived.spell + p.derived.atk * 0.3 : p.derived.atk) * atkMult;

    p.anim = "attack";
    p.animUntil = now + 450;

    if (action === "basic") {
      this.damageMob(p, target, baseFor(p.derived.school), "basic", true, now);
      return;
    }
    const sk = SKILLS[action];
    p.mp -= sk.manaCost;
    if (sk.cooldownMs > 0) p.cooldowns.set(sk.id, now + sk.cooldownMs);
    if (sk.target === "self") p.anim = "cast";
    this.events.push({ type: "cast", s: p.id, k: sk.id });

    const cx = sk.target === "self" ? p.x : target.x;
    const cz = sk.target === "self" ? p.z : target.z;
    let victims: MobEnt[] = [];
    if (sk.radius) {
      for (const m of this.mobs.values()) if (!m.dead && dist2(cx, cz, m.x, m.z) <= sk.radius * sk.radius) victims.push(m);
    } else if (sk.target === "enemy") {
      victims = [target];
    }

    for (const ef of sk.effects) {
      switch (ef.type) {
        case "damage":
          for (const v of victims) this.damageMob(p, v, baseFor(ef.school) * ef.power, sk.id, true, now);
          break;
        case "dot":
          for (const v of victims) {
            if (v.dead) continue;
            v.dots.push({ sourceId: p.id, perTick: baseFor(ef.school) * ef.power, ticksLeft: ef.ticks, nextAt: now + ef.intervalMs, intervalMs: ef.intervalMs });
          }
          break;
        case "stun":
          for (const v of victims) if (!v.def.boss) v.stunUntil = now + ef.durationMs;
          break;
        case "buff":
          p.buffs = p.buffs.filter((b) => b.stat !== ef.stat);
          p.buffs.push({ stat: ef.stat, pct: ef.pct, until: now + ef.durationMs });
          break;
        case "heal": {
          const v = Math.round(p.derived.maxHp * ef.pctMaxHp);
          p.hp = Math.min(p.derived.maxHp, p.hp + v);
          this.events.push({ type: "heal", t: p.id, v });
          break;
        }
      }
    }
  }

  private damageMob(p: PlayerEnt | null, m: MobEnt, raw: number, key: string, canCrit: boolean, now: number, sourceId?: string) {
    if (m.dead) return;
    const crit = canCrit && !!p && Math.random() < p.derived.crit;
    const dmg = Math.max(1, Math.round(mitigate(raw * rand(0.9, 1.1) * (crit ? 1.5 : 1), m.defense)));
    m.hp -= dmg;
    const src = p?.id ?? sourceId ?? "";
    if (src) {
      m.threat.set(src, (m.threat.get(src) || 0) + dmg);
      if (m.state === "idle") {
        m.state = "chase";
        m.targetId = src;
      }
    }
    this.events.push({ type: "hit", s: src, t: m.id, k: key, d: dmg, c: crit });
    if (m.hp <= 0) this.killMob(m, now);
  }

  private killMob(m: MobEnt, now: number) {
    m.dead = true;
    m.hp = 0;
    m.anim = "dead";
    m.dots = [];
    m.castingUntil = 0;
    for (const [id, t] of this.telegraphs) if (t.sourceId === m.id) this.telegraphs.delete(id);
    this.events.push({ type: "death", t: m.id });
    if (m.summoned || !m.spawn || m.spawn.respawnMs == null) {
      m.respawnAt = null;
      m.removeAt = now + 3000;
    } else {
      m.respawnAt = now + m.spawn.respawnMs;
    }

    // Опыт всем участникам боя (группы — следующей итерацией)
    const rules = this.zone.expRules;
    for (const pid of m.threat.keys()) {
      const p = this.players.get(pid);
      if (!p) continue;
      const fs = activeForm(p.ch);
      let mult = levelDiffExpMult(fs.level, m.level);
      if (rules && fs.level >= rules.softCapLevel) mult *= rules.reducedMult;
      const amount = Math.round(m.exp * mult);
      if (amount <= 0) continue;
      const ups = grantExp(p.ch, amount);
      this.events.push({ type: "exp", t: p.id, v: amount });
      for (const lv of ups) this.events.push({ type: "levelup", t: p.id, lv });
      if (ups.length) {
        this.refreshDerived(p);
        p.hp = p.derived.maxHp;
        p.mp = p.derived.maxMp;
      }
      p.dirty = true;
    }
    m.threat.clear();
    this.dropLoot(m, now);
  }

  private dropLoot(m: MobEnt, now: number) {
    const table = LOOT[m.def.lootTable];
    if (!table) return;
    const drop = (itemId: string, qty: number) => {
      const a = Math.random() * Math.PI * 2;
      const d = 0.6 + Math.random() * 1.0;
      const pos = moveWithCollision(this.zone, m.x + Math.cos(a) * d, m.z + Math.sin(a) * d, 0, 0, 0, 0.2);
      const id = this.nextId("l");
      this.loot.set(id, { id, itemId, qty, x: pos.x, z: pos.z, expiresAt: now + LOOT_LIFETIME_MS });
    };
    if (Math.random() < (table.goldChance ?? 1)) drop("gold", randInt(table.gold[0], table.gold[1]));
    for (const e of table.drops) {
      if (!ITEMS[e.item] || Math.random() >= e.chance) continue;
      drop(e.item, e.qty ? randInt(e.qty[0], e.qty[1]) : 1);
    }
  }

  private updateMob(m: MobEnt, dt: number, now: number) {
    if (m.dead) {
      if (m.respawnAt && now >= m.respawnAt) this.respawnMob(m);
      else if (m.removeAt && now >= m.removeAt) this.mobs.delete(m.id);
      return;
    }
    if (m.dots.length) {
      for (const d of m.dots) {
        if (now >= d.nextAt && d.ticksLeft > 0) {
          d.ticksLeft--;
          d.nextAt += d.intervalMs;
          this.damageMob(null, m, d.perTick, "dot", false, now, d.sourceId);
          if (m.dead) return;
        }
      }
      m.dots = m.dots.filter((d) => d.ticksLeft > 0);
    }
    if (m.animUntil < now) m.anim = "idle";
    if (m.stunUntil > now || m.castingUntil > now) return;

    if (m.state === "return") {
      const d = Math.sqrt(dist2(m.x, m.z, m.homeX, m.homeZ));
      if (d < 0.4) {
        m.state = "idle";
        m.hp = m.maxHp;
        return;
      }
      this.stepMob(m, m.homeX, m.homeZ, d, m.def.moveSpeed * 1.6 * dt);
      return;
    }

    // Выбор цели: прежняя -> по угрозе -> ближайший в радиусе агро
    let target = m.targetId ? this.players.get(m.targetId) : undefined;
    if (!target || target.hp <= 0) {
      target = undefined;
      let best = -1;
      for (const [pid, th] of m.threat) {
        const p = this.players.get(pid);
        if (p && p.hp > 0 && th > best) {
          best = th;
          target = p;
        }
      }
    }
    if (!target) {
      let bd = m.def.aggroRadius ** 2;
      for (const p of this.players.values()) {
        if (p.hp <= 0) continue;
        const d = dist2(m.x, m.z, p.x, p.z);
        if (d < bd) {
          bd = d;
          target = p;
        }
      }
    }
    if (!target) {
      m.targetId = null;
      if (m.state !== "idle" || dist2(m.x, m.z, m.homeX, m.homeZ) > 1) m.state = "return";
      return;
    }
    if (dist2(m.x, m.z, m.homeX, m.homeZ) > m.def.leashRadius ** 2) {
      m.state = "return";
      m.targetId = null;
      m.threat.clear();
      return;
    }
    m.state = "chase";
    m.targetId = target.id;
    target.lastCombatAt = now;

    // Способности (боссы)
    for (const ab of m.def.abilities || []) {
      const readyAt = m.abilityReadyAt.get(ab.id) || 0;
      if (now < readyAt) continue;
      if (ab.hpBelowPct != null && m.hp / m.maxHp > ab.hpBelowPct) continue;
      m.abilityReadyAt.set(ab.id, now + ab.cooldownMs);
      if (ab.type === "aoe_telegraph") {
        const cx = ab.at === "self" ? m.x : target.x;
        const cz = ab.at === "self" ? m.z : target.z;
        const id = this.nextId("t");
        this.telegraphs.set(id, { id, x: cx, z: cz, radius: ab.radius, start: now, dur: ab.windupMs, dmg: m.atk * ab.damageMult, sourceId: m.id });
        m.castingUntil = now + ab.windupMs;
        m.anim = "cast";
        m.animUntil = now + ab.windupMs;
        return;
      }
      if (ab.type === "summon") {
        const def = getMob(ab.mobId);
        for (let i = 0; i < ab.count; i++) {
          const s = this.spawnMob(def, null, { x: m.x, z: m.z }, true, Math.max(1, m.level - 3));
          s.state = "chase";
          s.targetId = target.id;
        }
      }
    }

    const d = Math.sqrt(dist2(m.x, m.z, target.x, target.z));
    const reach = m.def.attackRange + UNIT_RADIUS;
    if (d > reach) {
      this.stepMob(m, target.x, target.z, d, Math.min(m.def.moveSpeed * dt, d - reach + 0.05));
      return;
    }
    m.rot = Math.atan2(target.x - m.x, target.z - m.z);
    if (now >= m.nextAttackAt) {
      m.nextAttackAt = now + m.def.attackIntervalMs;
      m.anim = "attack";
      m.animUntil = now + 500;
      if (Math.random() < target.derived.dodge) {
        this.events.push({ type: "hit", s: m.id, t: target.id, k: "dodge", d: 0, c: false });
        return;
      }
      this.damagePlayer(target, m.atk * rand(0.85, 1.15), m.id, "basic", now);
    }
  }

  private stepMob(m: MobEnt, tx: number, tz: number, d: number, step: number) {
    if (d < 0.001) return;
    const np = moveWithCollision(this.zone, m.x, m.z, (tx - m.x) / d, (tz - m.z) / d, step, 0.45 * m.def.scale);
    m.x = np.x;
    m.z = np.z;
    m.rot = Math.atan2(tx - m.x, tz - m.z);
    m.anim = "run";
  }

  private damagePlayer(p: PlayerEnt, raw: number, sourceId: string, key: string, now: number) {
    if (p.hp <= 0) return;
    const def = p.derived.def * (1 + this.buffPct(p, "def"));
    const dmg = Math.max(1, Math.round(mitigate(raw, def)));
    p.hp -= dmg;
    p.lastCombatAt = now;
    this.events.push({ type: "hit", s: sourceId, t: p.id, k: key, d: dmg, c: false });
    if (p.hp <= 0) this.playerDeath(p);
  }

  /** Смерть: −10% опыта текущего уровня, мгновенный респаун на чекпоинте с 50% HP/MP */
  private playerDeath(p: PlayerEnt) {
    const fs = activeForm(p.ch);
    const lost = Math.floor(fs.exp * DEATH_EXP_PENALTY);
    fs.exp -= lost;
    this.events.push({ type: "player_death", t: p.id, expLost: lost });
    const cp = this.zone.checkpoint;
    p.x = cp.x;
    p.z = cp.z;
    p.forceSeq++;
    p.hp = Math.round(p.derived.maxHp * RESPAWN_HP_PCT);
    p.mp = Math.round(p.derived.maxMp * RESPAWN_HP_PCT);
    p.targetId = null;
    p.buffs = [];
    this.forgetPlayer(p.id);
    p.dirty = true;
  }

  private updateTelegraphs(now: number) {
    for (const [id, t] of this.telegraphs) {
      if (now < t.start + t.dur) continue;
      this.telegraphs.delete(id);
      for (const p of this.players.values()) {
        if (p.hp > 0 && dist2(p.x, p.z, t.x, t.z) <= (t.radius + UNIT_RADIUS) ** 2) {
          this.damagePlayer(p, t.dmg, t.sourceId, "aoe", now);
        }
      }
    }
  }

  private updateLoot(now: number) {
    for (const [id, l] of this.loot) {
      if (now >= l.expiresAt) {
        this.loot.delete(id);
        continue;
      }
      for (const p of this.players.values()) {
        if (p.hp <= 0 || dist2(p.x, p.z, l.x, l.z) > PICKUP_RADIUS ** 2) continue;
        if (l.itemId === "gold") {
          p.ch.gold += l.qty;
        } else {
          const res = addItem(p.ch, l.itemId, l.qty);
          if (!res.ok) {
            const last = p.lootToastAt.get(id) || 0;
            if (now - last > 4000) {
              p.lootToastAt.set(id, now);
              this.toast(p.client, res.reason, "warn");
            }
            continue;
          }
          this.refreshDerived(p);
        }
        this.loot.delete(id);
        this.events.push({ type: "pickup", t: p.id, i: l.itemId, q: l.qty });
        p.dirty = true;
        break;
      }
    }
  }
}
