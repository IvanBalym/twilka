import { Room, type Client } from "colyseus";
import {
  dist2,
  cardOf,
  CombatTimeline,
  QUESTS,
  acceptQuest,
  abandonQuest,
  turnInQuest,
  onKill as questOnKill,
  type QuestMsg,
  effectiveDelay,
  getForm,
  getMob,
  HASTE_MIN_DELAY_MS,
  ITEMS,
  LOOT,
  LOOT_LIFETIME_MS,
  DROPPED_LIFETIME_MS,
  isKeyItem,
  sellPriceEach,
  tierOf,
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
  SIGHT_RANGE,
  SKILLS,
  TARGET_RADIUS,
  TICK_MS,
  UNIT_RADIUS,
  CAST_SLOW_MAX_MS,
  CAST_SLOW_MULT,
  STATUS_TICK_MS,
  BLEED_TICK_AD,
  POISON_TICK_PER_STACK,
  POISON_MAX_STACKS,
  MOD_BUFFER_MAX,
  SEQ_SOFT_CAP,
  SEQ_OVERFLOW_DELAY,
  BURN_TICK_PER,
  BURN_MS,
  CHILL_MS,
  CHILL_SLOW_PER_STACK,
  CHILL_MAX_STACKS,
  FREEZE_MS,
  ACID_MS,
  ACID_ARMOR_MULT,
  OILED_MS,
  CC_IMMUNE_MS,
  SHATTER_MULT,
  FLASHFIRE_DMG,
  FLASHFIRE_RADIUS,
  BLAST_DMG,
  ELEMENT_STATUS,
  isElement,
  modApplies,
  skillKind,
  skillTags,
  type Element,
  type ModSpec,
  type SkillTag,
  type SurfaceSnap,
  levelDiffExpMult,
  mitigate,
  mobStatsAt,
  type Anim,
  type AutoAttackMsg,
  type FinalStats,
  type FormSwitchMsg,
  type FormType,
  type GameEvent,
  type GridResult,
  type InteractMsg,
  type InputMsg,
  type InvMoveMsg,
  type InvMergeMsg,
  type SkillModTotal,
  COMBO_WINDOW_MS,
  type TalentFlag,
  type InvUseMsg,
  type JoinOptions,
  type MobDef,
  type MobSpawn,
  type PartyInviteMsg,
  type PartyKickMsg,
  type PartyRespondMsg,
  type SetDeckMsg,
  type SetSequenceMsg,
  type ShopBuyMsg,
  type ShopSellMsg,
  type InvDropMsg,
  type SkillDef,
  type Snapshot,
  type StatId,
  type StatusId,
  type TalentLearnMsg,
  type TalentApplyMsg,
  type TimelineMsg,
  type ToastMsg,
} from "@twilka/shared";
import { authenticate, type AuthResult } from "../auth";
import { getGeometry, type ZoneGeometry } from "../geometry";
import { store } from "../store";
import { parties } from "../party";
import {
  activeForm,
  addItem,
  changeProfession,
  formItems,
  grantExp,
  gridOf,
  heldModels,
  allSkillMods,
  allTalentFlags,
  memoryCards,
  learnTalent,
  mergeItems,
  moveItem,
  removeItem,
  resetTalents,
  applyTalents,
  ritualForms,
  setDeck,
  setSequence,
  skillPool,
  statsOf,
  switchForm,
  unlockForm,
  viewOf,
  weightOf,
  type Character,
} from "../character";

/** dev only (tools/shots): accept any client position, so the capture script can put the hero anywhere */
const DEV_TELEPORT = process.env.DEV_TELEPORT === "1";

interface Buff {
  stat: StatId;
  value: number;
  until: number;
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
  /** mob id → until when it stays visible after leaving line of sight (seesMob) */
  seenUntil?: Map<string, number>;
  lastMoveAt: number;
  hp: number;
  mp: number;
  /** итоговые статы без временных баффов */
  derived: FinalStats;
  grid: GridResult;
  /** скиллы Сиквенса, доступные сейчас (таланты + синергии) */
  available: Set<string>;
  /** модификаторы скиллов от талантов */
  skillMods: Record<string, SkillModTotal>;
  /** последний action (для комбо): теги и время */
  lastAction: { tags: string[]; at: number } | null;
  /** особые механики талантов (docs/COMBAT.md §16) */
  flags: Set<TalentFlag>;
  /** Last Breath уже сработал в этом бою */
  cheatUsed: boolean;
  weight: number;
  held: { w: string; o: string; auras: string[] };
  targetId: string | null;
  cooldowns: Map<string, number>;
  /** очередь «Боевого Ритуала» */
  tl: CombatTimeline;
  tlActive: boolean;
  readyAt: number;
  lastDelay: number;
  waiting: TimelineMsg["waiting"];
  tlKey: string;
  /** «Рывок времени»: следующий скилл без задержки */
  resetNext: boolean;
  /** модификаторы, ждущие следующий action (docs/COMBAT.md §2) */
  modBuf: { id: string; spec: ModSpec }[];
  castSlowUntil: number;
  /** скорость для проверки движения: после замедления старая ещё 700 мс допустима (задержка сети) */
  curSpeed: number;
  prevSpeed: number;
  prevSpeedUntil: number;
  buffs: Buff[];
  anim: Anim;
  animUntil: number;
  lastCombatAt: number;
  dirty: boolean;
  lastPotionAt: number;
  lootToastAt: Map<string, number>;
}

interface StatusEnt {
  until: number;
  stacks: number;
  pct: number;
  perTick: number;
  nextTick: number;
  sourceId: string;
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
  /** иммунитет к контролю (Stun/Freeze) до этого момента */
  ccImmuneUntil: number;
  /** последняя вспышка (Flashfire) по этому мобу — одна за FLASH_ICD_MS, чтобы ковёр огня не множил урон */
  flashAt?: number;
  statuses: Map<StatusId, StatusEnt>;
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

/** Поверхность стихии на земле (бывшая ядовитая лужа «Прыжка в тень» — это Poison) */
interface SurfaceEnt {
  id: string;
  el: Element;
  x: number;
  z: number;
  r: number;
  until: number;
  nextTick: number;
  /** стаки яда за тик (Poison) */
  stacks: number;
  sourceId: string;
}

/** что применяется к каждому задетому врагу при касте (теги, моды) */
interface HitCtx {
  tags: SkillTag[];
  statuses: { status: StatusId; durationMs: number; stacks?: number }[];
  /** Momentum: отбросить задетых от героя */
  knock?: boolean;
}

const MAX_SURFACES = 40;
const FLASH_ICD_MS = 600;

interface LootEnt {
  id: string;
  itemId: string; // или "gold"
  qty: number;
  x: number;
  z: number;
  expiresAt: number;
  /** ранг выброшенного снаряжения — сохраняется при подборе */
  tier?: number;
  /** кто выбросил: ему не подбирать, пока не отойдёт (иначе предмет сразу вернётся в рюкзак) */
  blockedFor?: string;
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
  surfaces: SurfaceEnt[] = [];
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
    this.onMessage(MSG.SET_SEQUENCE, (c, m: SetSequenceMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = setSequence(p.ch, m.slots);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.rebuildTimeline(p);
      p.dirty = true;
      this.toast(c, "Ritual saved", "good", "ritual_saved");
    });
    this.onMessage(MSG.SET_DECK, (c, m: SetDeckMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = setDeck(p.ch, m.cards);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.rebuildTimeline(p);
      p.dirty = true;
      this.toast(c, "Deck saved", "good", "deck_saved");
    });
    this.onMessage(MSG.INV_MOVE, (c, m: InvMoveMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = moveItem(p.ch, m.itemId, m.to, m.x, m.y, m.rot);
      if (!res.ok) this.toast(c, res.reason, "warn");
      this.refreshDerived(p);
      p.dirty = true;
    });
    this.onMessage(MSG.INV_MERGE, (c, m: InvMergeMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = mergeItems(p.ch, m.from, m.into);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.refreshDerived(p);
      p.dirty = true;
    });
    this.onMessage(MSG.INV_USE, (c, m: InvUseMsg) => this.onUseItem(c, m));
    this.onMessage(MSG.SHOP_BUY, (c, m: ShopBuyMsg) => this.onShopBuy(c, m));
    this.onMessage(MSG.SHOP_SELL, (c, m: ShopSellMsg) => this.onShopSell(c, m));
    this.onMessage(MSG.INV_DROP, (c, m: InvDropMsg) => this.onDropItem(c, m));
    this.onMessage(MSG.TALENT_LEARN, (c, m: TalentLearnMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = learnTalent(p.ch, m.id);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.refreshDerived(p);
      this.rebuildTimeline(p);
      p.dirty = true;
    });
    this.onMessage(MSG.QUEST_ACCEPT, (c, m: QuestMsg) => this.onQuestAccept(c, m));
    this.onMessage(MSG.QUEST_TURNIN, (c, m: QuestMsg) => this.onQuestTurnIn(c, m));
    this.onMessage(MSG.QUEST_ABANDON, (c, m: QuestMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      abandonQuest(p.ch.quests, m.id);
      p.dirty = true;
    });
    this.onMessage(MSG.TALENT_APPLY, (c, m: TalentApplyMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      const res = applyTalents(p.ch, m.form, m.learned);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.refreshDerived(p);
      this.rebuildTimeline(p);
      p.dirty = true;
      this.toast(c, "Talents applied", "good", "talents_applied");
    });
    this.onMessage(MSG.TALENT_RESET, (c) => {
      const p = this.players.get(c.sessionId);
      if (!p) return;
      resetTalents(p.ch);
      this.refreshDerived(p);
      this.rebuildTimeline(p);
      p.dirty = true;
      this.toast(c, "Talents reset", "info", "talents_reset");
    });
    this.onMessage(MSG.ALTAR_RITUAL, (c, m: FormSwitchMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      if (!this.nearAltar(p)) return this.toast(c, "The ritual is performed at the Altar of Reflections", "warn", "ritual_at_altar");
      if (!ritualForms(p.ch).includes(m.form)) return this.toast(c, "You need a trophy for the ritual", "warn", "need_trophy");
      unlockForm(p.ch, m.form);
      this.onFormChanged(p);
      this.toast(c, `Ritual complete: you are ${getForm(m.form).name}. You can change back here`, "good", "ritual_complete", { form: getForm(m.form).name });
    });

    this.onMessage(MSG.FORM_SWITCH, (c, m: FormSwitchMsg) => {
      const p = this.players.get(c.sessionId);
      if (!p || !m) return;
      if (!this.nearAltar(p)) return this.toast(c, "You can change form only at the Altar of Reflections", "warn", "form_only_at_altar");
      const res = switchForm(p.ch, m.form);
      if (!res.ok) return this.toast(c, res.reason, "warn");
      this.onFormChanged(p);
      this.toast(c, `Form: ${viewOf(p.ch).form.name}`, "good", "form", { form: viewOf(p.ch).form.name });
    });

    // ---- группа ----
    this.onMessage(MSG.PARTY_INVITE, (c, m: PartyInviteMsg) => {
      const p = this.players.get(c.sessionId);
      const t = m && this.players.get(m.targetId);
      if (!p || !t) return;
      const res = parties.invite(p.ch.userId, t.ch.userId);
      this.toast(c, res.ok ? `Invite sent: ${t.ch.name}` : res.reason, res.ok ? "info" : "warn", res.ok ? "invite_sent" : undefined, { name: t.ch.name });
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
    const ch = store.getOrCreate(data.auth, options?.gender, options?.cls);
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
    const grid = gridOf(ch);
    const derived = statsOf(ch, grid);
    let start = { x: pos.x + rand(-1, 1), z: pos.z + rand(-1, 1) };
    if (!this.zone.isFree(start.x, start.z)) start = this.zone.nearestFree(pos.x, pos.z);
    let hp = ch.hp ?? derived.maxHp;
    if (hp <= 0) hp = derived.maxHp * RESPAWN_HP_PCT;
    const fs = activeForm(ch);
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
      grid,
      available: new Set(skillPool(ch, grid).filter((e) => e.available).map((e) => e.id)),
      skillMods: allSkillMods(ch),
      flags: allTalentFlags(ch),
      cheatUsed: false,
      weight: weightOf(ch),
      held: heldModels(ch, grid),
      targetId: null,
      cooldowns: new Map(),
      tl: new CombatTimeline(getForm(fs.type).rotation, getForm(fs.type).rotation === "DECK" ? fs.deck : fs.sequence),
      tlActive: false,
      readyAt: 0,
      lastDelay: 1000,
      waiting: null,
      tlKey: "",
      resetNext: false,
      modBuf: [],
      lastAction: null,
      castSlowUntil: 0,
      curSpeed: derived.moveSpeed,
      prevSpeed: derived.moveSpeed,
      prevSpeedUntil: 0,
      buffs: [],
      anim: "idle",
      animUntil: 0,
      lastCombatAt: 0,
      dirty: false,
      lastPotionAt: 0,
      lootToastAt: new Map(),
    };
    this.players.set(client.sessionId, p);
    client.send(MSG.INIT, { selfId: client.sessionId, zoneId: this.zone.id, character: viewOf(ch), channel: this.channel });
    this.sendTimeline(p, true);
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

  /** text — English fallback; key/params — client locale toast.<key> (apps/client/src/i18n) */
  private toast(c: Client, text: string, kind: ToastMsg["kind"] = "info", key?: string, params?: Record<string, string | number>) {
    c.send(MSG.TOAST, { text, kind, ...(key ? { key, params } : {}) } satisfies ToastMsg);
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
      const allowed = now < p.prevSpeedUntil ? Math.max(p.curSpeed, p.prevSpeed) : p.curSpeed;
      const maxDist = allowed * this.zone.speedMult(p.x, p.z) * elapsed * MOVE_TOLERANCE_MULT + MOVE_TOLERANCE_ABS;
      const d = Math.hypot(mx - p.x, mz - p.z);
      // a hero inside an obstacle may step out of it (NavGrid.move lets the client do the same)
      if ((DEV_TELEPORT || d <= maxDist) && (this.zone.isFree(mx, mz) || !this.zone.isFree(p.x, p.z))) {
        if (d > 0.01) p.rot = Math.atan2(mx - p.x, mz - p.z);
        p.x = mx;
        p.z = mz;
      } else if (d > 0.05) {
        p.forceSeq++;
      }
    }
    p.lastMoveAt = now;
  }

  /** Текущая скорость бега: статы × баффы × бой × каст × перегруз */
  private moveSpeed(p: PlayerEnt, now = Date.now()) {
    const overweight = p.weight > p.derived.maxWeight * OVERWEIGHT_THRESHOLD;
    const inCombat = now - p.lastCombatAt < OUT_OF_COMBAT_MS;
    const mult =
      Math.max(0.3, 1 + this.buffSum(p, "moveSpeedPct", now) + (inCombat ? p.derived.combatMoveSpeedPct : 0)) *
      (now < p.castSlowUntil ? CAST_SLOW_MULT : 1) *
      (overweight ? OVERWEIGHT_SPEED_MULT : 1);
    return p.derived.moveSpeed * mult;
  }

  private nearAltar(p: PlayerEnt) {
    return this.zone.interactables.some((i) => i.type === "altar" && dist2(p.x, p.z, i.x, i.z) <= (i.radius + 1.5) ** 2);
  }

  private onInteract(c: Client, m: InteractMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m) return;
    const it = this.zone.interactables.find((i) => i.id === m.id);
    if (!it) return;
    if (dist2(p.x, p.z, it.x, it.z) > (it.radius + 1) ** 2) return this.toast(c, "Too far", "warn", "too_far");
    const now = Date.now();
    switch (it.type) {
      case "campfire":
        if (now - p.lastCombatAt < OUT_OF_COMBAT_MS) return this.toast(c, "Can't rest in combat", "warn", "no_rest_in_combat");
        p.hp = p.derived.maxHp;
        p.mp = p.derived.maxMp;
        // точка возрождения — рядом с этим костром
        p.ch.checkpoint = { zoneId: this.zone.id, ...this.zone.nearestFree(it.x + 1.5, it.z + 1.5) };
        this.toast(c, "Rested. Respawn point saved", "good", "rested");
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
      case "npc":
        c.send(MSG.UI_OPEN, { panel: "quests", npc: it.id, npcName: it.name });
        break;
    }
  }

  // ---------------- Квесты ----------------

  private questCtx(p: PlayerEnt) {
    return { level: activeForm(p.ch).level, form: p.ch.activeForm };
  }

  /** Игрок рядом с NPC, который выдаёт этот квест */
  private nearGiver(p: PlayerEnt, questId: string) {
    const q = QUESTS[questId];
    const npc = q && this.zone.interactables.find((i) => i.id === q.giver);
    return !!npc && dist2(p.x, p.z, npc.x, npc.z) <= (npc.radius + 2) ** 2;
  }

  private onQuestAccept(c: Client, m: QuestMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m) return;
    if (!this.nearGiver(p, m.id)) return this.toast(c, "Walk up to the quest giver", "warn", "walk_to_giver");
    const res = acceptQuest(p.ch.quests, m.id, this.questCtx(p));
    if (!res.ok) return this.toast(c, res.reason, "warn");
    this.toast(c, `New quest: “${QUESTS[m.id].name}”`, "good", "new_quest", { name: QUESTS[m.id].name });
    p.dirty = true;
  }

  private onQuestTurnIn(c: Client, m: QuestMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m) return;
    if (!this.nearGiver(p, m.id)) return this.toast(c, "Turn in to the one who gave the quest", "warn", "turn_in_to_giver");
    const res = turnInQuest(p.ch.quests, m.id);
    if (!res.ok) return this.toast(c, res.reason, "warn");
    const r = res.quest.rewards;
    // профессия — первой: опыт и предметы пойдут уже новой форме
    if (r.profession) {
      const ch = changeProfession(p.ch, r.profession);
      if (ch.ok) {
        this.onFormChanged(p);
        this.events.push({ type: "levelup", t: p.id, lv: 1 });
      }
    }
    if (r.gold) p.ch.gold += r.gold;
    for (const it of r.items || []) {
      const add = addItem(p.ch, it.id, it.qty, true);
      if (!add.ok) this.toast(c, `${add.reason}: ${ITEMS[it.id]?.name ?? it.id}`, "warn");
    }
    for (const card of r.cards || []) p.ch.cards[card] = (p.ch.cards[card] || 0) + 1;
    if (r.exp) {
      const ups = grantExp(p.ch, r.exp);
      this.events.push({ type: "exp", t: p.id, v: r.exp });
      for (const lv of ups) this.events.push({ type: "levelup", t: p.id, lv });
    }
    this.refreshDerived(p);
    this.toast(c, res.quest.completeText ?? `Quest “${res.quest.name}” complete`, "good", res.quest.completeText ? "quest_said" : "quest_complete", { name: res.quest.name, id: res.quest.id });
    if (r.profession) this.toast(c, `New profession: ${getForm(r.profession).name}!`, "good", "new_profession", { form: getForm(r.profession).name });
    p.dirty = true;
  }

  private onUseItem(c: Client, m: InvUseMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m || p.hp <= 0) return;
    const inst = formItems(p.ch).find((i) => i.id === m.itemId);
    if (!inst) return;
    const def = ITEMS[inst.itemId];
    if (!def?.use) return this.toast(c, "This item can't be used", "warn", "cant_use");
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

  private nearMerchant(p: PlayerEnt) {
    return this.zone.interactables.find((i) => i.type === "merchant" && dist2(p.x, p.z, i.x, i.z) <= (i.radius + 1.5) ** 2);
  }

  private onShopBuy(c: Client, m: ShopBuyMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m) return;
    const merchant = this.nearMerchant(p);
    if (!merchant || !merchant.shop?.includes(m.itemId)) return this.toast(c, "The trader is too far", "warn", "trader_too_far");
    const def = ITEMS[m.itemId];
    const price = def?.price ?? 0;
    if (!def || price <= 0) return;
    if (p.ch.gold < price) return this.toast(c, "Not enough gold", "warn", "not_enough_gold");
    const res = addItem(p.ch, m.itemId, 1);
    if (!res.ok) return this.toast(c, res.reason, "warn");
    p.ch.gold -= price;
    this.refreshDerived(p);
    p.dirty = true;
    this.toast(c, `Bought: ${def.name}`, "good", "bought", { name: def.name });
  }

  /** Продажа: любой предмет из рюкзака или активного поля текущей формы, любому торговцу рядом */
  private onShopSell(c: Client, m: ShopSellMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m || p.hp <= 0) return;
    if (!this.nearMerchant(p)) return this.toast(c, "The trader is too far", "warn", "trader_too_far");
    const inst = formItems(p.ch).find((i) => i.id === m.instId);
    const def = inst && ITEMS[inst.itemId];
    if (!inst || !def) return;
    if (isKeyItem(def)) return this.toast(c, "The trader won't touch this", "warn", "trader_refuses");
    const qty = Math.max(1, Math.min(inst.qty, Math.floor(m.qty ?? inst.qty)));
    const gold = sellPriceEach(inst) * qty;
    inst.qty -= qty;
    if (inst.qty <= 0) removeItem(p.ch, inst.id);
    p.ch.gold += gold;
    this.refreshDerived(p);
    p.dirty = true;
    this.toast(c, `Sold: ${def.name}${qty > 1 ? ` ×${qty}` : ""} · +${gold} gold`, "good", "sold", { name: `${def.name}${qty > 1 ? ` ×${qty}` : ""}`, gold });
  }

  /** Выбросить предмет под ноги: лежит как обычный лут, подобрать может любой (выбросивший — отойдя) */
  private onDropItem(c: Client, m: InvDropMsg) {
    const p = this.players.get(c.sessionId);
    if (!p || !m || p.hp <= 0) return;
    const inst = formItems(p.ch).find((i) => i.id === m.instId);
    const def = inst && ITEMS[inst.itemId];
    if (!inst || !def) return;
    if (isKeyItem(def)) return this.toast(c, "You can't part with this", "warn", "cant_part");
    removeItem(p.ch, inst.id);
    const id = this.nextId("l");
    const tier = tierOf(inst);
    this.loot.set(id, { id, itemId: inst.itemId, qty: inst.qty, x: p.x, z: p.z, expiresAt: Date.now() + DROPPED_LIFETIME_MS, blockedFor: p.id, ...(tier > 1 ? { tier } : {}) });
    this.refreshDerived(p);
    p.dirty = true;
    this.toast(c, `Dropped: ${def.name}`, "info");
  }

  // ---------------- Вспомогательное ----------------

  private onFormChanged(p: PlayerEnt) {
    this.refreshDerived(p);
    p.hp = p.derived.maxHp;
    p.mp = p.derived.maxMp;
    p.buffs = [];
    p.modBuf = [];
    p.cooldowns.clear();
    this.rebuildTimeline(p);
    p.dirty = true;
  }

  /** Очередь заново из Сиквенса/колоды формы */
  private rebuildTimeline(p: PlayerEnt) {
    const fs = activeForm(p.ch);
    const mode = getForm(fs.type).rotation;
    p.tl = new CombatTimeline(mode, mode === "DECK" ? fs.deck : fs.sequence);
    p.tlActive = false;
    p.readyAt = 0;
    p.waiting = null;
    this.sendTimeline(p, true);
  }

  private refreshDerived(p: PlayerEnt) {
    p.grid = gridOf(p.ch);
    p.derived = statsOf(p.ch, p.grid);
    p.available = new Set(skillPool(p.ch, p.grid).filter((e) => e.available).map((e) => e.id));
    p.skillMods = allSkillMods(p.ch);
    p.flags = allTalentFlags(p.ch);
    p.weight = weightOf(p.ch);
    p.held = heldModels(p.ch, p.grid);
    p.hp = Math.min(p.hp, p.derived.maxHp);
    p.mp = Math.min(p.mp, p.derived.maxMp);
  }

  private buffSum(p: PlayerEnt, stat: StatId, now = Date.now()) {
    let s = 0;
    for (const b of p.buffs) if (b.stat === stat && b.until > now) s += b.value;
    return s;
  }

  private forgetPlayer(id: string) {
    for (const m of this.mobs.values()) {
      m.threat.delete(id);
      if (m.targetId === id) m.targetId = null;
    }
  }

  /**
   * Line of sight for the snapshot (docs/SIGHT.md): a mob behind a wall/trunk/rock is not sent. Always sent: mobs
   * within 3 m, mobs fighting this player, the player's target. Once seen, a mob stays visible 1.5 s (no flicker
   * at shadow edges, and a mob stepping behind a trunk mid-fight doesn't blink out).
   */
  private seesMob(viewer: PlayerEnt, m: { id: string; x: number; z: number; tid?: string | null }, now: number): boolean {
    const sight = this.zone.sightClear;
    if (!sight) return true;
    const seen = (viewer.seenUntil ??= new Map<string, number>());
    const d2 = dist2(viewer.x, viewer.z, m.x, m.z);
    const visible =
      d2 <= 9 || m.tid === viewer.id || viewer.targetId === m.id || (d2 <= SIGHT_RANGE * SIGHT_RANGE && sight.call(this.zone, viewer.x, viewer.z, m.x, m.z));
    if (visible) {
      seen.set(m.id, now + 1500);
      return true;
    }
    if ((seen.get(m.id) ?? 0) > now) return true;
    seen.delete(m.id);
    return false;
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
      ccImmuneUntil: 0,
      statuses: new Map(),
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
    this.updateSurfaces(now);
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
      au: p.held.auras.length ? p.held.auras : undefined,
      st: this.playerStatuses(p, now),
      sm: Math.round((p.curSpeed / p.derived.moveSpeed) * 100) / 100,
    }));
    const mobs = [...this.mobs.values()]
      .filter((m) => !m.asleep)
      .map((m) => ({
        tid: m.targetId,
        id: m.id,
        k: m.def.id,
        x: r2(m.x),
        z: r2(m.z),
        r: r2(m.rot),
        hp: Math.max(0, Math.ceil(m.hp)),
        mhp: m.maxHp,
        lv: m.level,
        a: m.anim,
        st: m.statuses.size || m.stunUntil > now ? [...m.statuses.keys(), ...(m.stunUntil > now && !m.statuses.has("FREEZE") ? (["STUN"] as StatusId[]) : [])] : undefined,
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
    const surfaces: SurfaceSnap[] = this.surfaces.map((sf) => ({ id: sf.id, e: sf.el, x: r2(sf.x), z: r2(sf.z), r: sf.r, left: Math.max(0, sf.until - now) }));
    const posOf = new Map<string, Positioned>();
    for (const p of players) posOf.set(p.id, p);
    for (const m of mobs) posOf.set(m.id, m);
    const R2 = AOI_RADIUS * AOI_RADIUS;
    for (const viewer of this.players.values()) {
      const near = (o: Positioned) => dist2(viewer.x, viewer.z, o.x, o.z) <= R2;
      const snap: Snapshot = {
        t: now,
        p: players.filter((o) => o.id === viewer.id || near(o)),
        m: mobs.filter((m) => near(m) && this.seesMob(viewer, m, now)).map(({ tid: _tid, ...m }) => m),
        l: loot.filter(near),
        tg: teles.filter((t) => dist2(viewer.x, viewer.z, t.x, t.z) <= (AOI_RADIUS + t.rad) ** 2),
        sf: surfaces.filter((sf) => dist2(viewer.x, viewer.z, sf.x, sf.z) <= (AOI_RADIUS + sf.r) ** 2),
      };
      viewer.client.send(MSG.SNAPSHOT, snap);
      if (this.events.length) {
        const evs = this.events.filter((e) => {
          if (e.type === "react") return near(e);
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
      m.statuses.clear();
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
    const st = p.derived;
    // временный реген (Second Wind и т. п.) — в бою в полную силу
    p.hp = Math.min(st.maxHp, p.hp + st.hpRegen * dt * (inCombat ? 0.25 : 2) + this.buffSum(p, "hpRegen", now) * dt);
    p.mp = Math.min(st.maxMp, p.mp + st.mpRegen * dt);
    // проклятия: потеря HP в бою (не убивает)
    if (inCombat && st.combatDrain > 0) p.hp = Math.max(1, p.hp - st.combatDrain * dt);

    // скорость для проверки ввода: при замедлении старое значение ещё 700 мс допустимо
    const speed = this.moveSpeed(p, now);
    if (speed < p.curSpeed - 0.01) {
      p.prevSpeed = p.curSpeed;
      p.prevSpeedUntil = now + 700;
    }
    p.curSpeed = speed;

    // Движение считает клиент (см. onInput), здесь только анимация
    const moving = p.dx !== 0 || p.dz !== 0;
    if (moving) {
      if (p.animUntil < now) p.anim = "run";
    } else if (p.animUntil < now) {
      p.anim = "idle";
    }

    if (this.zone.safeAt(p.x, p.z)) {
      p.targetId = null;
      this.setTimelineActive(p, false, now);
      return;
    }

    // Цель: прежняя, пока жива и рядом; иначе ближайший враг в радиусе подсветки. Герой сам к ней не бежит.
    let target = p.targetId ? this.mobs.get(p.targetId) : undefined;
    if (!target || target.dead || dist2(p.x, p.z, target.x, target.z) > (TARGET_RADIUS + 1.5) ** 2) target = this.nearestMob(p.x, p.z, TARGET_RADIUS) ?? undefined;
    p.targetId = target ? target.id : null;

    // Ритуал крутится, только когда включён бой и есть цель
    const active = p.ch.autoAttack && !!target && p.hp > 0;
    this.setTimelineActive(p, active, now);
    if (!active || !target) return;
    if (now < p.readyAt) return;

    // до 8 пропусков подряд (сломанные синергии, skipIfUnavailable), потом ждём следующий тик
    for (let guard = 0; guard < 8; guard++) {
      const id = p.tl.current();
      if (!id) return;
      const sk = SKILLS[id];
      const disabled = !sk || (p.tl.mode === "SEQUENCE" && !p.available.has(id));
      if (disabled) {
        this.advanceTimeline(p, now);
        continue;
      }
      const wait = this.castBlocker(p, sk, target, now);
      if (wait) {
        if (sk.skipIfUnavailable) {
          this.advanceTimeline(p, now);
          continue;
        }
        if (p.waiting !== wait) {
          p.waiting = wait;
          this.sendTimeline(p);
        }
        return;
      }
      p.waiting = null;
      this.castSkill(p, sk, target, now);
      // задержка после скилла: Haste, негативные карты, «Ритм боя», «Рывок времени»
      const mod = p.skillMods[sk.id];
      let delay = sk.delayMs * (sk.negative ? Math.max(0.1, 1 + p.derived.negDelayPct) : 1) * Math.max(0.2, 1 + (mod?.delayPct || 0));
      // мягкий лимит Сиквенса: +4% ко всем паузам за каждый слот сверх 8
      delay *= 1 + this.seqOverflow(p) * SEQ_OVERFLOW_DELAY;
      delay = effectiveDelay(delay, p.derived.haste + this.buffSum(p, "haste", now));
      p.tl.casts++;
      if (p.derived.rhythm > 0 && p.tl.casts % 3 === 0) delay = Math.max(HASTE_MIN_DELAY_MS, delay * (1 - p.derived.rhythm));
      if (p.resetNext && sk.id !== "time_rush") {
        p.resetNext = false;
        delay = HASTE_MIN_DELAY_MS;
      }
      p.readyAt = now + delay;
      p.lastDelay = delay;
      if (!getForm(p.ch.activeForm).canCastWhileMoving) p.castSlowUntil = now + Math.min(CAST_SLOW_MAX_MS, delay);
      this.advanceTimeline(p, now);
      this.sendTimeline(p, true);
      return;
    }
  }

  /** Что мешает применить скилл прямо сейчас (null — можно) */
  private castBlocker(p: PlayerEnt, sk: SkillDef, target: MobEnt, now: number): TimelineMsg["waiting"] {
    if ((p.cooldowns.get(sk.id) || 0) > now) return "cooldown";
    if (p.mp < this.manaCost(p, sk)) return "mana";
    if (sk.target === "enemy" && sk.range != null) {
      const d = Math.sqrt(dist2(p.x, p.z, target.x, target.z));
      if (d > sk.range + 0.45 * target.def.scale) return "range";
    }
    return null;
  }

  private manaCost(p: PlayerEnt, sk: SkillDef) {
    return Math.max(0, Math.round(sk.manaCost * (1 + p.derived.manaCostPct + (p.skillMods[sk.id]?.manaPct || 0))));
  }

  private setTimelineActive(p: PlayerEnt, active: boolean, now: number) {
    if (active === p.tlActive) return;
    if (active) {
      // новый бой (после паузы) — Сиквенс с начала, колода перетасована
      if (now - p.lastCombatAt > OUT_OF_COMBAT_MS) {
        p.tl.reset();
        p.modBuf = [];
        p.lastAction = null;
        p.cheatUsed = false;
        p.readyAt = now + 250;
      }
      p.lastCombatAt = now;
    }
    p.tlActive = active;
    p.waiting = null;
    this.sendTimeline(p, true);
  }

  private advanceTimeline(p: PlayerEnt, now: number) {
    const res = p.tl.advance();
    if (res.shuffled) {
      this.events.push({ type: "shuffle", t: p.id });
      if (p.derived.shuffleHealPct > 0) this.healPlayer(p, p.derived.maxHp * p.derived.shuffleHealPct);
      if (p.derived.shuffleHaste > 0) p.buffs.push({ stat: "haste", value: p.derived.shuffleHaste, until: now + 3000 });
    }
    // Колода: модификатор, оставшийся последним в руке, сгорает
    if (res.cycleEnded && p.tl.mode === "DECK" && p.modBuf.length) this.fizzleMods(p);
    if (res.cycleEnded && p.derived.cycleHealPct > 0) this.healPlayer(p, p.derived.maxHp * p.derived.cycleHealPct);
  }

  private healPlayer(p: PlayerEnt, v: number) {
    const amount = Math.round(Math.min(v, p.derived.maxHp - p.hp));
    if (amount <= 0) return;
    p.hp += amount;
    this.events.push({ type: "heal", t: p.id, v: amount });
  }

  /** Отправить очередь в HUD, если она изменилась (force — всегда) */
  private sendTimeline(p: PlayerEnt, force = false) {
    const now = Date.now();
    const queue = p.tl.upcoming(4).map((id) => ({
      id,
      disabled: !SKILLS[id] || (p.tl.mode === "SEQUENCE" && !p.available.has(id)) || undefined,
    }));
    const msg: TimelineMsg = {
      mode: p.tl.mode,
      active: p.tlActive,
      queue,
      readyIn: Math.max(0, p.readyAt - now),
      delay: p.lastDelay,
      waiting: p.waiting,
      mods: p.modBuf.length ? p.modBuf.map((m) => m.id) : undefined,
      next: p.tl.mode === "DECK" && p.flags.has("foresight") ? p.tl.drawPile.slice(-4).reverse() : undefined,
      overflow: this.seqOverflow(p) || undefined,
      ...(p.tl.mode === "DECK" ? { draw: p.tl.drawPile.length, discard: p.tl.discard.length, deckSize: activeForm(p.ch).deck.length, shuffles: p.tl.shuffles } : {}),
    };
    const key = JSON.stringify({ ...msg, readyIn: 0 });
    if (!force && key === p.tlKey) return;
    p.tlKey = key;
    p.client.send(MSG.TIMELINE, msg);
  }

  // ---------------- Применение скиллов ----------------

  private castSkill(p: PlayerEnt, sk: SkillDef, target: MobEnt, now: number) {
    p.mp -= this.manaCost(p, sk);
    if (sk.cooldownMs) p.cooldowns.set(sk.id, now + sk.cooldownMs);
    p.lastCombatAt = now;

    // Modifier: сам ничего не делает — встаёт в буфер и ждёт следующий action (docs/COMBAT.md §2)
    if (skillKind(sk) === "modifier") {
      this.pushMod(p, sk.id, sk.modifier ?? { mods: [] });
      p.anim = "cast";
      p.animUntil = now + 300;
      this.events.push({ type: "cast", s: p.id, k: sk.id });
      return;
    }

    const moving = p.dx !== 0 || p.dz !== 0;
    if (sk.target === "enemy" && !moving) p.rot = Math.atan2(target.x - p.x, target.z - p.z);
    p.anim = sk.target === "self" ? "cast" : "attack";
    p.animUntil = now + 450;

    // ---- моды из буфера: подходящие по тегам применяются, остальные сгорают
    const baseTags = skillTags(sk);
    const tags = [...baseTags];
    let projectiles = 1, repeat = 0, area = 0, dmgPct = 0, dip = false;
    let leave: { radius: number; durationMs: number } | null = null;
    const extraStatuses: HitCtx["statuses"] = [];
    const applied: string[] = [];
    // постоянные правки от талантов и комбо идут тем же конвейером, что моды из буфера
    const pipeline: { id: string; spec: ModSpec; own?: boolean }[] = [...p.modBuf];
    const talentOps = p.skillMods[sk.id]?.ops;
    if (talentOps?.length) pipeline.push({ id: sk.id, spec: { mods: talentOps }, own: true });
    const comboHit = !!(sk.combo && p.lastAction && now - p.lastAction.at <= COMBO_WINDOW_MS && sk.combo.after.some((t) => p.lastAction!.tags.includes(t)));
    if (comboHit) pipeline.push({ id: sk.id, spec: { mods: sk.combo!.mods }, own: true });
    for (const m of pipeline) {
      if (!modApplies(m.spec.appliesTo, baseTags)) {
        this.events.push({ type: "fizzle", t: p.id, k: m.id });
        continue;
      }
      if (!m.own) applied.push(m.id);
      for (const op of m.spec.mods) {
        if (op.type === "projectiles") projectiles = Math.max(projectiles, op.count);
        else if (op.type === "repeat") repeat += op.pct;
        else if (op.type === "area") area = Math.max(area, op.radius);
        else if (op.type === "dmgPct") dmgPct += op.pct;
        else if (op.type === "addStatus") extraStatuses.push({ status: op.status, durationMs: op.durationMs, stacks: op.stacks });
        else if (op.type === "addTag" && !tags.includes(op.tag)) tags.push(op.tag);
        else if (op.type === "dipSurface") dip = true;
        else if (op.type === "leaveSurface") leave = { radius: op.radius, durationMs: op.durationMs };
      }
    }
    p.modBuf = [];
    if (dip) {
      const under = this.surfaceAt(target.x, target.z);
      if (under && !tags.includes(under.el)) tags.push(under.el);
    }
    p.lastAction = { tags: [...tags], at: now };
    this.events.push({ type: "cast", s: p.id, k: sk.id, t: sk.target === "enemy" ? target.id : undefined, ...(comboHit ? { c: 1 as const } : {}), ...(applied.length ? { m: applied } : {}), ...(tags.length !== baseTags.length ? { el: tags.find(isElement) } : {}) });

    const flags = p.flags;
    // Abomination: негативные карты тоже бьют
    if (sk.negative && flags.has("negatives_attack") && !target.dead) this.playerHit(p, target, p.derived.ad * 0.8, "abomination", now);
    // Warden of Self: карты Human Memory отравляют
    if (flags.has("memory_entity") && getForm(p.ch.activeForm).branch === "ENTITY" && memoryCards(p.ch).includes(sk.id)) extraStatuses.push({ status: "POISON", durationMs: 6000, stacks: 1 });
    // Ricochet: топор отскакивает в ещё одного врага
    if (sk.id === "war_throwing_axe" && flags.has("axe_ricochet")) projectiles += 1;

    // таланты усиливают урон конкретного скилла
    const dmgMult = (1 + (p.skillMods[sk.id]?.dmgPct || 0)) * (1 + dmgPct);
    const ad = p.derived.ad * dmgMult, ap = p.derived.ap * dmgMult;
    const mobsAround = (cx: number, cz: number, r: number) => [...this.mobs.values()].filter((m) => !m.dead && dist2(cx, cz, m.x, m.z) <= (r + 0.45 * m.def.scale) ** 2);
    const ctx: HitCtx = { tags, statuses: extraStatuses, knock: flags.has("cleave_knock") && (applied.includes("war_cleave") || sk.id === "war_whirl") };
    const rMul = 1 + (p.skillMods[sk.id]?.radiusPct || 0);

    // «Снаряды»: основная цель + ближайшие враги рядом; лишние снаряды — по основной цели слабее, поверхности — веером
    const fan: { mob: MobEnt; k: number; x: number; z: number }[] = [{ mob: target, k: 1, x: target.x, z: target.z }];
    if (projectiles > 1 && sk.target === "enemy") {
      const others = mobsAround(target.x, target.z, 4)
        .filter((m) => m !== target)
        .sort((a, b) => dist2(a.x, a.z, target.x, target.z) - dist2(b.x, b.z, target.x, target.z));
      const baseAng = Math.atan2(target.x - p.x, target.z - p.z);
      for (let i = 1; i < projectiles; i++) {
        const o = others[i - 1];
        if (o) fan.push({ mob: o, k: 1, x: o.x, z: o.z });
        else {
          const ang = baseAng + (i % 2 ? 1 : -1) * Math.PI * 0.5 * Math.ceil(i / 2) * 0.6;
          fan.push({ mob: target, k: 0.4, x: target.x + Math.sin(ang) * 1.6, z: target.z + Math.cos(ang) * 1.6 });
        }
      }
    }

    const runEffects = (scale: number) => {
      for (const ef of sk.effects) {
        switch (ef.type) {
          case "damage": {
            let kAd = ef.ad || 0, kAp = ef.ap || 0;
            const aroundSelf = sk.target === "self" || ef.around === "self";
            const radius = (ef.radius || area) * rMul;
            let boosted = false;
            if (ef.ifStatus && target.statuses.has(ef.ifStatus.status)) {
              boosted = true;
              kAd = ef.ifStatus.ad ?? kAd;
              kAp = ef.ifStatus.ap ?? kAp;
              if (ef.ifStatus.consume) target.statuses.delete(ef.ifStatus.status);
            }
            let raw = (ad * kAd + ap * kAp) * scale;
            if (ef.execute && target.hp / Math.max(1, target.maxHp) < ef.execute.belowPct) raw *= ef.execute.mult;
            const shots = aroundSelf || radius ? [{ mob: target, k: 1, x: target.x, z: target.z }] : fan;
            for (const shot of shots) {
              let victims: MobEnt[];
              if (boosted && ef.ifStatus?.radius) victims = mobsAround(target.x, target.z, ef.ifStatus.radius);
              else if (radius) victims = mobsAround(aroundSelf ? p.x : shot.x, aroundSelf ? p.z : shot.z, radius);
              else victims = [shot.mob];
              for (let h = 0; h < (ef.hits || 1); h++) for (const v of victims) this.hitWith(p, v, raw * shot.k, sk.id, now, ctx);
            }
            break;
          }
          case "status": {
            const victims = ef.radius ? mobsAround(ef.around === "self" ? p.x : target.x, ef.around === "self" ? p.z : target.z, ef.radius * rMul) : fan.map((f) => f.mob);
            for (const v of new Set(victims)) this.applyStatus(v, ef.status, { durationMs: ef.durationMs, stacks: ef.stacks, maxStacks: ef.maxStacks, pct: ef.pct }, p, now);
            break;
          }
          case "detonate": {
            const s = target.statuses.get(ef.status);
            if (!s) break;
            const dist = Math.sqrt(dist2(p.x, p.z, target.x, target.z));
            const raw = s.stacks * (ad * (ef.perStackAd || 0) + ap * (ef.perStackAp || 0)) * (1 + (ef.perMeterPct || 0) * dist) * scale;
            target.statuses.delete(ef.status);
            this.playerHit(p, target, raw, sk.id, now);
            break;
          }
          case "selfHpPct":
            this.hurtSelf(p, Math.abs(p.hp * ef.pct), ef.pct < 0);
            break;
          case "selfHp":
            if (ef.value < 0) this.hurtSelf(p, -ef.value, true);
            else this.healPlayer(p, ef.value);
            break;
          case "selfBuff":
            p.buffs.push({ stat: ef.stat, value: ef.value, until: now + ef.durationMs });
            break;
          case "cleanseSelf":
            p.buffs = p.buffs.filter((b) => !(b.stat === "moveSpeedPct" && b.value < 0));
            p.castSlowUntil = 0;
            break;
          case "burnNextNegative": {
            const burned = p.tl.burnNext((id) => !!SKILLS[id]?.negative);
            if (burned) this.events.push({ type: "card", t: p.id, k: burned });
            break;
          }
          case "dash": {
            if (scale < 1) break;
            let dx = p.dx, dz = p.dz;
            if (!dx && !dz) {
              dx = Math.sin(p.rot);
              dz = Math.cos(p.rot);
            }
            const len = Math.hypot(dx, dz) || 1;
            const np = this.zone.move(p.x, p.z, dx / len, dz / len, ef.distance);
            p.x = np.x;
            p.z = np.z;
            p.forceSeq++;
            break;
          }
          case "puddle":
            // старая ядовитая лужа = поверхность Poison под собой
            this.addSurface(p, "Poison", p.x, p.z, ef.radius, ef.durationMs, now, ef.stacks);
            break;
          case "surface": {
            if (ef.at === "self") this.addSurface(p, ef.element, p.x, p.z, ef.radius * rMul, ef.durationMs, now);
            else for (const shot of fan) this.addSurface(p, ef.element, shot.x, shot.z, ef.radius * rMul, ef.durationMs, now);
            break;
          }
          case "taunt": {
            for (const v of mobsAround(p.x, p.z, ef.radius)) {
              v.threat.set(p.id, Math.max(...[0, ...v.threat.values()]) + 50);
              v.targetId = p.id;
              if (v.state !== "chase") v.state = "chase";
            }
            break;
          }
          case "catalyze": {
            // мгновенно «сжечь» все стихийные статусы цели
            const els: StatusId[] = ["BURN", "CHILL", "FREEZE", "ACID", "POISON", "OILED"];
            const had = els.filter((st) => target.statuses.has(st));
            if (!had.length) break;
            for (const st of had) target.statuses.delete(st);
            if (had.includes("FREEZE")) target.stunUntil = now;
            this.events.push({ type: "react", x: r2(target.x), z: r2(target.z), r: 1.5, k: had.includes("BURN") || had.includes("OILED") ? "flashfire" : had.includes("FREEZE") || had.includes("CHILL") ? "shatter" : "blast" });
            this.playerHit(p, target, (p.derived.ad + p.derived.ap) * ef.perStatus * had.length * scale, "catalyst", now);
            break;
          }
          case "siphon": {
            if (scale < 1) break;
            const near = this.surfaces.filter((sf) => dist2(p.x, p.z, sf.x, sf.z) <= (ef.radius + sf.r) ** 2);
            if (!near.length) break;
            this.surfaces = this.surfaces.filter((sf) => !near.includes(sf));
            p.mp = Math.min(p.derived.maxMp, p.mp + ef.manaPer * near.length);
            if (ef.healPer) this.healPlayer(p, ef.healPer * near.length);
            for (const sf of near) this.events.push({ type: "react", x: r2(sf.x), z: r2(sf.z), r: sf.r, k: "quench" });
            break;
          }
          case "resetNextDelay":
            p.resetNext = true;
            break;
        }
      }
    };
    runEffects(1);
    if (repeat > 0) runEffects(repeat);
    // мод «оставить поверхность»: стихия action (свой тег или добавленный) под каждой целью
    const leaveEl = leave ? tags.find(isElement) : undefined;
    if (leave && leaveEl) for (const shot of fan) this.addSurface(p, leaveEl, shot.x, shot.z, leave.radius * rMul, leave.durationMs, now);

    // особые механики талантов после каста
    if (sk.id === "war_crush" && flags.has("crush_bleed") && !target.dead && target.statuses.has("BLEED")) this.applyStatus(target, "BLEED", { durationMs: 5000 }, p, now);
    if (sk.id === "war_hold_line" && flags.has("hold_heals")) this.healPlayer(p, p.derived.maxHp * 0.15);
    if (sk.id === "mage_frost_wave" && flags.has("frost_ice")) this.addSurface(p, "Ice", target.x, target.z, 2.5 * rMul, 4000, now);

    // Primer: после каста оставляет мод на следующий скилл
    if (skillKind(sk) === "primer" && sk.primes) this.pushMod(p, sk.id, sk.primes);
  }

  /** Модификатор в буфер; сверх MOD_BUFFER_MAX старший сгорает */
  private pushMod(p: PlayerEnt, id: string, spec: ModSpec) {
    p.modBuf.push({ id, spec });
    while (p.modBuf.length > MOD_BUFFER_MAX) {
      const old = p.modBuf.shift()!;
      this.events.push({ type: "fizzle", t: p.id, k: old.id });
    }
  }

  private fizzleMods(p: PlayerEnt) {
    for (const m of p.modBuf) this.events.push({ type: "fizzle", t: p.id, k: m.id });
    p.modBuf = [];
  }

  /** слотов Сиквенса сверх мягкого лимита */
  private seqOverflow(p: PlayerEnt) {
    return p.tl.mode === "SEQUENCE" ? Math.max(0, p.tl.hand.length - SEQ_SOFT_CAP) : 0;
  }

  /** Статусы героя для HUD: баффы и замедления */
  private playerStatuses(p: PlayerEnt, now: number): string[] | undefined {
    const out: string[] = [];
    if (this.buffSum(p, "haste", now) > 0) out.push("HASTE");
    const spd = this.buffSum(p, "moveSpeedPct", now);
    if (spd > 0) out.push("SPEED");
    else if (spd < 0) out.push("SLOW");
    if (this.buffSum(p, "armor", now) > 0) out.push("ARMOR");
    if (this.buffSum(p, "hpRegen", now) > 0) out.push("REGEN");
    if (p.castSlowUntil > now) out.push("CAST_SLOW");
    return out.length ? out : undefined;
  }

  /** Удар action по врагу: Shatter, стихии тегов, статусы модов, поджог жижи под целью */
  private hitWith(p: PlayerEnt, m: MobEnt, raw: number, key: string, now: number, ctx: HitCtx) {
    if (m.dead) return;
    // Brittle/Flare: заклинания по горящим и замороженным
    if (ctx.tags.includes("Spell") && m.statuses.has("BURN") && p.flags.has("spell_vs_burn")) raw *= 1.25;
    // Freeze + Strike (или Spell с Brittle) → Shatter
    if ((ctx.tags.includes("Strike") || (ctx.tags.includes("Spell") && p.flags.has("spell_shatter"))) && m.statuses.has("FREEZE")) {
      raw *= SHATTER_MULT;
      m.statuses.delete("FREEZE");
      m.stunUntil = now;
      this.events.push({ type: "react", x: r2(m.x), z: r2(m.z), r: 1.2, k: "shatter" });
    }
    this.playerHit(p, m, raw, key, now);
    if (m.dead) return;
    if (ctx.knock) {
      const d = Math.hypot(m.x - p.x, m.z - p.z) || 1;
      const np = this.zone.move(m.x, m.z, (m.x - p.x) / d, (m.z - p.z) / d, 1.5);
      m.x = np.x;
      m.z = np.z;
    }
    for (const tag of ctx.tags) {
      if (!isElement(tag)) continue;
      const st = ELEMENT_STATUS[tag];
      this.applyStatus(m, st, { durationMs: st === "BURN" ? BURN_MS : st === "CHILL" ? CHILL_MS : st === "ACID" ? ACID_MS : st === "OILED" ? OILED_MS : 6000, stacks: 1 }, p, now);
      if (m.dead) return;
      // огонь по цели, стоящей в жиже, поджигает лужу
      if (tag === "Fire") {
        const under = this.surfaceAt(m.x, m.z);
        if (under && under.el === "Seep") this.igniteSurface(p, under, now);
      }
    }
    for (const s of ctx.statuses) this.applyStatus(m, s.status, { durationMs: s.durationMs, stacks: s.stacks }, p, now);
  }

  /** Удар героя по мобу: крит, бонус по замедленным/отравленным, вампиризм, шанс яда */
  private playerHit(p: PlayerEnt, m: MobEnt, raw: number, key: string, now: number) {
    if (m.dead || raw <= 0) return;
    const st = p.derived;
    const weakened = m.statuses.has("SLOW") || m.statuses.has("POISON") || m.statuses.has("CHILL");
    const crit = Math.random() < st.crit;
    const amount = raw * (weakened ? 1 + st.dmgVsSlowedPct : 1) * (crit ? st.critDmg : 1);
    const dealt = this.damageMob(p.id, m, amount, key, crit, now);
    if (dealt > 0 && st.lifesteal > 0) this.healPlayer(p, dealt * st.lifesteal);
    if (!m.dead && st.poisonChance > 0 && Math.random() < st.poisonChance) this.applyStatus(m, "POISON", { durationMs: 6000, stacks: 1 }, p, now);
  }

  /**
   * Статус на мобе + реакции стихий (docs/COMBAT.md §4).
   * Реакция поглощает оба статуса — бесконечных цепочек нет.
   */
  private applyStatus(m: MobEnt, status: StatusId, o: { durationMs: number; stacks?: number; maxStacks?: number; pct?: number }, p: PlayerEnt, now: number) {
    if (m.dead) return;
    const aggro = () => {
      m.threat.set(p.id, (m.threat.get(p.id) || 0) + 1);
      if (m.state === "idle") {
        m.state = "chase";
        m.targetId = p.id;
      }
    };
    if (status === "STUN") {
      if (!m.def.boss && now >= m.ccImmuneUntil) {
        m.stunUntil = Math.max(m.stunUntil, now + o.durationMs * (p.flags.has("stun_long") ? 1.75 : 1));
        m.ccImmuneUntil = m.stunUntil + CC_IMMUNE_MS;
      }
      return aggro();
    }
    // ---- реакции
    if (status === "BURN" && (m.statuses.has("CHILL") || m.statuses.has("FREEZE"))) {
      if (m.statuses.delete("FREEZE")) m.stunUntil = now;
      m.statuses.delete("CHILL");
      this.events.push({ type: "react", x: r2(m.x), z: r2(m.z), r: 1, k: "quench" });
      return aggro();
    }
    if (status === "CHILL" && m.statuses.has("BURN")) {
      m.statuses.delete("BURN");
      this.events.push({ type: "react", x: r2(m.x), z: r2(m.z), r: 1, k: "quench" });
      return aggro();
    }
    if ((status === "BURN" && m.statuses.has("OILED")) || (status === "OILED" && m.statuses.has("BURN"))) {
      m.statuses.delete("OILED");
      m.statuses.delete("BURN");
      this.flashfire(p, m.x, m.z, now, m);
      return aggro();
    }

    const cur = m.statuses.get(status);
    const s: StatusEnt = cur ?? { until: 0, stacks: 0, pct: 0, perTick: 0, nextTick: now + STATUS_TICK_MS, sourceId: p.id };
    s.until = Math.max(s.until, now + o.durationMs * (status === "ACID" && p.flags.has("acid_long") ? 2 : 1));
    s.sourceId = p.id;
    if (status === "SLOW") s.pct = Math.max(s.pct, o.pct ?? 0.25);
    if (status === "BLEED") {
      s.perTick = Math.max(s.perTick, p.derived.ad * BLEED_TICK_AD);
      s.stacks = Math.min(p.flags.has("bleed_stacks") ? 3 : 1, s.stacks + 1);
    }
    if (status === "BURN") {
      s.perTick = Math.max(s.perTick, (p.derived.ad + p.derived.ap) * BURN_TICK_PER);
      s.stacks = Math.min(p.flags.has("burn_stacks") ? 2 : 1, s.stacks + 1);
    }
    if (status === "POISON") {
      const cap = Math.max(o.maxStacks ?? POISON_MAX_STACKS, p.flags.has("poison_cap8") ? 8 : 0);
      s.stacks = Math.min(cap, s.stacks + (o.stacks ?? 1));
      s.perTick = (p.derived.ad + p.derived.ap) * POISON_TICK_PER_STACK;
    }
    if (status === "CHILL") {
      s.stacks = Math.min(CHILL_MAX_STACKS, s.stacks + (o.stacks ?? 1));
      // 3 стака холода (2 с Quick Freeze) → Freeze (если цель не под иммунитетом к контролю)
      const need = p.flags.has("freeze_at2") ? 2 : CHILL_MAX_STACKS;
      if (s.stacks >= need && !m.def.boss && now >= m.ccImmuneUntil) {
        const fr = FREEZE_MS * (p.flags.has("hoarfrost") ? 2 : 1);
        m.statuses.delete("CHILL");
        m.statuses.set("FREEZE", { until: now + fr, stacks: 0, pct: 0, perTick: 0, nextTick: now + STATUS_TICK_MS, sourceId: p.id });
        m.stunUntil = Math.max(m.stunUntil, now + fr);
        m.ccImmuneUntil = now + fr + CC_IMMUNE_MS;
        this.events.push({ type: "react", x: r2(m.x), z: r2(m.z), r: 1, k: "freeze" });
        return aggro();
      }
    }
    m.statuses.set(status, s);
    // Caustic Bite: Acid + Poison замедляют
    if ((status === "ACID" || status === "POISON") && p.flags.has("acid_poison_slow") && m.statuses.has("ACID") && m.statuses.has("POISON")) {
      const sl = m.statuses.get("SLOW") ?? { until: 0, stacks: 0, pct: 0, perTick: 0, nextTick: now, sourceId: p.id };
      sl.until = Math.max(sl.until, now + 2000);
      sl.pct = Math.max(sl.pct, 0.3);
      m.statuses.set("SLOW", sl);
    }
    aggro();
  }

  /** Fire + Seep: вспышка по площади, огненная земля; соседи в жиже поджигаются цепочкой */
  private flashfire(p: PlayerEnt, x: number, z: number, now: number, origin?: MobEnt) {
    const big = p.flags.has("flash_big");
    const R = FLASHFIRE_RADIUS + (big ? 1 : 0);
    this.events.push({ type: "react", x: r2(x), z: r2(z), r: R, k: "flashfire" });
    const raw = (p.derived.ad + p.derived.ap) * FLASHFIRE_DMG * (big ? 1.5 : 1);
    for (const v of [...this.mobs.values()]) {
      if (v.dead || dist2(x, z, v.x, v.z) > (R + 0.45 * v.def.scale) ** 2) continue;
      if (!this.flashReady(v, now)) continue;
      this.playerHit(p, v, raw, "flashfire", now);
      if (!v.dead && v !== origin) this.applyStatus(v, "BURN", { durationMs: BURN_MS }, p, now);
    }
    this.addSurface(p, "Fire", x, z, 2, 4000, now);
  }

  /** не чаще одной вспышки по мобу за FLASH_ICD_MS */
  private flashReady(m: MobEnt, now: number) {
    if (m.flashAt != null && now - m.flashAt < FLASH_ICD_MS) return false;
    m.flashAt = now;
    return true;
  }

  /** Урон по себе от негативных карт: фиолетовые цифры, не убивает */
  private hurtSelf(p: PlayerEnt, v: number, isDamage: boolean) {
    if (!isDamage) return this.healPlayer(p, v);
    const amount = Math.round(Math.min(v, p.hp - 1));
    if (amount <= 0) return;
    p.hp -= amount;
    this.events.push({ type: "self_hurt", t: p.id, v: amount });
  }

  /** Урон мобу (после крита): броня (Acid её режет; яд по Acid её игнорирует), угроза, событие */
  private damageMob(srcId: string, m: MobEnt, raw: number, key: string, crit: boolean, now: number): number {
    if (m.dead) return 0;
    const acid = m.statuses.has("ACID");
    const armor = acid ? (key === "poison" ? 0 : m.defense * ACID_ARMOR_MULT) : m.defense;
    const dmg = Math.max(1, Math.round(mitigate(raw * rand(0.92, 1.08), armor)));
    m.hp -= dmg;
    if (srcId) {
      m.threat.set(srcId, (m.threat.get(srcId) || 0) + dmg);
      if (m.state === "idle") {
        m.state = "chase";
        m.targetId = srcId;
      }
    }
    this.events.push({ type: "hit", s: srcId, t: m.id, k: key, d: dmg, c: crit });
    if (m.hp <= 0) this.killMob(m, now);
    return dmg;
  }

  /** Статусы мобов: тики кровотечения, яда, горения; истечение */
  private updateStatuses(m: MobEnt, now: number) {
    for (const [id, s] of m.statuses) {
      if ((id === "BLEED" || id === "POISON" || id === "BURN") && now >= s.nextTick) {
        s.nextTick += STATUS_TICK_MS;
        const dmg = s.perTick * Math.max(1, s.stacks);
        const dealt = this.damageMob(s.sourceId, m, dmg, id === "POISON" ? "poison" : id === "BURN" ? "burn" : "bleed", false, now);
        if (id === "BLEED") {
          const src = this.players.get(s.sourceId);
          if (src && src.flags.has("bleed_heals")) this.healPlayer(src, dealt * 0.3);
        }
        if (m.dead) return;
      }
      if (now >= s.until) m.statuses.delete(id);
    }
  }

  // ---------------- Поверхности стихий ----------------

  private surfaceAt(x: number, z: number): SurfaceEnt | undefined {
    // самая свежая поверхность под точкой
    for (let i = this.surfaces.length - 1; i >= 0; i--) {
      const sf = this.surfaces[i];
      if (dist2(x, z, sf.x, sf.z) <= sf.r * sf.r) return sf;
    }
    return undefined;
  }

  /** Новая поверхность + реакции с теми, что уже лежат рядом */
  private addSurface(p: PlayerEnt, el: Element, x: number, z: number, r: number, durationMs: number, now: number, stacks = 1) {
    const overlap = this.surfaces.filter((sf) => dist2(x, z, sf.x, sf.z) < (r + sf.r) * (r + sf.r) * 0.6);
    for (const sf of overlap) {
      if (el === "Fire" && sf.el === "Seep") this.igniteSurface(p, sf, now);
      else if (el === "Seep" && sf.el === "Fire") el = "Fire";
      else if (el === "Fire" && sf.el === "Poison") {
        // огонь взрывает ядовитое облако
        this.surfaces = this.surfaces.filter((o) => o !== sf);
        this.events.push({ type: "react", x: r2(sf.x), z: r2(sf.z), r: sf.r + 0.5, k: "blast" });
        const raw = (p.derived.ad + p.derived.ap) * BLAST_DMG;
        for (const v of [...this.mobs.values()]) if (!v.dead && dist2(sf.x, sf.z, v.x, v.z) <= (sf.r + 0.5) ** 2) this.playerHit(p, v, raw, "blast", now);
      } else if ((el === "Fire" && sf.el === "Ice") || (el === "Ice" && sf.el === "Fire")) {
        // огонь и лёд гасят друг друга
        this.surfaces = this.surfaces.filter((o) => o !== sf);
        this.events.push({ type: "react", x: r2(sf.x), z: r2(sf.z), r: sf.r, k: "quench" });
        return;
      }
    }
    if (el === "Fire" && p.flags.has("wellfire")) durationMs *= 2;
    this.surfaces.push({ id: this.nextId("sf"), el, x, z, r, until: now + durationMs, nextTick: now, stacks, sourceId: p.id });
    if (this.surfaces.length > MAX_SURFACES) this.surfaces.shift();
  }

  /** Лужа жижи загорается: вспышка, лужа становится огнём */
  private igniteSurface(p: PlayerEnt, sf: SurfaceEnt, now: number) {
    if (sf.el !== "Seep") return;
    sf.el = "Fire";
    sf.until = Math.max(sf.until, now + 4000);
    const big = p.flags.has("flash_big");
    const R = sf.r + (big ? 1.2 : 0.5);
    this.events.push({ type: "react", x: r2(sf.x), z: r2(sf.z), r: R, k: "flashfire" });
    const raw = (p.derived.ad + p.derived.ap) * FLASHFIRE_DMG * (big ? 1.5 : 1);
    if (p.flags.has("wellfire")) sf.until += 4000;
    for (const v of [...this.mobs.values()]) {
      if (v.dead || dist2(sf.x, sf.z, v.x, v.z) > R ** 2) continue;
      v.statuses.delete("OILED");
      if (this.flashReady(v, now)) this.playerHit(p, v, raw, "flashfire", now);
    }
  }

  /** Раз в тик статусов: кто стоит в поверхности — получает её статус */
  private updateSurfaces(now: number) {
    if (!this.surfaces.length) return;
    this.surfaces = this.surfaces.filter((sf) => sf.until > now);
    for (const sf of this.surfaces) {
      if (now < sf.nextTick) continue;
      sf.nextTick = now + STATUS_TICK_MS;
      const src = this.players.get(sf.sourceId);
      if (!src) continue;
      for (const m of [...this.mobs.values()]) {
        if (m.dead || dist2(sf.x, sf.z, m.x, m.z) > sf.r * sf.r) continue;
        switch (sf.el) {
          case "Poison":
            this.applyStatus(m, "POISON", { durationMs: 4000, stacks: sf.stacks }, src, now);
            break;
          case "Fire":
            this.applyStatus(m, "BURN", { durationMs: 2000 }, src, now);
            break;
          case "Ice":
            this.applyStatus(m, "CHILL", { durationMs: CHILL_MS }, src, now);
            break;
          case "Acid":
            this.applyStatus(m, "ACID", { durationMs: 2000 }, src, now);
            break;
          case "Seep":
            this.applyStatus(m, "OILED", { durationMs: OILED_MS }, src, now);
            this.applyStatus(m, "SLOW", { durationMs: 1500, pct: 0.2 }, src, now);
            break;
        }
      }
    }
  }

  private killMob(m: MobEnt, now: number) {
    m.dead = true;
    m.hp = 0;
    m.anim = "dead";
    // Contagion: яд перескакивает на соседей
    const pois = m.statuses.get("POISON");
    const psrc = pois ? this.players.get(pois.sourceId) : undefined;
    if (pois && psrc && psrc.flags.has("poison_spread")) {
      for (const v of [...this.mobs.values()]) if (!v.dead && v !== m && dist2(m.x, m.z, v.x, v.z) <= 9) this.applyStatus(v, "POISON", { durationMs: 6000, stacks: pois.stacks }, psrc, now);
    }
    m.statuses.clear();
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
      // квесты: убийство засчитывается всем, кто получил бы опыт (включая группу рядом)
      if (!m.summoned) {
        for (const ch of questOnKill(p.ch.quests, m.def.id)) {
          const q = QUESTS[ch.id];
          const o = q.objectives[ch.objective];
          this.toast(p.client, ch.value >= ch.count ? `“${q.name}”: ${o.text} ${ch.value}/${ch.count} — ready to turn in!` : `${o.text}: ${ch.value}/${ch.count}`, ch.value >= ch.count ? "good" : "info");
          p.dirty = true;
        }
      }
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
      if ((!ITEMS[e.item] && !cardOf(e.item)) || Math.random() >= e.chance) continue;
      drop(e.item, e.qty ? randInt(e.qty[0], e.qty[1]) : 1);
    }
  }

  private updateMob(m: MobEnt, dt: number, now: number) {
    if (m.dead) {
      if (m.respawnAt && now >= m.respawnAt) this.respawnMob(m);
      else if (m.removeAt && now >= m.removeAt) this.mobs.delete(m.id);
      return;
    }
    if (m.statuses.size) {
      this.updateStatuses(m, now);
      if (m.dead) return;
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
      const slow = Math.min(0.8, Math.max(m.statuses.get("SLOW")?.pct ?? 0, (m.statuses.get("CHILL")?.stacks ?? 0) * CHILL_SLOW_PER_STACK));
      this.stepMob(m, target.x, target.z, d, Math.min(m.def.moveSpeed * (1 - slow) * dt, d - reach + 0.05));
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
    const dmg = Math.max(1, Math.round(mitigate(raw, p.derived.armor + this.buffSum(p, "armor", now))));
    p.hp -= dmg;
    p.lastCombatAt = now;
    this.events.push({ type: "hit", s: sourceId, t: p.id, k: key, d: dmg, c: false });
    // Spiked Plate: отражение ближнего урона
    if (p.flags.has("reflect") && key === "basic") {
      const src = this.mobs.get(sourceId);
      if (src && !src.dead) this.damageMob(p.id, src, dmg * 0.2, "reflect", false, now);
    }
    // Last Breath: раз за бой смертельный удар оставляет 1 HP
    if (p.hp <= 0 && p.flags.has("cheat_death") && !p.cheatUsed) {
      p.cheatUsed = true;
      p.hp = 1;
      this.events.push({ type: "react", x: r2(p.x), z: r2(p.z), r: 1.5, k: "quench" });
      this.toast(p.client, "Last Breath!", "good");
      return;
    }
    if (p.hp <= 0) this.playerDeath(p);
  }

  /** Смерть: −10% опыта текущего уровня, мгновенный респаун на чекпоинте с 50% HP/MP */
  private playerDeath(p: PlayerEnt) {
    const fs = activeForm(p.ch);
    const lost = Math.floor(fs.exp * DEATH_EXP_PENALTY);
    fs.exp -= lost;
    this.events.push({ type: "player_death", t: p.id, expLost: lost });
    const saved = p.ch.checkpoint && p.ch.checkpoint.zoneId === this.zone.id ? p.ch.checkpoint : this.zone.defaultCheckpoint();
    // old checkpoints may sit inside a model (or the world was rebuilt): respawn on the nearest free ground
    const cp = this.zone.nearestFree(saved.x, saved.z);
    p.x = cp.x;
    p.z = cp.z;
    p.forceSeq++;
    p.hp = Math.round(p.derived.maxHp * RESPAWN_HP_PCT);
    p.mp = Math.round(p.derived.maxMp * RESPAWN_HP_PCT);
    p.targetId = null;
    p.buffs = [];
    p.modBuf = [];
    p.castSlowUntil = 0;
    this.setTimelineActive(p, false, Date.now());
    p.lastCombatAt = 0;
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
        if (l.blockedFor === p.id) {
          // выбросивший снова может подобрать, только когда отошёл
          if (dist2(p.x, p.z, l.x, l.z) > (PICKUP_RADIUS + 0.6) ** 2) l.blockedFor = undefined;
          continue;
        }
        if (p.hp <= 0 || dist2(p.x, p.z, l.x, l.z) > PICKUP_RADIUS ** 2) continue;
        const card = cardOf(l.itemId);
        if (l.itemId === "gold") {
          p.ch.gold += l.qty;
        } else if (card) {
          p.ch.cards[card] = (p.ch.cards[card] || 0) + l.qty;
          this.toast(p.client, `New card in your collection: ${SKILLS[card]?.name ?? card}`, "good");
        } else {
          const res = addItem(p.ch, l.itemId, l.qty, false, l.tier ?? 1);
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
