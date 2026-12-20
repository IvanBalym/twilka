import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { platform } from "./platform/PlatformService";
import { preloadAssets, warmupZones } from "./scene/assets";
import "@twilka/ui/styles.css";
import "./styles.css";
import "./i18n";

platform.init();
// модели и генерация зон — пока игрок на стартовом экране
preloadAssets();
warmupZones();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
