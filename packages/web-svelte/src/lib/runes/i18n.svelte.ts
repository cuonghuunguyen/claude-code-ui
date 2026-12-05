// Replaces useT, useLocale (i18n-react.ts). `t` reads the locale rune: every template or derived that calls it follows a language change.
import { getLocale, getLocalePref, subscribe, translate, type Key, type t as T, type Vars } from "@web/i18n.ts";
import { external } from "../external.svelte.ts";

const localeRune = external(subscribe, getLocale);
const prefRune = external(subscribe, getLocalePref);

export const t = ((key: Key, vars?: Vars) => translate(localeRune.current, key, vars)) as typeof T;

/** The pick and the language in use, for the Settings picker. */
export function locale(): { readonly locale: string; readonly pref: string } {
  return {
    get locale() {
      return localeRune.current;
    },
    get pref() {
      return prefRune.current;
    },
  };
}
