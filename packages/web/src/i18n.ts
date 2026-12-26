// UI language: a message catalog per locale (i18n/<code>/index.ts), English the source and the fallback.
// The language follows the browser (`navigator.languages`) by default, or a pick in Settings kept in this browser.
// English is in the first load; every other catalog is a lazy chunk, fetched when its language is in use.
// A new language is one more i18n/<code>/ folder and its name in LOCALES.
import en from "./i18n/en/index.ts";

/** A count-dependent message: one form per `Intl.PluralRules` category the language uses; `other` always. */
export type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export type Message = string | Plural;
export type Key = keyof typeof en.messages;
export type Messages = Record<Key, Message>;
/** A locale's catalog. A key it lacks shows the English text (i18n.test.ts holds every shipped locale complete). */
export type Catalog = { messages: Partial<Messages> };
export type Vars = Record<string, string | number>;

const lazy = import.meta.glob<{ default: Catalog }>(["./i18n/*/index.ts", "!./i18n/en/index.ts"]);
/** The languages offered. The `messages` of a language other than English stay empty until its catalog is loaded. */
export const LOCALES: Record<string, Catalog & { name: string }> = { en: { name: "English", ...en }, vi: { name: "Tiếng Việt", messages: {} } };
const loaded = new Set(["en"]);

/** Fetches the catalog of `code`; false when the fetch failed (offline, or a chunk of an older build). */
async function loadCatalog(code: string): Promise<boolean> {
  if (loaded.has(code)) return true;
  try {
    // Undefined when reloadOnStalePage took the failure over: the page reloads.
    const mod = (await lazy[`./i18n/${code}/index.ts`]()) as { default: Catalog } | undefined;
    if (!mod) return false;
    LOCALES[code].messages = mod.default.messages;
    loaded.add(code);
    return true;
  } catch (e) {
    console.error(`language ${code}:`, e);
    return false;
  }
}

export type LocalePref = "system" | string;

const KEY = "claude-ui.locale";

/** The first browser language with a catalog (by its primary subtag: `vi-VN` -> `vi`), else English. */
export function browserLocale(langs: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language]): string {
  for (const l of langs) {
    const code = l.toLowerCase().split("-")[0];
    if (Object.hasOwn(LOCALES, code)) return code;
  }
  return "en";
}

export const resolveLocale = (pref: LocalePref) => (pref !== "system" && Object.hasOwn(LOCALES, pref) ? pref : browserLocale());

function loadPref(): LocalePref {
  try {
    const v = localStorage.getItem(KEY);
    return v && Object.hasOwn(LOCALES, v) ? v : "system";
  } catch {
    return "system";
  }
}

/** The text of `key` in `locale`: plural form by `vars.count`, `{name}` placeholders filled from `vars`. */
export function translate(locale: string, key: Key, vars?: Vars): string {
  const m: Message | undefined = (Object.hasOwn(LOCALES, locale) ? LOCALES[locale].messages[key] : undefined) ?? en.messages[key];
  // Unreachable through the Key type; a stale key from outside the type shows nothing rather than the raw key.
  if (m === undefined) return "";
  const text = typeof m === "string" ? m : (m[new Intl.PluralRules(locale).select(Number(vars?.count ?? 0))] ?? m.other);
  return vars ? text.replace(/\{(\w+)\}/g, (all: string, name: string) => (name in vars ? String(vars[name]) : all)) : text;
}

let pref = loadPref();
let locale = "en";
const listeners = new Set<() => void>();

function show(next: string) {
  locale = next;
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  for (const l of listeners) l();
}

/** Shows the preferred language. It changes only when its texts are here, and only if it is still the preferred one. */
async function apply(): Promise<void> {
  const next = resolveLocale(pref);
  if (loaded.has(next)) return show(next);
  show(locale);
  if ((await loadCatalog(next)) && resolveLocale(pref) === next) show(next);
}
/** Settles when the language of this start is in use (or could not be fetched): the app mounts after it. */
export const localeReady = apply();
// "System" follows a browser language change without a reload.
if (typeof window !== "undefined") window.addEventListener("languagechange", () => pref === "system" && void apply());

/** A user pick ("system" = follow the browser): applied at once and kept in this browser. */
export function setLocalePref(next: LocalePref): Promise<void> {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Storage blocked: the choice lasts for this page.
  }
  pref = next;
  return apply();
}

export const getLocale = () => locale;
export const getLocalePref = () => pref;

/** Text in the current language, for code outside render (toasts, notifications, titles). In a component use `useT`. */
export const t = (key: Key, vars?: Vars) => translate(locale, key, vars);

const formats = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
/** Number / date formatter for the current language, built once per language and options (a build costs ~1 ms). */
export function numberFormat(o?: Intl.NumberFormatOptions) {
  const k = `n${locale}${JSON.stringify(o)}`;
  return (formats.get(k) ?? formats.set(k, new Intl.NumberFormat(locale, o)).get(k)) as Intl.NumberFormat;
}
export function dateFormat(o?: Intl.DateTimeFormatOptions) {
  const k = `d${locale}${JSON.stringify(o)}`;
  return (formats.get(k) ?? formats.set(k, new Intl.DateTimeFormat(locale, o)).get(k)) as Intl.DateTimeFormat;
}

export const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
