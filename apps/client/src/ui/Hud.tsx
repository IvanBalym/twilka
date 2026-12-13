import { getZone, ITEMS } from "@twilka/shared";
import { net } from "../net/connection";
import { platform } from "../platform/PlatformService";
import { useUi } from "../state/ui";

function Bar({ value, max, color, label }: { value: number; max: number; color: string; label?: string }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div className="bar">
      <div className="bar-fill" style={{ width: `${pct}%`, background: color }} />
      {label && <span className="bar-label">{label}</span>}
    </div>
  );
}

export function Hud() {
  const hud = useUi((s) => s.hud);
  const ch = useUi((s) => s.character);
  const target = useUi((s) => s.target);
  const zoneId = useUi((s) => s.zoneId);
  const nearby = useUi((s) => s.nearby);
  const toasts = useUi((s) => s.toasts);
  const panel = useUi((s) => s.panel);
  if (!ch) return null;
  const zone = getZone(zoneId);
  const potion = ch.items.find((i) => i.storage === "BACKPACK" && i.itemId === "health_potion");
  const potionCount = ch.items.filter((i) => i.itemId === "health_potion").reduce((a, i) => a + i.qty, 0);
  const overweight = ch.weight > ch.form.derived.maxWeight * 0.8;

  return (
    <>
      {/* ---------- верх ---------- */}
      <div className="hud-top">
        <div className="portrait">
          <div className="portrait-lv">{ch.form.level}</div>
        </div>
        <div className="hud-bars">
          <div className="hud-name">
            {ch.name} · {ch.form.name}
          </div>
          <Bar value={hud.hp} max={hud.mhp} color="linear-gradient(#e04848,#a02020)" label={`${hud.hp}/${hud.mhp}`} />
          <Bar value={hud.mp} max={hud.mmp} color="linear-gradient(#4a8cff,#2350b0)" label={`${hud.mp}/${hud.mmp}`} />
          <div className="exp-bar">
            <div style={{ width: `${(ch.form.exp / Math.max(1, ch.form.expNext)) * 100}%` }} />
          </div>
        </div>
        <div className="hud-right">
          <div className="gold">🪙 {ch.gold}</div>
          <div className="zone-name">{zone?.name}</div>
          {overweight && <div className="warn-chip">Перегруз</div>}
        </div>
      </div>

      {target && (
        <div className="target-frame">
          <div className="target-name">
            {target.name} <span>ур. {target.lv}</span>
          </div>
          <Bar value={target.hp} max={target.mhp} color="linear-gradient(#e04848,#902020)" />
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
        <button
          className="interact-btn"
          onClick={() => {
            platform.haptic("light");
            net.interact(nearby.id);
          }}
        >
          {nearby.action}
        </button>
      )}

      <div className="hud-bottom-left">
        <button className="round-btn" onClick={() => useUi.setState({ panel: "inventory" })}>
          🎒
          {ch.form.statPoints > 0 && <span className="badge">{ch.form.statPoints}</span>}
        </button>
        <button className="round-btn" onClick={() => useUi.setState({ panel: "rotation" })}>
          📜
        </button>
      </div>

      <div className="hud-bottom-right">
        <button
          className="round-btn"
          disabled={!potion}
          onClick={() => {
            if (potion) net.use(potion.id);
          }}
        >
          <span style={{ color: ITEMS.health_potion.color }}>⚗</span>
          <span className="badge dim">{potionCount}</span>
        </button>
        <button
          className={`round-btn big ${ch.autoAttack ? "on" : ""}`}
          onClick={() => {
            platform.haptic("medium");
            net.setAutoAttack(!ch.autoAttack);
            useUi.setState({ character: { ...ch, autoAttack: !ch.autoAttack } });
          }}
        >
          ⚔️
          <span className="btn-cap">{ch.autoAttack ? "Авто" : "Выкл"}</span>
        </button>
      </div>
    </>
  );
}
