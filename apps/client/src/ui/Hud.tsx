import { CurrencyPill, WcBadge, WcButton, WcIcon, WcLevel, WcProgressBar } from "@twilka/ui";
import { FORMS, freePoints, getZone, OVERWEIGHT_THRESHOLD, statusInfo, type CharacterView } from "@twilka/shared";
import { net } from "../net/connection";
import { platform } from "../platform/PlatformService";
import { useUi } from "../state/ui";
import { PartyFrames, PartyInvitePrompt } from "./Party";
import { SequenceRibbon } from "./Ribbon";
import { QuestTracker } from "./Quests";

/** Иконки статусов: цвет стихии, рамка дебаффа; подпись — во всплывающей подсказке */
function StatusIcons({ ids, align = "right" }: { ids: string[]; align?: "right" | "center" }) {
  if (!ids.length) return null;
  return (
    <div className={`hud-status hud-status--${align}`}>
      {ids.map((id) => {
        const info = statusInfo(id);
        if (!info) return null;
        return (
          <span key={id} className={`hud-status__ico${info.debuff ? " debuff" : ""}`} style={{ borderColor: info.color, boxShadow: `0 0 6px ${info.color}` }} title={info.name}>
            {info.icon}
          </span>
        );
      })}
    </div>
  );
}

export function Hud() {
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
  if (!ch) return null;
  const zone = getZone(zoneId);
  const potion = ch.items.find((i) => i.storage === "BACKPACK" && i.itemId === "health_potion");
  const potionCount = ch.items.filter((i) => i.itemId === "health_potion").reduce((a, i) => a + i.qty, 0);
  const overweight = ch.weight > ch.form.stats.maxWeight * OVERWEIGHT_THRESHOLD;
  const open = (p: "inventory" | "ritual" | "party") => {
    platform.haptic("light");
    useUi.setState({ panel: p });
  };

  return (
    <div className="wc-root">
      {/* ---------- верх ---------- */}
      <div className="hud-top">
        <div className="hud-portrait">
          <span className="hud-portrait-face">{ch.form.type === "SLOUGHED" ? "💀" : ch.form.type === "DISTILLER" ? "🧙" : ch.form.type === "BREAKER" ? "🛡️" : ch.gender === "FEMALE" ? "👩" : "🧔"}</span>
          <WcLevel level={ch.form.level} className="hud-portrait-lv" />
        </div>
        <div className="hud-bars">
          <div className="hud-name">
            {ch.name} <span>· {ch.form.name}</span>
          </div>
          <WcProgressBar value={hud.hp} max={hud.mhp} label height={15} />
          <StatusIcons ids={selfSt} />
          <WcProgressBar value={hud.mp} max={hud.mmp} kind="mana" label height={13} />
          <WcProgressBar value={ch.form.exp} max={ch.form.expNext} kind="exp" height={5} />
        </div>
        <div className="hud-right">
          <CurrencyPill amount={ch.gold} />
          <span className="wc-label hud-zone">
            {regionName ?? zone?.name}
            {channel != null && <small> · channel {channel}</small>}
          </span>
          {overweight && (
            <WcBadge icon="scales" tone="warn">
              Overloaded
            </WcBadge>
          )}
        </div>
      </div>

      <PartyFrames />
      <QuestTracker />
      <SequenceRibbon />
      <PartyInvitePrompt />

      {target && (
        <div className="hud-target">
          <div className="hud-target-name wc-title">
            {target.name} <span>· {target.lv}</span>
          </div>
          <WcProgressBar value={target.hp} max={target.mhp} kind="danger" height={12} />
          <StatusIcons ids={target.st} align="center" />
        </div>
      )}

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>

      {/* ---------- низ: кнопки по бокам от зоны джойстика ---------- */}
      {nearby && !panel && (
        <div className="interact-wrap">
          <WcButton
            variant="gold"
            onClick={() => {
              platform.haptic("light");
              net.interact(nearby.id);
            }}
          >
            {nearby.action}
          </WcButton>
        </div>
      )}

      <div className="hud-bottom-left">
        <WcButton icon round iconSize={54} variant="stone" onClick={() => open("inventory")} aria-label="Inventory">
          <WcIcon name="backpack" size={26} />
        </WcButton>
        <WcButton icon round iconSize={54} variant="stone" badge={ritualPoints(ch) || undefined} onClick={() => open("ritual")} aria-label="Battle Ritual">
          <WcIcon name="scroll" size={26} />
        </WcButton>
        <WcButton icon round iconSize={54} variant="stone" badge={partySize > 1 ? partySize : undefined} onClick={() => open("party")} aria-label="Party">
          <WcIcon name="crown" size={26} />
        </WcButton>
      </div>

      <div className="hud-bottom-right">
        <WcButton
          icon
          round
          iconSize={54}
          variant="stone"
          disabled={!potion}
          badge={potionCount || undefined}
          onClick={() => potion && net.use(potion.id)}
          aria-label="Health potion"
        >
          <span style={{ fontSize: 24 }}>🧪</span>
        </WcButton>
        <div className="hud-attack">
          <WcButton
            icon
            round
            iconSize={72}
            variant={ch.autoAttack ? "danger" : "stone"}
            pressed={ch.autoAttack}
            onClick={() => {
              platform.haptic("medium");
              net.setAutoAttack(!ch.autoAttack);
              useUi.setState({ character: { ...ch, autoAttack: !ch.autoAttack } });
            }}
            aria-label="Auto-combat"
          >
            <WcIcon name="sword" size={32} />
          </WcButton>
          <span className="wc-label">{ch.autoAttack ? "Fight" : "Pause"}</span>
        </div>
      </div>
    </div>
  );
}

/** свободные очки талантов: текущая форма + прошлые профессии (их можно докачать во вкладке Legacy) */
function ritualPoints(ch: CharacterView): number {
  const legacy = (ch.ancestors ?? []).reduce((a, f) => a + (FORMS[f.type] ? freePoints(FORMS[f.type], f.level, f.talents) : 0), 0);
  return ch.form.talentPoints + legacy;
}
