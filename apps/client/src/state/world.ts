import { MOBS, type Anim, type Element, type FormType, type Gender, type LootSnap, type Snapshot } from "@twilka/shared";
import { cn } from "../i18n";
import { sameIds, useUi } from "./ui";

/**
 * Мутабельное состояние мира ВНЕ React: читается в useFrame каждый кадр,
 * чтобы обновление позиций не вызывало ререндеров интерфейса.
 */
export interface Ent {
  id: string;
  kind: "player" | "mob";
  key: string; // mobId или FormType
  name: string;
  gender: Gender;
  x: number;
  z: number;
  rot: number;
  tx: number;
  tz: number;
  trot: number;
  hp: number;
  mhp: number;
  mp: number;
  mmp: number;
  lv: number;
  anim: Anim;
  targetId: string | null;
  hitAt: number;
  attackAt: number;
  action?: { at: number; kind: Vfx["kind"]; alternate: boolean };
  /** пропы в руках (игроки) */
  w: string;
  o: string;
  /** ауры редких предметов */
  auras: string[];
  /** статусы: стихии, баффы */
  st: string[];
}

/** Поверхность стихии на земле */
export interface Surface {
  id: string;
  e: Element;
  x: number;
  z: number;
  r: number;
  endsAt: number;
}

/** Вспышка реакции стихий */
export interface React {
  id: number;
  x: number;
  z: number;
  r: number;
  k: "flashfire" | "shatter" | "quench" | "blast" | "freeze";
  born: number;
}

/** Короткий визуальный эффект скилла */
export interface Vfx {
  id: number;
  kind: "swing" | "bolt" | "needles" | "smoke" | "nova" | "dash" | "bash" | "buff" | "heal" | "ward" | "impact";
  skill?: string;
  element?: Element;
  radius?: number;
  /** кто применил и в кого */
  src: string;
  dst?: string;
  x: number;
  z: number;
  tx: number;
  tz: number;
  color: string;
  born: number;
  dur: number;
}

export interface Telegraph {
  id: string;
  x: number;
  z: number;
  rad: number;
  endsAt: number;
  dur: number;
}

export interface FloatText {
  id: number;
  x: number;
  z: number;
  y: number;
  text: string;
  color: string;
  born: number;
  big: boolean;
}

export interface Bolt {
  fx: number;
  fz: number;
  tx: number;
  tz: number;
  born: number;
  color: string;
}

export const world = {
  selfId: "",
  /** когда загрузилась текущая зона — мобы, появившиеся позже, «восстают из земли» */
  zoneLoadedAt: 0,
  zoneId: "",
  players: new Map<string, Ent>(),
  mobs: new Map<string, Ent>(),
  // Only retain the model key and removal time. Hidden mobs are never targetable.
  fading: new Map<string, { key: string; at: number }>(),
  loot: new Map<string, LootSnap>(),
  telegraphs: new Map<string, Telegraph>(),
  surfaces: new Map<string, Surface>(),
  reacts: [] as React[],
  floats: [] as FloatText[],
  bolts: [] as Bolt[],
  vfx: [] as Vfx[],
  /** Предсказанная позиция своего героя; sm — множитель скорости от сервера (замедления, каст) */
  self: { x: 0, z: 0, ready: false, fs: -1, sm: 1 },
  input: { dx: 0, dz: 0 },
  autoAttack: true,
};

export function resetWorld(zoneId: string) {
  world.zoneId = zoneId;
  world.zoneLoadedAt = performance.now();
  world.selfId = "";
  world.players.clear();
  world.mobs.clear();
  world.fading.clear();
  world.loot.clear();
  world.telegraphs.clear();
  world.surfaces.clear();
  world.reacts = [];
  world.floats = [];
  world.bolts = [];
  world.vfx = [];
  world.self.ready = false;
  world.self.fs = -1;
  useUi.setState({ playerIds: [], mobIds: [], lootIds: [], teleIds: [], surfIds: [], selfSt: [], target: null, nearby: null });
}

function upsert(map: Map<string, Ent>, kind: Ent["kind"], s: { id: string; x: number; z: number; r: number; hp: number; mhp: number; lv: number; a: Anim }, extra: Partial<Ent>) {
  let e = map.get(s.id);
  if (!e) {
    e = {
      id: s.id, kind, key: "", name: "", gender: "MALE",
      x: s.x, z: s.z, rot: s.r, tx: s.x, tz: s.z, trot: s.r,
      hp: s.hp, mhp: s.mhp, mp: 0, mmp: 1, lv: s.lv, anim: s.a, targetId: null, hitAt: 0, attackAt: 0, w: "", o: "", auras: [], st: [],
    };
    map.set(s.id, e);
  }
  e.tx = s.x;
  e.tz = s.z;
  e.trot = s.r;
  e.hp = s.hp;
  e.mhp = s.mhp;
  e.lv = s.lv;
  if (s.a === "attack" && e.anim !== "attack") e.attackAt = performance.now();
  e.anim = s.a;
  Object.assign(e, extra);
  return e;
}

export function applySnapshot(snap: Snapshot) {
  const seenP = new Set<string>();
  for (const p of snap.p) {
    seenP.add(p.id);
    upsert(world.players, "player", p, { key: p.f as FormType, name: p.n, gender: p.g, mp: p.mp, mmp: p.mmp, targetId: p.tg, w: p.w, o: p.o, auras: p.au ?? [], st: p.st ?? [] });
    if (p.id === world.selfId && p.sm != null) world.self.sm = p.sm;
  }
  for (const id of world.players.keys()) if (!seenP.has(id)) world.players.delete(id);

  const seenM = new Set<string>();
  for (const m of snap.m) {
    seenM.add(m.id);
    world.fading.delete(m.id);
    upsert(world.mobs, "mob", m, { key: m.k, name: cn(MOBS[m.k]?.name ?? m.k), st: m.st ?? [] });
  }
  const stamp = performance.now();
  for (const [id, f] of world.fading) if (stamp - f.at >= 150) world.fading.delete(id);
  for (const [id, m] of world.mobs) if (!seenM.has(id)) {
    if (m.hp > 0) world.fading.set(id, { key: m.key, at: stamp });
    world.mobs.delete(id);
  }

  world.loot.clear();
  for (const l of snap.l) world.loot.set(l.id, l);

  const now = performance.now();
  world.telegraphs.clear();
  for (const t of snap.tg) world.telegraphs.set(t.id, { id: t.id, x: t.x, z: t.z, rad: t.rad, endsAt: now + t.left, dur: t.dur });
  const seenS = new Set<string>();
  for (const sf of snap.sf ?? []) {
    seenS.add(sf.id);
    const cur = world.surfaces.get(sf.id);
    // лужа жижи может загореться — элемент меняется, id тот же
    if (cur) Object.assign(cur, { e: sf.e, x: sf.x, z: sf.z, r: sf.r, endsAt: now + sf.left });
    else world.surfaces.set(sf.id, { id: sf.id, e: sf.e, x: sf.x, z: sf.z, r: sf.r, endsAt: now + sf.left });
  }
  for (const id of world.surfaces.keys()) if (!seenS.has(id)) world.surfaces.delete(id);

  // Синхронизируем списки id для React только при изменении состава
  const st = useUi.getState();
  // ключ включает форму/пол/пропы — при смене облика или оружия модель пересобирается
  const playerIds = [...world.players.values()].map((p) => `${p.id}|${p.key}|${p.gender}|${p.w}|${p.o}|${p.auras.join(",")}`);
  const mobIds = [...world.mobs.keys(), ...world.fading.keys()];
  const lootIds = [...world.loot.keys()];
  const teleIds = [...world.telegraphs.keys()];
  const surfIds = [...world.surfaces.keys()];
  const patch: Partial<typeof st> = {};
  if (!sameIds(st.playerIds, playerIds)) patch.playerIds = playerIds;
  if (!sameIds(st.mobIds, mobIds)) patch.mobIds = mobIds;
  if (!sameIds(st.lootIds, lootIds)) patch.lootIds = lootIds;
  if (!sameIds(st.teleIds, teleIds)) patch.teleIds = teleIds;
  if (!sameIds(st.surfIds, surfIds)) patch.surfIds = surfIds;

  const me = world.players.get(world.selfId);
  if (me) {
    // Своя позиция считается на клиенте; серверную берём только при входе и принудительном телепорте
    const forced = snap.p.find((p) => p.id === world.selfId)?.fs ?? 0;
    if (!world.self.ready || forced !== world.self.fs) {
      world.self.x = me.tx;
      world.self.z = me.tz;
      world.self.fs = forced;
      world.self.ready = true;
    }
    const h = st.hud;
    if (h.hp !== me.hp || h.mhp !== me.mhp || h.mp !== me.mp || h.mmp !== me.mmp) {
      patch.hud = { hp: me.hp, mhp: me.mhp, mp: me.mp, mmp: me.mmp };
    }
    const t = me.targetId ? world.mobs.get(me.targetId) : undefined;
    const tv = t && t.hp > 0 ? { id: t.id, name: t.name, hp: t.hp, mhp: t.mhp, lv: t.lv, st: t.st } : null;
    const ct = st.target;
    if (!ct !== !tv || (ct && tv && (ct.id !== tv.id || ct.hp !== tv.hp || !sameIds(ct.st, tv.st)))) patch.target = tv;
    if (!sameIds(st.selfSt, me.st)) patch.selfSt = me.st;
  }
  if (Object.keys(patch).length) useUi.setState(patch);
}

let floatSeq = 0;
export function addFloat(x: number, z: number, text: string, color: string, big = false) {
  world.floats.push({ id: ++floatSeq, x: x + (Math.random() - 0.5) * 0.6, z, y: 2.2, text, color, born: performance.now(), big });
  if (world.floats.length > 40) world.floats.shift();
}

export function addBolt(fx: number, fz: number, tx: number, tz: number, color: string) {
  world.bolts.push({ fx, fz, tx, tz, born: performance.now(), color });
  if (world.bolts.length > 16) world.bolts.shift();
}

export function entityPos(id: string): { x: number; z: number } | null {
  if (id === world.selfId && world.self.ready) return world.self;
  const e = world.players.get(id) || world.mobs.get(id);
  return e ? { x: e.x, z: e.z } : null;
}

let reactSeq = 0;
export function addReact(r: Omit<React, "id" | "born">) {
  world.reacts.push({ ...r, id: ++reactSeq, born: performance.now() });
  if (world.reacts.length > 12) world.reacts.shift();
}

let vfxSeq = 0;
export function addVfx(v: Omit<Vfx, "id" | "born">) {
  world.vfx.push({ ...v, id: ++vfxSeq, born: performance.now() });
  if (world.vfx.length > 40) world.vfx.shift();
}
