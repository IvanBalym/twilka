import { useState } from "react";
import { StonePanel, WcButton, WcDivider } from "@twilka/ui";
import { FORMS, type FormType, type Gender } from "@twilka/shared";
import { connect } from "../net/connection";
import { platform } from "../platform/PlatformService";
import { useUi } from "../state/ui";

const PROFILE_KEY = "twilka.profile";

function loadProfile(): { name: string; gender: Gender; cls?: FormType } | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function StartScreen() {
  const phase = useUi((s) => s.phase);
  const error = useUi((s) => s.error);
  const saved = loadProfile();
  const [name, setName] = useState(saved?.name || platform.getDisplayName() || "");
  const [gender, setGender] = useState<Gender>(saved?.gender || "MALE");
  const [cls, setCls] = useState<FormType>(saved?.cls || "GUARDIAN");
  const busy = phase === "connecting";

  const start = () => {
    const n = name.trim() || "Путник";
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify({ name: n, gender, cls }));
    } catch {
      /* ignore */
    }
    platform.haptic("medium");
    void connect({ ...platform.getAuth(), name: n, gender, cls });
  };

  return (
    <div className="start wc-root">
      <div className="start-card">
        <div className="logo wc-title">Twilka</div>
        <StonePanel title="Сосуд и Сущности">
          <p className="lore">Вы — Пустой Сосуд. Обычный человек без магической печати, способный впитывать отпечатки других существ.</p>
          <WcDivider />
          <input className="wc-input name-input" value={name} maxLength={20} placeholder="Имя героя" onChange={(e) => setName(e.target.value)} />
          <div className="gender">
            <WcButton variant={gender === "MALE" ? "primary" : "stone"} pressed={gender === "MALE"} onClick={() => setGender("MALE")} block>
              Мужчина
            </WcButton>
            <WcButton variant={gender === "FEMALE" ? "primary" : "stone"} pressed={gender === "FEMALE"} onClick={() => setGender("FEMALE")} block>
              Женщина
            </WcButton>
          </div>
          <div className="class-pick">
            {(["GUARDIAN", "ADEPT"] as FormType[]).map((c) => (
              <button key={c} className={`class-card${cls === c ? " on" : ""}`} onClick={() => setCls(c)}>
                <span className="class-card__ico">{c === "GUARDIAN" ? "🛡️" : "🧙"}</span>
                <b>{FORMS[c].name}</b>
                <small>{FORMS[c].description}</small>
              </button>
            ))}
          </div>
          {error && <div className="error">{error}</div>}
          <WcButton variant="gold" size="lg" block disabled={busy} onClick={start}>
            {busy ? "Подключение…" : "Начать"}
          </WcButton>
          <div className="wc-muted hint-small">Пол и класс выбираются при создании героя</div>
        </StonePanel>
      </div>
    </div>
  );
}
