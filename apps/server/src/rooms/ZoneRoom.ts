import { Room, type Client } from "colyseus";
import {
  dist2,
  getMob,
  ITEMS,
  LOOT,
  LOOT_LIFETIME_MS,
  AOI_RADIUS,
  INSTANCE_CAP,
  INSTANCE_HP_SCALE,
  MOB_WAKE_RADIUS,
  PARTY_SHARE_RADIUS,
  WORLD_CHANNEL_CAP,
  MSG,
  OUT_OF_COMBAT_MS,
  OVERWEIGHT_SPEED_MULT,
  OVERWEIGHT_THRESHOLD,
  PICKUP_RADIUS,
  RESPAWN_HP_PCT,
  DEATH_EXP_PENALTY,
  MOVE_TOLERANCE_ABS,
  MOVE_TOLERANCE_MULT,
  SKILLS,
  STAT_KEYS,
  TARGET_RADIUS,
  TICK_MS,
  UNIT_RADIUS,
  levelDiffExpMult,
  mitigate,
  mobStatsAt,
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
  type PartyInviteMsg,
  type PartyKickMsg,
  type PartyRespondMsg,
  type SetRotationMsg,
  type ShopBuyMsg,
  type SkillDef,
  type Snapshot,
  type StatAddMsg,
  type ToastMsg,
} from "@twilka/shared";
import { authenticate, type AuthResult } from "../auth";
import { getGeometry, type ZoneGeometry } from "../geometry";
import { store } from "../store";
import { parties } from "../party";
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
  /** HP без поправки на размер группы в инстансе */
  baseMaxHp: number;
  atk: number;
  defense: number;
  exp: number;
  state: "idle" | "chase" | "return";
  /** нет игроков рядом — AI не считается */
  asleep: boolean;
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
  path: [number, number][] | null;
  pathUntil: number;
  pathTx: number;
  pathTz: number;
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
}

/** занятые номера каналов открытого мира */
const usedChannels = new Set<number>();

/** Снапшот-объект с позицией — для фильтра по видимости */
type Positioned = { x: number; z: number };

export class ZoneRoom extends Room {
  zone!: ZoneGeometry;
  players = new Map<string, PlayerEnt>();
  mobs = new Map<string, MobEnt>();
  loot = new Map<string, LootEnt>();
  telegraphs = new Map<string, TelegraphEnt>();
  events: GameEvent[] = [];
  private idSeq = 0;
  /** номер канала (только открытый мир) */
  channel: number | null = null;
  /** множитель HP мобов инстанса — по числу игроков */
  hpMult = 1;

  private nextId(prefix: string) {
    return `${prefix}${++this.idSeq}`;
  }

  onCreate(options: { zoneId: string; instanceKey?: string }) {
    const zone = getGeometry(options.zoneId);
    if (!zone) throw new Error(`Unknown zone ${options.zoneId}`);
    this.zone = zone;
    if (zone.instanced) {
      this.maxClients = INSTANCE_CAP;
    } else {
      this.maxClients = WORLD_CHANNEL_CAP;
      let ch = 1;
      while (usedChannels.has(ch)) ch++;
      usedChannels.add(ch);
      this.channel = ch;
    }
    this.setMetadata({ zoneId: zone.id, channel: this.channel, instanceKey: options.instanceKey ?? null });

    for (const sp of zone.mobSpawns) {
      for (let i = 0; i < sp.count; i++) this.spawnMob(getMob(sp.mobId), sp, null);
    }

    this.onMessage(MSG.INPUT, (c, m: InputMsg) => this.onInput(c, m));
    this.onMessage(MSG.AUTO_ATTACK, (c, m: AutoAttackMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p) return;
      p.ch.autoAttack = !!m?.on;
      p.dirty = true;
    });
    this.onMessage(MSG.INTERACT, (c, m: InteractMsg) => this.onInteract(c, m));
    this.onMessage(MSG.SET_ROTATION, (c, m: SetRotationMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = setRotation(p.ch, m.mode, m.slots, m.waitOnCooldown);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.resetRotationState(p);
      p.dirty = true;
      this.toast(c, "Ротация сохранена", "good");
    });
    this.onMessage(MSG.INV_MOVE, (c, m: InvMoveMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = m.to === "EQUIPPED" ? equipItem(p.ch, m.itemId, m.slot) : moveToBackpack(p.ch, m.itemId, m.x, m.y);
      if (!res.ok) this.toast(c, res.reason, "warn");
      this.refreshDerived(p);
      p.dirty = true;
    });
    this.onMessage(MSG.INV_USE, (c, m: InvUseMsg) => this.onUseItem(c, m));
    this.onMessage(MSG.SHOP_BUY, (c, m: ShopBuyMsg) => this.onShopBuy(c, m));
    this.onMessage(MSG.STAT_ADD, (c, m: StatAddMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m || !STAT_KEYS.includes(m.stat)) return;
      const fs = activeForm(p.ch);
      if (fs.statPoints <= 0) return;
      fs.statPoints--;
      fs.allocated[m.stat] = (fs.allocated[m.stat] || 0) + 1;
      this.refreshDerived(p);
      p.dirty = true;
    });

    this.onMessage(MSG.FORM_SWITCH, (c, m: FormSwitchMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const altar = this.zone.interactables.find((i) => i.type === "altar" && dist2(p.x, p.z, i.x, i.z) <= (i.radius + 1.5) ** 2);
      if (!altar) return this.toast(c, "Сменить облик можно только у Алтаря Отражений", "warn");
      const res = switchForm(p.ch, m.form);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.onFormChanged(p);
      this.toast(c, `Облик: ${viewOf(p.ch).form.name}`, "good");
    });

    // ---- группа ----
    this.onMessage(MSG.PARTY_INVITE, (c, m: PartyInviteMsg) => {
      const p = this.players.get(c.sessionId);
      const t = m && this.players.get(m.targetId);
      if (!p || !t) return;
      const res = parties.invite(p.ch.userId, t.ch.userId);
      this.toast(c, res.ok ? `Приглашение отправлено: ${t.ch.name}` : res.reason, res.ok ? "info" : "warn");
    });
    this.onMessage(MSG.PARTY_RESPOND, (c, m: PartyRespondMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = parties.respond(p.ch.userId, m.inviteId, !!m.accept);
      if (!res.ok) this.toast(c, res.reason, "warn");
    });
    this.onMessage(MSG.PARTY_LEAVE, (c) => {
      const p = this.players.get(c.sessionId);
      if (p) parties.leave(p.ch.userId);
    });
    this.onMessage(MSG.PARTY_KICK, (c, m: PartyKickMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = parties.kick(p.ch.userId, m.userId);
      if (!res.ok) this.toast(c, res.reason, "warn");
    });

    this.setSimulationInterval((dt) => this.tick(dt), TICK_MS);
  }

  onDispose() {
    if (this.channel != null) usedChannels.delete(this.channel);
  }

  /** Инстанс: HP мобов по числу игроков (×1 / ×1.8 / ×2.5 / ×3.2), процент здоровья сохраняется */
  private rescale() {
    if (!this.zone.instanced) return;
    const n = Math.max(1, Math.min(INSTANCE_HP_SCALE.length, this.players.size));
    const mult = INSTANCE_HP_SCALE[n - 1];
    if (mult === this.hpMult) return;
    this.hpMult = mult;
    for (const m of this.mobs.values()) {
      if (m.summoned) continue;
      const pct = m.dead ? 1 : m.hp / m.maxHp;
      m.maxHp = Math.round(m.baseMaxHp * mult);
      if (!m.dead) m.hp = Math.max(1, Math.round(m.maxHp * pct));
    }
  }

  onAuth(_client: Client, options: JoinOptions): AuthData | false {
    const auth = authenticate(options || ({} as JoinOptions));
    return auth ? { auth } : false;
  }

  onJoin(client: Client, options: JoinOptions, data: AuthData) {
    const ch = store.getOrCreate(data.auth, options?.gender);
    // Повторный вход тем же аккаунтом в эту комнату — убираем старую сущность
    for (const [id, other] of this.players) {
      if (other.ch.userId === ch.userId) {
        this.players.delete(id);
        other.client.leave();
      }
    }
    let pos = this.zone.spawnPoint();
    if (ch.pendingTransfer && ch.pendingTransfer.zoneId === this.zone.id) {
      pos = this.zone.spawnPoint(ch.pendingTransfer.spawnKey);
    }
    ch.pendingTransfer = null;
    const derived = derivedOf(ch);
    let start = { x: pos.x + rand(-1, 1), z: pos.z + rand(-1, 1) };
    if (!this.zone.isFree(start.x, start.z)) start = { x: pos.x, z: pos.z };
    let hp = ch.hp ?? derived.maxHp;
    if (hp <= 0) hp = derived.maxHp * RESPAWN_HP_PCT;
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
      lastMoveAt: Date.now(),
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
    this.players.set(client.sessionId, p);
    client.send(MSG.INIT, { selfId: client.sessionId, zoneId: this.zone.id, character: viewOf(ch), channel: this.channel });
    parties.register({
      userId: ch.userId,
      name: ch.name,
      roomId: this.roomId,
      zoneId: this.zone.id,
      sid: client.sessionId,
      send: (type, msg) => client.send(type, msg),
      stats: () => ({
        form: p.ch.activeForm,
        level: activeForm(p.ch).level,
        hp: Math.ceil(p.hp),
        mhp: p.derived.maxHp,
        mp: Math.floor(p.mp),
        mmp: p.derived.maxMp,
        x: p.x,
        z: p.z,
      }),
    });
    this.rescale();
  }

  onLeave(client: Client) {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    p.ch.hp = p.hp;
    p.ch.mp = p.mp;
    this.players.delete(client.sessionId);
    this.forgetPlayer(p.id);
    parties.unregister(p.ch.userId, client.sessionId);
    this.rescale();
  }

  // ---------------- Сообщения ----------------

  private toast(c: Client, text: string, kind: ToastMsg["kind"] = "info") {
    c.send(MSG.TOAST, { text, kind } satisfies ToastMsg);
  }

  private onInput(c: Client, m: InputMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m) return;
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

    // Позиция от клиента: принимаем, если скорость правдоподобна и точка свободна, иначе — коррекция
    const mx = Number(m.x);
    const mz = Number(m.z);
    const now = Date.now();
    if (Number.isFinite(mx) && Number.isFinite(mz)) {
      const elapsed = Math.min(1, (now - p.lastMoveAt) / 1000);
      const maxDist = this.moveSpeed(p) * this.zone.speedMult(p.x, p.z) * elapsed * MOVE_TOLERANCE_MULT + MOVE_TOLERANCE_ABS;
      const d = Math.hypot(mx - p.x, mz - p.z);
      if (d <= maxDist && this.zone.isFree(mx, mz)) {
        if (d > 0.01) p.rot = Math.atan2(mx - p.x, mz - p.z);
        p.x = mx;
        p.z = mz;
      } else if (d > 0.05) {
        p.forceSeq++;
      }
    }
    p.lastMoveAt = now;
  }

  private moveSpeed(p: PlayerEnt) {
    const overweight = p.weight > p.derived.maxWeight * OVERWEIGHT_THRESHOLD;
    return p.derived.moveSpeed * (overweight ? OVERWEIGHT_SPEED_MULT : 1);
  }

  private onInteract(c: Client, m: InteractMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m) return;
    const it = this.zone.interactables.find((i) => i.id === m.id);
    if (!it) return;
    if (dist2(p.x, p.z, it.x, it.z) > (it.radius + 1) ** 2) return this.toast(c, "Слишком далеко", "warn");
    const now = Date.now();
    switch (it.type) {
      case "campfire":
        if (now - p.lastCombatAt < OUT_OF_COMBAT_MS) return this.toast(c, "Нельзя отдыхать в бою", "warn");
        p.hp = p.derived.maxHp;
        p.mp = p.derived.maxMp;
        // точка возрождения — рядом с этим костром
        p.ch.checkpoint = { zoneId: this.zone.id, x: it.x + 1.5, z: it.z + 1.5 };
        this.toast(c, "Силы восстановлены. Точка возрождения сохранена", "good");
        break;
      case "portal":
      case "dungeon_entrance": {
        const target = it.targetZone ? getGeometry(it.targetZone) : undefined;
        if (!target) return;
        p.ch.pendingTransfer = { zoneId: target.id, spawnKey: it.targetSpawn || "default" };
        p.ch.hp = p.hp;
        p.ch.mp = p.mp;
        if (target.instanced) {
          // группа попадает в один инстанс (до 4), соло — в личный
          const party = parties.partyOf(p.ch.userId);
          const instanceKey = party ? `party:${party.id}` : `solo:${p.ch.userId}`;
          c.send(MSG.TRANSFER, { zoneId: target.id, create: false, instanceKey });
        } else {
          c.send(MSG.TRANSFER, { zoneId: target.id, create: false });
        }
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

  private onUseItem(c: Client, m: InvUseMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m || p.hp <= 0) return;
    const inst = formItems(p.ch).find((i) => i.id === m.itemId);
    if (!inst) return;
    const def = ITEMS[inst.itemId];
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

  private onShopBuy(c: Client, m: ShopBuyMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m) return;
    const merchant = this.zone.interactables.find(
      (i) => i.type === "merchant" && dist2(p.x, p.z, i.x, i.z) <= (i.radius + 1.5) ** 2,
    );
    if (!merchant || !merchant.shop?.includes(m.itemId)) return this.toast(c, "Торговец далеко", "warn");
    const def = ITEMS[m.itemId];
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
    let pos = { x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d };
    if (!this.zone.isFree(pos.x, pos.z, 0.45 * def.scale)) pos = { x: cx, z: cz };
    const lvRange = spawn?.level ?? [def.baseLevel, def.baseLevel];
    const level = levelOverride ?? randInt(lvRange[0], lvRange[1]);
    const st = mobStatsAt(def, level);
    const now = Date.now();
    const hpMult = summoned ? 1 : this.hpMult;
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
      hp: Math.round(st.maxHp * hpMult),
      maxHp: Math.round(st.maxHp * hpMult),
      baseMaxHp: st.maxHp,
      atk: st.atk,
      defense: st.def,
      exp: st.exp,
      state: "idle",
      asleep: false,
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
      path: null,
      pathUntil: 0,
      pathTx: 0,
      pathTz: 0,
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
    for (const m of this.mobs.values()) {
      if (!m.dead && this.sleepCheck(m)) continue;
      this.updateMob(m, dt, now);
    }
    this.updateTelegraphs(now);
    this.updateLoot(now);

    // ---- снапшот: собираем один раз, каждому клиенту — только то, что рядом (AOI)
    const players = [...this.players.values()].map((p) => ({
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
    }));
    const mobs = [...this.mobs.values()]
      .filter((m) => !m.asleep)
      .map((m) => ({
        id: m.id,
        k: m.def.id,
        x: r2(m.x),
        z: r2(m.z),
        r: r2(m.rot),
        hp: Math.max(0, Math.ceil(m.hp)),
        mhp: m.maxHp,
        lv: m.level,
        a: m.anim,
      }));
    const loot = [...this.loot.values()].map((l) => ({ id: l.id, i: l.itemId, q: l.qty, x: r2(l.x), z: r2(l.z) }));
    const teles = [...this.telegraphs.values()].map((t) => ({
      id: t.id,
      x: r2(t.x),
      z: r2(t.z),
      rad: t.radius,
      left: Math.max(0, t.start + t.dur - now),
      dur: t.dur,
    }));
    const posOf = new Map<string, Positioned>();
    for (const p of players) posOf.set(p.id, p);
    for (const m of mobs) posOf.set(m.id, m);
    const R2 = AOI_RADIUS * AOI_RADIUS;
    for (const viewer of this.players.values()) {
      const near = (o: Positioned) => dist2(viewer.x, viewer.z, o.x, o.z) <= R2;
      const snap: Snapshot = {
        t: now,
        p: players.filter((o) => o.id === viewer.id || near(o)),
        m: mobs.filter(near),
        l: loot.filter(near),
        tg: teles.filter((t) => dist2(viewer.x, viewer.z, t.x, t.z) <= (AOI_RADIUS + t.rad) ** 2),
      };
      viewer.client.send(MSG.SNAPSHOT, snap);
      if (this.events.length) {
        const evs = this.events.filter((e) => {
          const ids = "s" in e ? [e.s, (e as { t?: string }).t] : [(e as { t: string }).t];
          return ids.some((id) => id === viewer.id || (id != null && posOf.has(id) && near(posOf.get(id)!)));
        });
        if (evs.length) viewer.client.send(MSG.EVENTS, evs);
      }
    }
    this.events = [];
    for (const p of this.players.values()) {
      if (p.dirty) {
        p.dirty = false;
        p.client.send(MSG.CHARACTER, viewOf(p.ch));
      }
    }
  }

  /**
   * Сон моба: если ни одного игрока в MOB_WAKE_RADIUS, AI не считается.
   * Засыпая, моб бросает погоню и мгновенно возвращается домой с полным HP —
   * так он не «тащится» за игроком до деревни. true — моб спит.
   */
  private sleepCheck(m: MobEnt): boolean {
    const R2 = MOB_WAKE_RADIUS * MOB_WAKE_RADIUS;
    let awake = false;
    for (const p of this.players.values()) {
      if (dist2(p.x, p.z, m.x, m.z) <= R2 || dist2(p.x, p.z, m.homeX, m.homeZ) <= R2) {
        awake = true;
        break;
      }
    }
    if (awake) {
      m.asleep = false;
      return false;
    }
    if (!m.asleep) {
      m.asleep = true;
      if (m.summoned) {
        this.mobs.delete(m.id);
        return true;
      }
      m.x = m.homeX;
      m.z = m.homeZ;
      m.hp = m.maxHp;
      m.state = "idle";
      m.targetId = null;
      m.threat.clear();
      m.dots = [];
      m.path = null;
      m.castingUntil = 0;
      m.anim = "idle";
      for (const [id, t] of this.telegraphs) if (t.sourceId === m.id) this.telegraphs.delete(id);
    }
    return true;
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

    if (this.zone.safeAt(p.x, p.z)) {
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

    // Опыт: всем участникам боя и их союзникам по группе поблизости
    const rules = this.zone.expRules;
    const recipients = new Set<string>();
    const byUser = new Map<string, PlayerEnt>();
    for (const pl of this.players.values()) byUser.set(pl.ch.userId, pl);
    for (const pid of m.threat.keys()) {
      const p = this.players.get(pid);
      if (!p) continue;
      recipients.add(p.id);
      for (const uid of parties.mates(p.ch.userId)) {
        const mate = byUser.get(uid);
        if (mate && mate.hp > 0 && dist2(mate.x, mate.z, m.x, m.z) <= PARTY_SHARE_RADIUS ** 2) recipients.add(mate.id);
      }
    }
    for (const pid of recipients) {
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
      let pos = { x: m.x + Math.cos(a) * d, z: m.z + Math.sin(a) * d };
      if (!this.zone.isFree(pos.x, pos.z, 0.2)) pos = { x: m.x, z: m.z };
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
        // в инстансе на каждого дополнительного игрока — ещё один миньон в волне
        const extra = this.zone.instanced ? Math.max(0, Math.min(this.players.size, INSTANCE_HP_SCALE.length) - 1) : 0;
        for (let i = 0; i < ab.count + extra; i++) {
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
    // в открытом мире — обход препятствий по A*, если напрямую не пройти
    let gx = tx, gz = tz;
    const geo = this.zone;
    if (geo.findPath && geo.lineClear && !geo.lineClear(m.x, m.z, tx, tz)) {
      const now = Date.now();
      const stale = !m.path || now > m.pathUntil || Math.hypot(m.pathTx - tx, m.pathTz - tz) > 2;
      if (stale) {
        m.path = geo.findPath(m.x, m.z, tx, tz);
        m.pathUntil = now + 800;
        m.pathTx = tx;
        m.pathTz = tz;
      }
      while (m.path && m.path.length && Math.hypot(m.path[0][0] - m.x, m.path[0][1] - m.z) < 0.4) m.path.shift();
      if (m.path && m.path.length) [gx, gz] = m.path[0];
    } else m.path = null;
    const gd = Math.hypot(gx - m.x, gz - m.z) || 0.0001;
    const np = geo.move(m.x, m.z, (gx - m.x) / gd, (gz - m.z) / gd, Math.min(step, gd + 0.05) * geo.speedMult(m.x, m.z), 0.45 * m.def.scale);
    m.x = np.x;
    m.z = np.z;
    m.rot = Math.atan2(gx - m.x, gz - m.z);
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
    const cp = p.ch.checkpoint && p.ch.checkpoint.zoneId === this.zone.id ? p.ch.checkpoint : this.zone.defaultCheckpoint();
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
