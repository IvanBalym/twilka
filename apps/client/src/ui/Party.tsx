import { useEffect, useState } from "react";
import { PartyHudList, WcButton, WcIcon, WcLevel } from "@twilka/ui";
import { FORMS, PARTY_MAX, type FormType } from "@twilka/shared";
import { net } from "../net/connection";
import { platform } from "../platform/PlatformService";
import { useUi } from "../state/ui";
import { world } from "../state/world";
import { useTranslation } from "react-i18next";
import { cn } from "../i18n";

const formName = (f: string) => cn(FORMS[f as FormType]?.name ?? f);
const zoneName = (z: string | null) => (z == null ? "offline" : z === "world" ? "in the world" : "in a dungeon");

/** Рамки союзников слева под портретом (себя не показываем — он и так сверху) */
export function PartyFrames() {
  const party = useUi((s) => s.party);
  const ch = useUi((s) => s.character);
  if (!ch || party.length < 2) return null;
  const members = party
    .filter((m) => m.userId !== ch.userId)
    .map((m) => ({
      id: m.userId,
      name: m.name,
      level: m.level,
      // союзник в другой комнате — вместо формы пишем, где он
      form: m.sid ? formName(m.form) : zoneName(m.zone),
      hp: m.zone ? m.hp : 0,
      maxHp: m.mhp,
      mp: m.mp,
      maxMp: m.mmp,
      isLeader: m.leader,
    }));
  return (
    <div className="hud-party" onClick={() => useUi.setState({ panel: "party" })}>
      <PartyHudList members={members} />
    </div>
  );
}

/** Окно «Группа»: состав, приглашение тех, кто рядом, выход */
export function PartyPanel() {
  const { t } = useTranslation();
  const party = useUi((s) => s.party);
  const ch = useUi((s) => s.character);
  const playerIds = useUi((s) => s.playerIds);
  if (!ch) return null;
  const inParty = party.length > 1;
  const me = party.find((m) => m.userId === ch.userId);
  const isLeader = !inParty || !!me?.leader;
  const memberSids = new Set(party.map((m) => m.sid).filter(Boolean));
  // те, кого видно рядом (AOI), кроме себя и уже вступивших
  const nearby = playerIds
    .map((k) => k.split("|")[0])
    .filter((id) => id !== world.selfId && !memberSids.has(id))
    .map((id) => world.players.get(id))
    .filter((e): e is NonNullable<typeof e> => !!e);

  return (
    <div className="party-panel">
      {inParty && (
        <section>
          <div className="wc-label">Party · {party.length}/{PARTY_MAX}</div>
          {party.map((m) => (
            <div key={m.userId} className="party-row">
              <WcLevel level={m.level} />
              <span className="party-row__name">
                {m.leader && <WcIcon name="crown" size={14} />} {m.name}
                <small>
                  {formName(m.form)} · {zoneName(m.zone)}
                </small>
              </span>
              {isLeader && m.userId !== ch.userId && (
                <WcButton size="sm" variant="stone" onClick={() => net.partyKick(m.userId)}>
                  {t("party.kick")}
                </WcButton>
              )}
            </div>
          ))}
        </section>
      )}
      <section>
        <div className="wc-label">{t("party.nearby")}</div>
        {nearby.length === 0 && <p className="party-empty">{t("party.nobody")}</p>}
        {nearby.map((e) => (
          <div key={e.id} className="party-row">
            <WcLevel level={e.lv} />
            <span className="party-row__name">
              {e.name}
              <small>{formName(e.key)}</small>
            </span>
            {isLeader && party.length < PARTY_MAX && (
              <WcButton
                size="sm"
                variant="gold"
                onClick={() => {
                  platform.haptic("light");
                  net.partyInvite(e.id);
                }}
              >
                {t("party.invite")}
              </WcButton>
            )}
          </div>
        ))}
      </section>
      <p className="party-hint">A party enters a dungeon as one instance (up to {PARTY_MAX}). More players means tougher bosses and more minions. Kill exp is shared with allies nearby.</p>
      {inParty && (
        <WcButton variant="danger" onClick={() => net.partyLeave()}>
          {t("party.leave")}
        </WcButton>
      )}
    </div>
  );
}

/** Карточка входящего приглашения с таймером */
export function PartyInvitePrompt() {
  const { t } = useTranslation();
  const inv = useUi((s) => s.partyInvite);
  const [, force] = useState(0);
  useEffect(() => {
    if (!inv) return;
    const t = setInterval(() => {
      if (Date.now() - inv.at > inv.expiresInMs) useUi.setState({ partyInvite: null });
      else force((v) => v + 1);
    }, 500);
    return () => clearInterval(t);
  }, [inv]);
  if (!inv) return null;
  const left = Math.max(0, Math.ceil((inv.expiresInMs - (Date.now() - inv.at)) / 1000));
  return (
    <div className="party-invite">
      <div className="party-invite__text">
        <b>{inv.fromName}</b> {t("party.invites_you")} <small>{left} s</small>
      </div>
      <div className="party-invite__btns">
        <WcButton size="sm" variant="gold" onClick={() => net.partyRespond(inv.inviteId, true)}>
          {t("party.accept")}
        </WcButton>
        <WcButton size="sm" variant="stone" onClick={() => net.partyRespond(inv.inviteId, false)}>
          {t("party.decline")}
        </WcButton>
      </div>
    </div>
  );
}
