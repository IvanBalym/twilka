import { useState } from "react";
import { StonePanel, WcButton, WcDivider } from "@twilka/ui";
import type { FormType, Gender } from "@twilka/shared";
import { connect } from "../net/connection";
import { platform } from "../platform/PlatformService";
import { useUi } from "../state/ui";
import { useTranslation } from "react-i18next";
import { LANGUAGES } from "../i18n";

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
  const { t, i18n } = useTranslation();
  const phase = useUi((s) => s.phase);
  const error = useUi((s) => s.error);
  const saved = loadProfile();
  const [name, setName] = useState(saved?.name || platform.getDisplayName() || "");
  const [gender, setGender] = useState<Gender>(saved?.gender || "MALE");
  const busy = phase === "connecting";

  const start = () => {
    const n = name.trim() || t("start.default_name");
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
          <p className="lore">{t("start.lore")}</p>
          <WcDivider />
          <input className="wc-input name-input" value={name} maxLength={20} placeholder={t("start.name_placeholder")} onChange={(e) => setName(e.target.value)} />
          <div className="gender">
            <WcButton variant={gender === "MALE" ? "primary" : "stone"} pressed={gender === "MALE"} onClick={() => setGender("MALE")} block>
              {t("start.male")}
            </WcButton>
            <WcButton variant={gender === "FEMALE" ? "primary" : "stone"} pressed={gender === "FEMALE"} onClick={() => setGender("FEMALE")} block>
              {t("start.female")}
            </WcButton>
          </div>
          {error && <div className="error">{error}</div>}
          <WcButton variant="gold" size="lg" block disabled={busy} onClick={start}>
            {busy ? t("start.connecting") : t("start.start")}
          </WcButton>
          <div className="wc-muted hint-small">{t("start.hint")}</div>
          <div className="lang-switch" role="group" aria-label={t("start.language")}>
            {LANGUAGES.map((l) => (
              <WcButton key={l} size="sm" variant={i18n.resolvedLanguage === l ? "primary" : "stone"} pressed={i18n.resolvedLanguage === l} onClick={() => void i18n.changeLanguage(l)}>
                {l.toUpperCase()}
              </WcButton>
            ))}
          </div>
        </StonePanel>
      </div>
    </div>
  );
}
