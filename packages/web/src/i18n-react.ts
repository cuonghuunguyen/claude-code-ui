import { useMemo, useSyncExternalStore } from "react";
import { getLocale, getLocalePref, subscribe, translate, type Key, type t, type Vars } from "./i18n.ts";

/**
 * `t` for a component: re-renders it when the language changes.
 * A new function per language: the React Compiler caches `t("key")` by the identity of `t`, so a stable `t` would keep the old text.
 */
export function useT() {
  const current = useSyncExternalStore(subscribe, getLocale, getLocale);
  return useMemo(() => ((key: Key, vars?: Vars) => translate(current, key, vars)) as typeof t, [current]);
}

/** The pick and the language in use, for the Settings picker. */
export function useLocale() {
  const current = useSyncExternalStore(subscribe, getLocale, getLocale);
  return { locale: current, pref: useSyncExternalStore(subscribe, getLocalePref, getLocalePref) };
}
