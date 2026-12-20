import { useEffect, useRef, useState } from "react";
import { FORMS, freePoints, getZone, OVERWEIGHT_THRESHOLD, statusInfo, type CharacterView } from "@twilka/shared";
import { net } from "../net/connection";
import { platform } from "../platform/PlatformService";
import { useUi } from "../state/ui";
import { Bar } from "./hud/Bar";
import { HudIcon, interactIcon, Portrait, PotionArt } from "./hud/hudArt";
import { PartyFrames, PartyInvitePrompt } from "./Party";
import { SequenceRibbon } from "./Ribbon";
import { QuestTracker } from "./Quests";
import "./hud/hud.css";
import { useTranslation } from "react-i18next";
import { actionText, cn, interactName } from "../i18n";

/**
 * Основной экран (docs/HUD.md). Сверху слева — портрет, полоски и статусы (баффы и дебаффы под HP и маной),
 * справа — зона, золото и кнопки окон, по центру — цель. Снизу слева — лента Ритуала,
 * справа — зелье и кнопка боя. Интерактив выезжает справа посередине.
 */
function StatusIcons({ ids, align = "left" }: { ids: string[]; align?: "left" | "center" }) {
  if (!ids.length) return null;
  return (
    <div className={`bh-status bh-status--${align}`}>
      {ids.map((id) => {
        const info = statusInfo(id);
        if (!info) return null;
        return (
          <span key={id} className={`bh-status__ico${info.debuff ? " debuff" : ""}`} style={{ ["--c" as string]: info.color }} title={cn(info.name)}>
            {info.icon}
          </span>
        );
      })}
    </div>
  );
}

/** свободные очки талантов: текущая форма + прошлые профессии (их можно докачать во вкладке Legacy) */
function ritualPoints(ch: CharacterView): number {
  const legacy = (ch.ancestors ?? []).reduce((a, f) => a + (FORMS[f.type] ? freePoints(FORMS[f.type], f.level, f.talents) : 0), 0);
  return ch.form.talentPoints + legacy;
}

function press(kind: "light" | "medium" = "light") {
  platform.haptic(kind);
}

export function Hud() {
  const { t: tr } = useTranslation();
  const hud = useUi((s) => s.hud);
  const ch = useUi((s) => s.character);
  const target = useUi((s) => s.target);
  const zoneId = useUi((s) => s.zoneId);
  const nearby = useUi((s) => s.nearby);
  const regionName = useUi((s) => s.regionName);
  const channel = useUi((s) => s.channel);
  const partySize = useUi((s) => s.party.length);
  const toasts = useUi((s) => s.toasts);
  const selfSt = useUi((s) => s.selfSt);
  const panel = useUi((s) => s.panel);

  // новое очко таланта — одиночный расходящийся импульс на бейдже Ритуала
  const pts = ch ? ritualPoints(ch) : 0;
  const prevPts = useRef(pts);
  const [ping, setPing] = useState(0);
  useEffect(() => {
    if (pts > prevPts.current) setPing((n) => n + 1);
    prevPts.current = pts;
  }, [pts]);

  // цель: при гибели рамка отблёскивает и уходит вверх, а не пропадает
  const [shownTarget, setShownTarget] = useState(target);
  const [dying, setDying] = useState(false);
  useEffect(() => {
    if (target) {
      setShownTarget(target);
      setDying(false);
      return;
    }
    if (!shownTarget) return;
    setDying(true);
    const t = setTimeout(() => {
      setShownTarget(null);
      setDying(false);
    }, 420);
    return () => clearTimeout(t);
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  const [shake, setShake] = useState(0);
  const [potionHit, setPotionHit] = useState(0);
  const [used, setUsed] = useState<string | null>(null);

  if (!ch) return null;
  const zone = getZone(zoneId);
  const potion = ch.items.find((i) => i.storage === "BACKPACK" && i.itemId === "health_potion");
  const potionCount = ch.items.filter((i) => i.itemId === "health_potion").reduce((a, i) => a + i.qty, 0);
  const overweight = ch.weight > ch.form.stats.maxWeight * OVERWEIGHT_THRESHOLD;
  const open = (p: "inventory" | "ritual" | "party") => {
    press("light");
    useUi.setState({ panel: p });
  };
  const t = shownTarget;
  const place = cn(regionName ?? zone?.name ?? "");

  return (
    <div className="wc-root bh">
      {/* ---------- верх слева: портрет и полоски ---------- */}
      <div className="bh-player">
        <div className="bh-portrait">
          <Portrait form={ch.form.type} female={ch.gender === "FEMALE"} />
          <span className="bh-portrait__lv">{ch.form.level}</span>
        </div>
        <div className="bh-bars">
          <div className="bh-name">
            {cn(ch.form.name)}
            <span>{ch.name}</span>
          </div>
          <Bar value={hud.hp} max={hud.mhp} kind="hp" label height={16} />
          <Bar value={hud.mp} max={hud.mmp} kind="mp" label height={14} />
          <Bar value={ch.form.exp} max={ch.form.expNext} kind="exp" height={6} />
          <StatusIcons ids={selfSt} />
        </div>
      </div>

      {/* ---------- верх справа: зона, золото, кнопки окон ---------- */}
      <div className="bh-right">
        <div className="bh-zone">
          {place}
          {channel != null && <span> · Ch. {channel}</span>}
        </div>
        <div className="bh-gold">
          <HudIcon name="coin" size={18} />
          <b>{ch.gold.toLocaleString("en-US")}</b>
          {overweight && <span className="bh-over">{tr("hud.overloaded")}</span>}
        </div>
        <div className="bh-menu">
          <button type="button" className="bh-sq" onClick={() => open("inventory")} aria-label={tr("hud.backpack")}>
            <HudIcon name="backpack" size={30} />
          </button>
          <button type="button" className={`bh-sq${pts > 0 ? " bh-sq--hot" : ""}`} onClick={() => open("ritual")} aria-label={tr("hud.ritual")}>
            <HudIcon name="altar" size={30} />
            {pts > 0 && <span className="bh-sq__badge">{pts}</span>}
            {ping > 0 && <i key={ping} className="bh-sq__ping" />}
          </button>
          <button type="button" className="bh-sq" onClick={() => open("party")} aria-label={tr("hud.party")}>
            <HudIcon name="party" size={30} />
            {partySize > 1 && <span className="bh-sq__badge bh-sq__badge--cold">{partySize}</span>}
          </button>
        </div>
      </div>

      <PartyFrames />
      <QuestTracker />
      <PartyInvitePrompt />

      {/* ---------- цель ---------- */}
      {t && (
        <div key={t.id} className={`bh-target${dying ? " bh-target--dead" : ""}`}>
          <div className="bh-target__name">
            {cn(t.name)} <span>· LV {t.lv}</span>
          </div>
          <Bar value={dying ? 0 : t.hp} max={t.mhp} kind="enemy" height={13} />
          <StatusIcons ids={t.st} align="center" />
        </div>
      )}

      <div className="bh-toasts">
        {toasts.map((x) => (
          <div key={x.id} className={`bh-toast bh-toast--${x.kind}`}>
            {x.text}
          </div>
        ))}
      </div>

      {/* ---------- интерактив: выезжает справа ---------- */}
      {nearby && !panel && (
        <button
          key={nearby.id}
          type="button"
          className={`bh-interact${used === nearby.id ? " bh-interact--used" : ""}`}
          aria-label={`${actionText(nearby.action)} · ${interactName(nearby.id, nearby.name)}`}
          title={interactName(nearby.id, nearby.name)}
          onClick={() => {
            press("light");
            setUsed(nearby.id);
            net.interact(nearby.id);
            setTimeout(() => setUsed(null), 400);
          }}
        >
          <span className="bh-interact__btn">
            <HudIcon name={interactIcon(nearby.type)} size={34} />
          </span>
          <span className="bh-interact__label">{actionText(nearby.action).toUpperCase()}</span>
        </button>
      )}

      {/* ---------- низ ---------- */}
      <SequenceRibbon />

      <div className="bh-actions">
        <button
          type="button"
          key={`p${shake}`}
          className={`bh-sq bh-potion${potion ? "" : " bh-potion--empty"}${shake ? " bh-shake" : ""}`}
          onClick={() => {
            if (!potion) {
              platform.haptic("error");
              setShake((n) => n + 1);
              return;
            }
            press("light");
            setPotionHit((n) => n + 1);
            net.use(potion.id);
          }}
          aria-label={tr("hud.potion")}
        >
          {potionHit > 0 && <i key={potionHit} className="bh-potion__flash" />}
          <PotionArt level={potion ? Math.min(1, potionCount / 5) : 0} size={36} />
          <span key={potionCount} className="bh-potion__n">
            {potionCount}
          </span>
        </button>
        <button
          type="button"
          className={`bh-fight${ch.autoAttack ? " bh-fight--on" : ""}`}
          onClick={() => {
            press("medium");
            net.setAutoAttack(!ch.autoAttack);
            useUi.setState({ character: { ...ch, autoAttack: !ch.autoAttack } });
          }}
          aria-label={tr("hud.auto_combat")}
          aria-pressed={ch.autoAttack}
        >
          <span className="bh-fight__art">
            <HudIcon name={ch.autoAttack ? "swords" : "pause"} size={46} />
          </span>
          <b>{ch.autoAttack ? tr("hud.fight") : tr("hud.pause")}</b>
          <small>{tr("hud.auto")}</small>
        </button>
      </div>
    </div>
  );
}
