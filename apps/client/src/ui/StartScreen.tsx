import { useState } from "react";
import { StonePanel, WcButton, WcDivider } from "@twilka/ui";
import type { FormType, Gender } from "@twilka/shared";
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
  const busy = phase === "connecting";

  const start = () => {
    const n = name.trim() || "Путник";
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify({ name: n, gender }));
    } catch {
      /* ignore */
    }
    platform.haptic("medium");
    void connect({ ...platform.getAuth(), name: n, gender });
  };

  return (
    <div className="start wc-root">
      <div className="start-card">
        <div className="logo wc-title">Twilka</div>
        <StonePanel title="Blackwick">
          <p className="lore">You are a roughneck on the Seep wells. Nobody chose you. Nobody is coming. The Seep feeds the lamps of the world — and breeds the things that wear people like skins.</p>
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
          {error && <div className="error">{error}</div>}
          <WcButton variant="gold" size="lg" block disabled={busy} onClick={start}>
            {busy ? "Подключение…" : "Начать"}
          </WcButton>
          <div className="wc-muted hint-small">Gender is chosen at creation. At level 10, mentors in the village open the path of the Breaker or the Distiller</div>
        </StonePanel>
      </div>
    </div>
  );
}
