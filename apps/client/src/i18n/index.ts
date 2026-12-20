import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";

import en from "./locales/en.json";
import ru from "./locales/ru.json";
import contentRu from "./locales/content.ru.json";
import descRu from "./locales/desc.ru.json";

/**
 * UI strings: locales/<lng>.json, English is canonical (and the fallback). Language: ?lng=, the saved choice
 * (start screen switch), Telegram's language_code, then the browser. Game content (items, skills, mobs, zones)
 * names go through cn() (locales/content.<lng>.json, keyed by the English name); interactable names and actions go
 * by id / action slug; reasons from shared/server logic through reasonText() (en.json → reason templates).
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

// ---------------------------------------------------------------- reasons from shared/server logic
// The server and packages/shared return English reasons ("Requires level 5"). The client translates them by
// matching the English templates in en.json → reason (params captured from {{x}}) and rendering the same key.
let reasonRx: { key: string; rx: RegExp; names: string[] }[] | null = null;
function compileReasons() {
  const out: { key: string; rx: RegExp; names: string[] }[] = [];
  for (const [key, tpl] of Object.entries(en.reason as Record<string, string>)) {
    const names: string[] = [];
    const src = tpl
      .split(/(\{\{\w+\}\})/)
      .map((part) => {
        const m = /^\{\{(\w+)\}\}$/.exec(part);
        if (m) {
          names.push(m[1]);
          return "(.+?)";
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    out.push({ key, rx: new RegExp(`^${src}$`), names });
  }
  return out;
}

/** English reason text → current language (unknown text passes through). "Reason: Item name" works too. */
export function reasonText(text: string): string {
  if (!text || i18n.resolvedLanguage === "en") return text;
  reasonRx ??= compileReasons();
  for (const r of reasonRx) {
    const m = r.rx.exec(text);
    if (m) return i18n.t(`reason.${r.key}`, Object.fromEntries(r.names.map((n, i) => [n, m[i + 1].split(", ").map(cn).join(", ")])));
  }
  const cut = text.indexOf(": ");
  if (cut > 0) {
    const head = reasonText(text.slice(0, cut));
    if (head !== text.slice(0, cut)) return `${head}: ${text.slice(cut + 2)}`;
  }
  return text;
}

// ---------------------------------------------------------------- game content names
// Content data (packages/shared/src/data/*.json, world manifests) is authored in English. Names are translated by
// their English text: one entry covers a talent and the skill it grants. Missing names fall back to English.
const CONTENT: Record<string, Record<string, string>> = { ru: contentRu };

/** Content name (item, skill, talent, branch, mob, zone, form, quest) → current language. */
export function cn(name: string | undefined | null): string {
  if (!name) return name ?? "";
  return CONTENT[i18n.resolvedLanguage ?? "en"]?.[name] ?? name;
}

/** Toast params from the server: string values are content names (item, mob, form …). */
export function toastParams(params?: Record<string, string | number>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params ?? {})) out[k] = typeof v === "string" ? cn(v) : v;
  return out;
}

/** Ritual window strings (ritual.* in the locales). */
export const rt = (key: string, opts?: Record<string, unknown>): string => String(i18n.t(`ritual.${key}`, opts as never));

/** Content descriptions by id (form.<ID>, talent.<id>, skill.<id>, quest.<id>[.done], set.<TAG>): locales/desc.<lng>.json;
 *  missing → the English text from the data. Ids, not English text, so editing the English keeps old translations visible. */
const DESC: Record<string, Record<string, string>> = { ru: descRu };
export function cdesc(key: string, en: string | undefined | null): string {
  return DESC[i18n.resolvedLanguage ?? "en"]?.[key] ?? en ?? "";
}
