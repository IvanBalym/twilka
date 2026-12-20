import { useUi } from "./state/ui";
import { GameScene } from "./scene/GameScene";
import { Hud } from "./ui/Hud";
import { Joystick } from "./ui/Joystick";
import { Panels } from "./ui/Panels";
import { StartScreen } from "./ui/StartScreen";
import { useTranslation } from "react-i18next";

export function App() {
  const { t } = useTranslation();
  const phase = useUi((s) => s.phase);
  const hasChar = useUi((s) => !!s.character);

  if (phase === "start" || !hasChar) {
    return phase === "connecting" && hasChar ? <div className="loading">{t("app.loading")}</div> : <StartScreen />;
  }
  return (
    <div className="game">
      <GameScene />
      <Joystick />
      <Hud />
      <Panels />
      {phase === "connecting" && <div className="loading overlay">{t("app.travelling")}</div>}
    </div>
  );
}
