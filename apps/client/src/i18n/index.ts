import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";

import en from "./locales/en.json";
import ru from "./locales/ru.json";

/**
 * UI strings: locales/<lng>.json, English is canonical (and the fallback). Language: ?lng=, the saved choice
 * (start screen switch), Telegram's language_code, then the browser. Game content (items, skills, mobs, zones)
 * is not translated yet; interactable names and actions go by id / action slug with the data text as fallback.
 */
export const LANGUAGES = ["en", "ru"] as const;

const telegram = {
  name: "telegram",
  lookup() {
    const tg = (window as unknown as { Telegram?: { WebApp?: { initDataUnsafe?: { user?: { language_code?: string } } } } }).Telegram;
    return tg?.WebApp?.initDataUnsafe?.user?.language_code;
  },
};

const detector = new LanguageDetector();
detector.addDetector(telegram);

void i18n
  .use(detector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en }, ru: { translation: ru } },
    supportedLngs: [...LANGUAGES],
    nonExplicitSupportedLngs: true,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
    detection: { order: ["querystring", "localStorage", "telegram", "navigator"], caches: ["localStorage"] },
  });

/** "Rest by the fire" → interact.action.rest_by_the_fire (falls back to the text) */
export function actionText(action: string) {
  const slug = action.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return i18n.t(`interact.action.${slug}`, { defaultValue: action });
}

export function interactName(id: string, name: string) {
  return i18n.t(`interact.name.${id}`, { defaultValue: name });
}

export default i18n;
