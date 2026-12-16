import { MSG, PARTY_INVITE_TTL_MS, PARTY_MAX, type PartyInvitedMsg, type PartyMemberView, type PartyStateMsg } from "@twilka/shared";

/**
 * Группы и «присутствие» игроков между комнатами (один процесс сервера).
 * Комнаты регистрируют своих игроков; группа живёт, пока в ней хотя бы двое,
 * и переживает переходы мир ↔ подземелье и короткие разрывы связи.
 */

export interface Presence {
  userId: string;
  name: string;
  /** id комнаты Colyseus — чтобы понять, в одной ли комнате получатель */
  roomId: string;
  zoneId: string;
  sid: string;
  send(type: string, msg: unknown): void;
  stats(): { form: string; level: number; hp: number; mhp: number; mp: number; mmp: number; x: number; z: number };
}

export interface Party {
  id: string;
  leader: string;
  members: string[]; // userId
}

interface Invite {
  id: string;
  partyLeader: string; // userId пригласившего
  target: string; // userId
  expiresAt: number;
}

let seq = 0;
const nid = (p: string) => `${p}${Date.now().toString(36)}${(++seq).toString(36)}`;

class PartyManager {
  private presence = new Map<string, Presence>();
  private parties = new Map<string, Party>();
  private byUser = new Map<string, string>(); // userId -> partyId
  private invites = new Map<string, Invite>();

  constructor() {
    // HP союзников обновляем раз в секунду — это дёшево и не зависит от комнат
    setInterval(() => {
      for (const p of this.parties.values()) this.pushState(p);
      const now = Date.now();
      for (const [id, inv] of this.invites) if (inv.expiresAt < now) this.invites.delete(id);
    }, 1000).unref?.();
  }

  // ---------- присутствие ----------

  register(p: Presence) {
    this.presence.set(p.userId, p);
    const party = this.partyOf(p.userId);
    if (party) this.pushState(party);
    else p.send(MSG.PARTY_STATE, { partyId: null, members: [] } satisfies PartyStateMsg);
  }

  /** снять регистрацию, только если это та же сессия (при переходе новая комната регистрирует раньше) */
  unregister(userId: string, sid: string) {
    if (this.presence.get(userId)?.sid !== sid) return;
    this.presence.delete(userId);
    const party = this.partyOf(userId);
    if (party) this.pushState(party);
  }

  online(userId: string) {
    return this.presence.get(userId);
  }

  // ---------- группы ----------

  partyOf(userId: string): Party | undefined {
    const id = this.byUser.get(userId);
    return id ? this.parties.get(id) : undefined;
  }

  /** userId союзников (без себя) */
  mates(userId: string): string[] {
    return this.partyOf(userId)?.members.filter((u) => u !== userId) ?? [];
  }

  invite(from: string, to: string): { ok: true } | { ok: false; reason: string } {
    if (from === to) return { ok: false, reason: "You can't invite yourself" };
    const target = this.presence.get(to);
    const src = this.presence.get(from);
    if (!target || !src) return { ok: false, reason: "Player is offline" };
    if (this.partyOf(to)) return { ok: false, reason: `${target.name} is already in a party` };
    const party = this.partyOf(from);
    if (party && party.leader !== from) return { ok: false, reason: "Only the leader can invite" };
    if (party && party.members.length >= PARTY_MAX) return { ok: false, reason: `The party already has ${PARTY_MAX} players` };
    for (const inv of this.invites.values()) if (inv.target === to && inv.partyLeader === from) return { ok: false, reason: "Invite already sent" };
    const inv: Invite = { id: nid("i"), partyLeader: from, target: to, expiresAt: Date.now() + PARTY_INVITE_TTL_MS };
    this.invites.set(inv.id, inv);
    target.send(MSG.PARTY_INVITED, { inviteId: inv.id, fromName: src.name, expiresInMs: PARTY_INVITE_TTL_MS } satisfies PartyInvitedMsg);
    return { ok: true };
  }

  respond(userId: string, inviteId: string, accept: boolean): { ok: true; text?: string } | { ok: false; reason: string } {
    const inv = this.invites.get(inviteId);
    if (!inv || inv.target !== userId) return { ok: false, reason: "The invite has expired" };
    this.invites.delete(inviteId);
    const leader = this.presence.get(inv.partyLeader);
    const me = this.presence.get(userId);
    if (!accept) {
      leader?.send(MSG.TOAST, { text: `${me?.name ?? "A player"} declined`, kind: "info" });
      return { ok: true };
    }
    if (this.partyOf(userId)) return { ok: false, reason: "You are already in a party" };
    let party = this.partyOf(inv.partyLeader);
    if (party && party.leader !== inv.partyLeader) return { ok: false, reason: "The party changed leader" };
    if (!party) {
      party = { id: nid("p"), leader: inv.partyLeader, members: [inv.partyLeader] };
      this.parties.set(party.id, party);
      this.byUser.set(inv.partyLeader, party.id);
    }
    if (party.members.length >= PARTY_MAX) return { ok: false, reason: "The party is full" };
    party.members.push(userId);
    this.byUser.set(userId, party.id);
    this.notify(party, `${me?.name ?? "A player"} joined the party`);
    this.pushState(party);
    return { ok: true };
  }

  leave(userId: string) {
    const party = this.partyOf(userId);
    if (!party) return;
    const name = this.presence.get(userId)?.name ?? "A player";
    party.members = party.members.filter((u) => u !== userId);
    this.byUser.delete(userId);
    this.presence.get(userId)?.send(MSG.PARTY_STATE, { partyId: null, members: [] } satisfies PartyStateMsg);
    if (party.members.length < 2) {
      this.disband(party);
      return;
    }
    if (party.leader === userId) party.leader = party.members[0];
    this.notify(party, `${name} left the party`);
    this.pushState(party);
  }

  kick(leader: string, userId: string): { ok: true } | { ok: false; reason: string } {
    const party = this.partyOf(leader);
    if (!party || party.leader !== leader) return { ok: false, reason: "Only the leader can kick" };
    if (!party.members.includes(userId) || userId === leader) return { ok: false, reason: "No such member" };
    this.presence.get(userId)?.send(MSG.TOAST, { text: "You were kicked from the party", kind: "warn" });
    this.leave(userId);
    return { ok: true };
  }

  private disband(party: Party) {
    for (const u of party.members) {
      this.byUser.delete(u);
      const pr = this.presence.get(u);
      pr?.send(MSG.PARTY_STATE, { partyId: null, members: [] } satisfies PartyStateMsg);
      pr?.send(MSG.TOAST, { text: "The party was disbanded", kind: "info" });
    }
    this.parties.delete(party.id);
  }

  private notify(party: Party, text: string) {
    for (const u of party.members) this.presence.get(u)?.send(MSG.TOAST, { text, kind: "good" });
  }

  /** Состояние группы каждому участнику: sid заполняется, если союзник в той же комнате */
  pushState(party: Party) {
    for (const u of party.members) {
      const me = this.presence.get(u);
      if (!me) continue;
      const members: PartyMemberView[] = party.members.map((id) => {
        const pr = this.presence.get(id);
        const st = pr?.stats();
        return {
          userId: id,
          name: pr?.name ?? "…",
          form: st?.form ?? "",
          level: st?.level ?? 0,
          hp: st?.hp ?? 0,
          mhp: st?.mhp ?? 1,
          mp: st?.mp ?? 0,
          mmp: st?.mmp ?? 0,
          zone: pr?.zoneId ?? null,
          sid: pr && pr.roomId === me.roomId ? pr.sid : null,
          leader: party.leader === id,
        };
      });
      me.send(MSG.PARTY_STATE, { partyId: party.id, members } satisfies PartyStateMsg);
    }
  }

  /** для тестов */
  _reset() {
    this.presence.clear();
    this.parties.clear();
    this.byUser.clear();
    this.invites.clear();
  }
}

export const parties = new PartyManager();
