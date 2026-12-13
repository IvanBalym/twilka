import { useState } from "react";
import type { Gender } from "@twilka/shared";
import { connect } from "../net/connection";
import { platform } from "../platform/PlatformService";
import { useUi } from "../state/ui";

const PROFILE_KEY = "twilka.profile";

function loadProfile(): { name: string; gender: Gender } | null {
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
    <div className="start">
      <div className="start-card">
        <div className="logo">TWILKA</div>
        <div className="subtitle">Сосуд и Сущности</div>
        <p className="lore">
          Вы — Пустой Сосуд. Обычный человек без магической печати, способный впитывать отпечатки других существ.
        </p>
        <input className="name-input" value={name} maxLength={20} placeholder="Имя героя" onChange={(e) => setName(e.target.value)} />
        <div className="gender">
          <button className={gender === "MALE" ? "on" : ""} onClick={() => setGender("MALE")}>
            Мужчина
          </button>
          <button className={gender === "FEMALE" ? "on" : ""} onClick={() => setGender("FEMALE")}>
            Женщина
          </button>
        </div>
        {error && <div className="error">{error}</div>}
        <button className="primary wide" disabled={busy} onClick={start}>
          {busy ? "Подключение…" : "Начать"}
        </button>
        <div className="hint small">Пол выбирается при создании героя</div>
      </div>
    </div>
  );
}
